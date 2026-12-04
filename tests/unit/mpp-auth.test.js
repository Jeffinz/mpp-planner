// ABOUTME: Unit tests for the relay's Firebase ID-token verifier: signature, claims and JWKS caching.
// ABOUTME: Each test signs with a fresh RSA key pair and serves its public JWK through an injected fetch.
import test from "node:test";
import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { createVerifier, resetJwksCache } from "../../cloudflare/mpp-relay/src/auth.js";

const PROJECT = "mpp-planner";
const UID = "fwFVnL8H3Fg0oxPsAaQvrtyFvPh2";
const JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const NOW_S = Math.floor(Date.now() / 1000);

let keySeq = 0;

function makeKey() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  keySeq += 1;
  const kid = `test-key-${keySeq}`;
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" };
  return { kid, jwk, privateKey };
}

function base64url(input) {
  return Buffer.from(input).toString("base64url");
}

function claims(overrides = {}) {
  return {
    aud: PROJECT,
    iss: `https://securetoken.google.com/${PROJECT}`,
    sub: UID,
    iat: NOW_S - 10,
    auth_time: NOW_S - 10,
    exp: NOW_S + 3600,
    ...overrides,
  };
}

function signJwt(key, payload, headerOverrides = {}) {
  const header = { alg: "RS256", typ: "JWT", kid: key.kid, ...headerOverrides };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = createSign("RSA-SHA256").update(signingInput).sign(key.privateKey);
  return `${signingInput}.${signature.toString("base64url")}`;
}

function jwksFetch(jwk, { status = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (status !== 200) return new Response("boom", { status });
    return new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetchImpl, calls };
}

function verifierFor(key, options = {}) {
  const { fetchImpl, calls } = jwksFetch(key.jwk, options);
  const verify = createVerifier({ projectId: PROJECT, allowedUid: UID, fetchImpl, ...options });
  return { verify, calls };
}

// The module-level key cache outlives a single test, so each case starts cold.
test.beforeEach(() => resetJwksCache());

// Serves one JWK that the test can rotate, and records every fetch.
function mutableJwks(initialJwk) {
  const calls = [];
  let jwk = initialJwk;
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetchImpl, calls, rotate: (next) => { jwk = next; } };
}

test("a valid token with a matching project and uid is accepted", async () => {
  const key = makeKey();
  const { verify, calls } = verifierFor(key);

  assert.equal(await verify(signJwt(key, claims())), true);
  assert.deepEqual(calls, [JWKS_URL]);
});

test("a token for another project's audience is rejected", async () => {
  const key = makeKey();
  const { verify } = verifierFor(key);

  assert.equal(await verify(signJwt(key, claims({ aud: "other-project" }))), false);
});

test("a token with the wrong issuer is rejected", async () => {
  const key = makeKey();
  const { verify } = verifierFor(key);

  assert.equal(
    await verify(signJwt(key, claims({ iss: "https://securetoken.google.com/other-project" }))),
    false
  );
});

test("an expired token is rejected", async () => {
  const key = makeKey();
  const { verify } = verifierFor(key);

  assert.equal(await verify(signJwt(key, claims({ exp: NOW_S - 60 }))), false);
});

test("the injected clock decides expiry", async () => {
  const key = makeKey();
  const { fetchImpl } = jwksFetch(key.jwk);
  const verify = createVerifier({
    projectId: PROJECT,
    allowedUid: UID,
    fetchImpl,
    now: () => (NOW_S + 3600) * 1000,
  });

  assert.equal(await verify(signJwt(key, claims())), false);
});

test("a token for another uid is rejected", async () => {
  const key = makeKey();
  const { verify } = verifierFor(key);

  assert.equal(await verify(signJwt(key, claims({ sub: "someone-else" }))), false);
});

test("a token signed by a different key is rejected", async () => {
  const key = makeKey();
  const impostor = makeKey();
  const { verify } = verifierFor(key);

  assert.equal(await verify(signJwt(impostor, claims(), { kid: key.kid })), false);
});

