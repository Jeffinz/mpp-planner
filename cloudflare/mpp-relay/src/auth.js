// ABOUTME: Firebase ID-token verifier for the relay Worker: RS256 signature via Google's JWKS, then claims.
// ABOUTME: Returns a boolean and never throws, so a rejected token can never leak a token or a stack.

const JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const KEY_TTL_MS = 60 * 60 * 1000;
// Garbage tokens carry unknown kids; an unbounded refetch would let any caller drive one
// outbound Google fetch per request. One refetch per interval, plus a remembered miss per
// kid, bounds the outbound traffic.
const REFETCH_INTERVAL_MS = 60 * 1000;
const ALGORITHM = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

// Key cache shared by every verifier instance so a warm Worker reuses imported keys.
let cachedKeys = new Map();
let cachedAt = 0;
let lastFetchAt = 0;
let fetchInFlight = null;
const missedKids = new Map(); // kid -> time it was found missing

// Tests use this so each case starts from a cold module cache.
export function resetJwksCache() {
  cachedKeys = new Map();
  cachedAt = 0;
  lastFetchAt = 0;
  fetchInFlight = null;
  missedKids.clear();
}

function base64UrlToBytes(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function decodeSegment(segment) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment)));
}

async function loadKeys(fetchImpl, clock) {
  lastFetchAt = clock();
  const response = await fetchImpl(JWKS_URL);
  if (!response.ok) throw new Error(`JWKS fetch failed: HTTP ${response.status}`);
  const body = await response.json();
  const keys = new Map();
  for (const jwk of body?.keys ?? []) {
    if (typeof jwk?.kid !== "string") continue;
    const key = await crypto.subtle.importKey("jwk", jwk, ALGORITHM, false, ["verify"]);
    keys.set(jwk.kid, key);
  }
  if (keys.size === 0) throw new Error("JWKS returned no usable keys");
  cachedKeys = keys;
  cachedAt = clock();
  return keys;
}

// Concurrent callers share one fetch, and a fetch is attempted at most once per interval,
// so a burst of unknown kids can never fan out into a burst of Google requests.
async function refetchKeys(fetchImpl, clock) {
  if (fetchInFlight) return fetchInFlight;
  if (lastFetchAt > 0 && clock() - lastFetchAt < REFETCH_INTERVAL_MS) return cachedKeys;
  fetchInFlight = loadKeys(fetchImpl, clock).finally(() => {
    fetchInFlight = null;
  });
  return fetchInFlight;
}

// Misses are remembered so one garbage kid cannot keep asking; old entries are dropped so
// the map stays bounded by the last interval's traffic.
function rememberMiss(kid, now) {
  missedKids.set(kid, now);
  for (const [missed, at] of missedKids) {
    if (now - at >= REFETCH_INTERVAL_MS) missedKids.delete(missed);
  }
}

async function keyFor(kid, fetchImpl, clock) {
  const now = clock();
  const fresh = cachedKeys.size > 0 && now - cachedAt < KEY_TTL_MS;
  if (fresh && cachedKeys.has(kid)) return cachedKeys.get(kid);

  const missedAt = missedKids.get(kid);
  if (missedAt !== undefined && now - missedAt < REFETCH_INTERVAL_MS) {
    throw new Error(`JWKS has no key ${kid}`);
  }
  const keys = await refetchKeys(fetchImpl, clock);
  const key = keys.get(kid);
  if (!key) {
    rememberMiss(kid, clock());
    throw new Error(`JWKS has no key ${kid}`);
  }
  missedKids.delete(kid);
  return key;
}

/**
 * Creates a verifier for Firebase ID tokens of one project and one allowed uid.
 * The returned function resolves true only for a token that passes signature, expiry, audience,
 * issuer and subject checks; every failure resolves false.
 */
export function createVerifier({
  projectId,
  allowedUid,
  fetchImpl = fetch,
  now = () => Date.now(),
}) {
  async function verifyToken(token) {
    try {
      if (typeof token !== "string") return false;
      const parts = token.split(".");
      if (parts.length !== 3 || parts.some((part) => part === "")) return false;
      const [encodedHeader, encodedPayload, encodedSignature] = parts;

      const header = decodeSegment(encodedHeader);
      if (header?.alg !== "RS256" || typeof header.kid !== "string") return false;

      const key = await keyFor(header.kid, fetchImpl, now);
      const valid = await crypto.subtle.verify(
        ALGORITHM,
        key,
        base64UrlToBytes(encodedSignature),
        new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
      );
      if (!valid) return false;

      const payload = decodeSegment(encodedPayload);
      if (typeof payload.exp !== "number" || payload.exp * 1000 <= now()) return false;
      if (payload.aud !== projectId) return false;
      if (payload.iss !== `https://securetoken.google.com/${projectId}`) return false;
      if (payload.sub !== allowedUid) return false;
      return true;
    } catch {
      return false;
    }
  }

  return verifyToken;
}