test("a token whose payload was altered after signing is rejected", async () => {
  const key = makeKey();
  const { verify } = verifierFor(key);
  const token = signJwt(key, claims());
  const [header, , signature] = token.split(".");
  const altered = base64url(JSON.stringify(claims({ sub: "someone-else" })));

  assert.equal(await verify(`${header}.${altered}.${signature}`), false);
});

test("a token with an unknown signing key is rejected", async () => {
  const key = makeKey();
  const { verify } = verifierFor(key);

  assert.equal(await verify(signJwt(key, claims(), { kid: "not-in-jwks" })), false);
});

test("an unsigned token is rejected", async () => {
  const key = makeKey();
  const { verify } = verifierFor(key);
  const header = base64url(JSON.stringify({ alg: "none", typ: "JWT", kid: key.kid }));
  const payload = base64url(JSON.stringify(claims()));

  assert.equal(await verify(`${header}.${payload}.`), false);
});

test("malformed tokens are rejected without throwing", async () => {
  const key = makeKey();
  const { verify } = verifierFor(key);

  for (const token of ["", "not-a-jwt", "a.b", "a.b.c", "....", `${base64url("{}")}.${base64url("{}")}.x`]) {
    assert.equal(await verify(token), false, `token ${JSON.stringify(token)} was accepted`);
  }
  assert.equal(await verify(undefined), false);
  assert.equal(await verify(42), false);
});

test("a failing JWKS fetch rejects the token instead of throwing", async () => {
  const key = makeKey();
  const { verify } = verifierFor(key, { status: 500 });

  assert.equal(await verify(signJwt(key, claims())), false);
});

test("imported keys are reused from the module cache", async () => {
  const key = makeKey();
  const { verify, calls } = verifierFor(key);
  const token = signJwt(key, claims());

  assert.equal(await verify(token), true);
  assert.equal(await verify(token), true);
  assert.equal(calls.length, 1);
});

test("a second unknown kid inside the refetch interval causes no second fetch", async () => {
  const key = makeKey();
  const jwks = mutableJwks(key.jwk);
  let nowMs = Date.now();
  const verify = createVerifier({
    projectId: PROJECT,
    allowedUid: UID,
    fetchImpl: jwks.fetchImpl,
    now: () => nowMs,
  });

  assert.equal(await verify(signJwt(key, claims(), { kid: "bogus-1" })), false);
  nowMs += 1000;
  assert.equal(await verify(signJwt(key, claims(), { kid: "bogus-2" })), false);

  assert.equal(jwks.calls.length, 1);
});

test("a genuine key rotation after the refetch interval fetches the JWKS again", async () => {
  const first = makeKey();
  const rotated = makeKey();
  const jwks = mutableJwks(first.jwk);
  let nowMs = Date.now();
  const verify = createVerifier({
    projectId: PROJECT,
    allowedUid: UID,
    fetchImpl: jwks.fetchImpl,
    now: () => nowMs,
  });

  assert.equal(await verify(signJwt(first, claims())), true);
  assert.equal(jwks.calls.length, 1);

  jwks.rotate(rotated.jwk);
  nowMs += 61_000;

  assert.equal(await verify(signJwt(rotated, claims())), true);
  assert.equal(jwks.calls.length, 2);
});

test("concurrent verifications with unknown kids share one JWKS fetch", async () => {
  const key = makeKey();
  const calls = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const fetchImpl = async (url) => {
    calls.push(String(url));
    await gate;
    return new Response(JSON.stringify({ keys: [key.jwk] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const verify = createVerifier({ projectId: PROJECT, allowedUid: UID, fetchImpl });

  const pending = Promise.all([
    verify(signJwt(key, claims(), { kid: "cold-1" })),
    verify(signJwt(key, claims(), { kid: "cold-2" })),
  ]);
  release();
  await pending;

  assert.equal(calls.length, 1);
});
