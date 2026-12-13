// ABOUTME: Unit tests for the MPP relay Worker app: auth ordering, CORS, routes and entry validation.
// ABOUTME: Fake verifier and fake MPP client keep every test off the network and assert MPP is never reached early.
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../cloudflare/mpp-relay/src/index.js";
import { MppInputError } from "../../cloudflare/mpp-relay/src/mpp.js";

const ALLOWED_ORIGIN = "https://jeffinz.github.io";
const LOCAL_ORIGIN = "http://localhost:4173";
const DISALLOWED_ORIGIN = "https://evil.example";
const GOOD_TOKEN = "good-token";
const URL_ROOT = "https://relay.example.test";

function fakeMpp(overrides = {}) {
  const calls = [];
  return {
    calls,
    mpp: {
      async formOptions(type) {
        calls.push({ name: "formOptions", args: [type] });
        return { fields: { type_cnflct_id: [{ value: "TF-1", label: "พื้นที่" }] } };
      },
      async createMission(args) {
        calls.push({ name: "createMission", args: [args] });
        return { status: "success", mppId: "mpp-1" };
      },
      async reference(kind, params) {
        calls.push({ name: "reference", args: [kind, params] });
        return [{ district_id: "9401", district_name_thai: "เมือง" }];
      },
      ...overrides,
    },
  };
}

function buildApp({ verifyToken = async (token) => token === GOOD_TOKEN, overrides } = {}) {
  const { mpp, calls } = fakeMpp(overrides);
  return { app: createApp({ verifyToken, mpp }), calls };
}

function postRequest({ body, token = GOOD_TOKEN, origin = ALLOWED_ORIGIN, raw } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (origin) headers.origin = origin;
  return new Request(`${URL_ROOT}/missions`, {
    method: "POST",
    headers,
    body: raw ?? JSON.stringify(body),
  });
}

function getRequest(path, { token = GOOD_TOKEN, origin = ALLOWED_ORIGIN } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (origin) headers.origin = origin;
  return new Request(`${URL_ROOT}${path}`, { method: "GET", headers });
}

function preflightRequest(origin) {
  return new Request(`${URL_ROOT}/missions`, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization, content-type",
    },
  });
}

const VALID_BODY = {
  type: 4,
  entries: [
    ["date_work", "05/11/2569"],
    ["prjct_name", "กิจกรรมทดสอบ"],
  ],
};

test("a POST without a token is 401 and never touches MPP", async () => {
  const { app, calls } = buildApp();

  const response = await app(postRequest({ body: VALID_BODY, token: null }));

  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /token/i);
  assert.equal(response.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
  assert.equal(calls.length, 0);
});

test("a POST with a rejected token is 401 and never touches MPP", async () => {
  const { app, calls } = buildApp();

  const response = await app(postRequest({ body: VALID_BODY, token: "bad-token" }));

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("auth runs before body validation, so a bad token beats a malformed body", async () => {
  const { app, calls } = buildApp();

  const response = await app(
    postRequest({ body: undefined, raw: "{not json", token: "bad-token" })
  );

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("a disallowed origin is 403 on preflight without any MPP call", async () => {
  const { app, calls } = buildApp();

  const response = await app(preflightRequest(DISALLOWED_ORIGIN));

  assert.equal(response.status, 403);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.equal(calls.length, 0);
});

test("a disallowed origin is 403 on the actual request without any MPP call", async () => {
  const { app, calls } = buildApp();

  const response = await app(postRequest({ body: VALID_BODY, origin: DISALLOWED_ORIGIN }));

  assert.equal(response.status, 403);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.equal(calls.length, 0);
});

test("an allowed preflight is 204 with the auth and content-type headers", async () => {
  const { app, calls } = buildApp();

  const response = await app(preflightRequest(LOCAL_ORIGIN));

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), LOCAL_ORIGIN);
  assert.equal(
    response.headers.get("access-control-allow-headers"),
    "authorization, content-type"
  );
  assert.match(response.headers.get("access-control-allow-methods"), /POST/);
  assert.equal(calls.length, 0);
});

test("an allowed POST reaches MPP and echoes the origin", async () => {
  const { app, calls } = buildApp();

  const response = await app(postRequest({ body: VALID_BODY }));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
  assert.deepEqual(await response.json(), { status: "success", mppId: "mpp-1" });
  assert.deepEqual(calls, [{ name: "createMission", args: [VALID_BODY] }]);
});

test("a response without an Origin header never sends a wildcard origin", async () => {
  const { app } = buildApp();

  const response = await app(postRequest({ body: VALID_BODY, origin: null }));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("an unsupported mission type is 400 before any MPP call", async () => {
  const { app, calls } = buildApp();

  const response = await app(postRequest({ body: { type: 9, entries: [] } }));

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /mission type 9/i);
  assert.equal(calls.length, 0);
});

test("a non-numeric mission type is 400 before any MPP call", async () => {
  const { app, calls } = buildApp();

  const response = await app(postRequest({ body: { type: true, entries: [] } }));

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("entries naming a field outside the type's whitelist are 400", async () => {
  const { app, calls } = buildApp();

  const response = await app(
    postRequest({
      body: { type: 4, entries: [["prjct_name", "x"], ["bogus_field", "1"]] },
    })
  );

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /bogus_field/);
  assert.equal(calls.length, 0);
});

// One field per type, plus both names each checkbox group repeats.
const TYPE_ENTRIES = {
  1: [["topic", "x"], ["cnflct_axs[]", "TX-1"], ["cnflct_axs[]", "TX-2"]],
  2: [["topic", "x"], ["cmm_gdln_id[]", "CG-1"], ["cmm_gdln_id[]", "CG-2"]],
  3: [["topic", "x"], ["type_cprtn_id", "TC-1"], ["obj_space", "y"]],
  4: [["prjct_name", "x"]],
  5: [["act_name", "x"], ["type_org_list_id", "11"]],
  6: [["topic", "x"], ["detail", "y"]],
};

test("every configured type accepts its own fields, repeated checkbox names included", async () => {
  for (const [type, entries] of Object.entries(TYPE_ENTRIES)) {
    const { app, calls } = buildApp();

    const response = await app(postRequest({ body: { type: Number(type), entries } }));

    assert.equal(response.status, 200, `type ${type}`);
    assert.deepEqual(calls[0].args[0], { type: Number(type), entries }, `type ${type}`);
  }
});

test("type 1 accepts stakeholder cells; other types and unknown columns are 400", async () => {
  const cell = [["stkhldr[0][level_pblc_id]", "P4"]];
  const ok = buildApp();
  assert.equal((await ok.app(postRequest({ body: { type: 1, entries: cell } }))).status, 200);
  for (const [type, entries] of [[4, cell], [1, [["stkhldr[0][evil]", "x"]]], [1, [["stkhldr", "x"]]]]) {
    const { app, calls } = buildApp();
    const response = await app(postRequest({ body: { type, entries } }));
    assert.equal(response.status, 400, `type ${type} ${entries[0][0]}`);
    assert.equal(calls.length, 0);
  }
});

test("a non-JSON body is 400, never 500", async () => {
  const { app, calls } = buildApp();

  const response = await app(postRequest({ body: undefined, raw: "{not json" }));

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /json/i);
  assert.equal(calls.length, 0);
});

test("a body without type is 400", async () => {
  const { app, calls } = buildApp();

  const response = await app(postRequest({ body: { entries: [] } }));

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("a body without entries is 400", async () => {
  const { app, calls } = buildApp();

  const response = await app(postRequest({ body: { type: 4 } }));

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("a malformed entry pair is 400", async () => {
  const { app, calls } = buildApp();

  const response = await app(
    postRequest({ body: { type: 4, entries: [{ name: "prjct_name", value: "x" }] } })
  );

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("GET /form/4 passes through to the MPP form options", async () => {
  const { app, calls } = buildApp();

  const response = await app(getRequest("/form/4"));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
  assert.deepEqual(await response.json(), {
    fields: { type_cnflct_id: [{ value: "TF-1", label: "พื้นที่" }] },
  });
  assert.deepEqual(calls, [{ name: "formOptions", args: [4] }]);
});

test("GET /form/9 is 400 before any MPP call", async () => {
  const { app, calls } = buildApp();

  const response = await app(getRequest("/form/9"));

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("GET /reference/district forwards the query parameters", async () => {
  const { app, calls } = buildApp();

  const response = await app(getRequest("/reference/district?id=94&q=%E0%B9%80"));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{ district_id: "9401", district_name_thai: "เมือง" }]);
  assert.deepEqual(calls, [{ name: "reference", args: ["district", { id: "94", q: "เ" }] }]);
});

test("an unknown reference kind is 400, not 502", async () => {
  const { app } = buildApp({
    overrides: {
      async reference(kind) {
        throw new Error(`MPP reference: unknown kind ${kind}`);
      },
    },
  });

  const response = await app(getRequest("/reference/constructor"));

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /constructor/);
});

test("a malformed escape in the reference kind is a 400, never a throw", async () => {
  const { app } = buildApp({
    overrides: {
      async reference(kind) {
        throw new Error(`MPP reference: unknown kind ${kind}`);
      },
    },
  });

  const response = await app(getRequest("/reference/%E0%A4%A"));

  assert.equal(response.status, 400);
});

test("an unknown route is 404 without an MPP call", async () => {
  const { app, calls } = buildApp();

  const response = await app(getRequest("/nope"));

  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
});

test("an MPP failure is a 502 with a short error and no MPP detail leak of credentials", async () => {
  const { app } = buildApp({
    overrides: {
      async createMission() {
        throw new Error("MPP login failed: denied");
      },
    },
  });

  const response = await app(postRequest({ body: VALID_BODY }));
  const body = await response.json();

  assert.equal(response.status, 502);
  assert.equal(typeof body.error, "string");
  assert.ok(!JSON.stringify(body).includes(GOOD_TOKEN));
});

test("a preflight is answered before auth, with no token required", async () => {
  const { app, calls } = buildApp();

  const response = await app(preflightRequest(ALLOWED_ORIGIN));

  assert.equal(response.status, 204);
  assert.equal(calls.length, 0);
});

function editForm({ type = "4", id = "mpp-1", entries = JSON.stringify([["prjct_name", "ใหม่"]]), file } = {}) {
  const form = new FormData();
  if (type !== undefined) form.append("type", type);
  if (id !== undefined) form.append("id", id);
  if (entries !== undefined) form.append("entries", entries);
  if (file) form.append("files[]", new File(["x"], file, { type: "image/jpeg" }));
  return form;
}

function editRequest({ form = editForm(), token = GOOD_TOKEN, raw } = {}) {
  const headers = { origin: ALLOWED_ORIGIN };
  if (token) headers.authorization = `Bearer ${token}`;
  if (raw !== undefined) headers["content-type"] = "multipart/form-data; boundary=zzz";
  return new Request(`${URL_ROOT}/missions/edit`, { method: "POST", headers, body: raw ?? form });
}

function deleteRequest({ body = { type: 4, id: "mpp-1" }, token = GOOD_TOKEN } = {}) {
  const headers = { origin: ALLOWED_ORIGIN, "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(`${URL_ROOT}/missions/delete`, { method: "POST", headers, body: JSON.stringify(body) });
}

function editFakes(extra = {}) {
  return {
    async editMission(args) {
      return { status: "success", args };
    },
    async deleteMission(args) {
      return { status: "success", args };
    },
    ...extra,
  };
}

test("edit and delete without a token are 401 and never touch MPP", async () => {
  const { app, calls } = buildApp({ overrides: editFakes() });
  assert.equal((await app(editRequest({ token: null }))).status, 401);
  assert.equal((await app(deleteRequest({ token: null }))).status, 401);
  assert.equal(calls.length, 0);
});

test("a bad token beats a malformed edit body", async () => {
  let reached = false;
  const { app } = buildApp({ overrides: editFakes({ async editMission() { reached = true; } }) });
  const response = await app(editRequest({ token: "bad-token", raw: "not multipart" }));
  assert.equal(response.status, 401);
  assert.equal(reached, false);
});

test("an edit passes type, id and entries to MPP and answers its result", async () => {
  const { app } = buildApp({ overrides: editFakes() });
  const response = await app(editRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "success",
    args: { type: 4, id: "mpp-1", entries: [["prjct_name", "ใหม่"]] },
  });
});

test("malformed edits are 400 before any MPP call", async () => {
  let reached = false;
  const { app } = buildApp({ overrides: editFakes({ async editMission() { reached = true; } }) });
  const cases = [
    [editForm({ type: "9" }), /unsupported mission type/],
    [editForm({ id: "" }), /id is required/],
    [editForm({ id: "x".repeat(129) }), /id is too long/],
    [editForm({ entries: JSON.stringify({ a: 1 }) }), /entries must be/],
    [editForm({ entries: "{not json" }), /entries must be/],
    [editForm({ file: "a.jpg" }), /files are not accepted on this route yet/],
  ];
  for (const [form, error] of cases) {
    const response = await app(editRequest({ form }));
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, error);
  }
  assert.equal((await app(editRequest({ raw: "not multipart" }))).status, 400);
  assert.equal(reached, false);
});

test("a field the MPP edit form lacks is a 400 naming the field", async () => {
  const { app } = buildApp({
    overrides: editFakes({
      async editMission() {
        throw new MppInputError("field_not_allowed", "field spvr_secret is not on the MPP edit form", { field: "spvr_secret" });
      },
    }),
  });
  const response = await app(editRequest());
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "field spvr_secret is not on the MPP edit form" });
});

test("not_found passes through as a 200 answer", async () => {
  const { app } = buildApp({ overrides: editFakes({ async editMission() { return { status: "not_found" }; } }) });
  const response = await app(editRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "not_found" });
});

test("a delete passes type and id to MPP and answers its result", async () => {
  const { app } = buildApp({ overrides: editFakes() });
  const response = await app(deleteRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "success", args: { type: 4, id: "mpp-1" } });
});

test("malformed deletes are 400 before any MPP call", async () => {
  let reached = false;
  const { app } = buildApp({ overrides: editFakes({ async deleteMission() { reached = true; } }) });
  for (const body of [{ type: 9, id: "x" }, { type: 4 }, { type: 4, id: "" }, { type: 4, id: 7 }]) {
    assert.equal((await app(deleteRequest({ body }))).status, 400, JSON.stringify(body));
  }
  assert.equal(reached, false);
});

test("an MPP failure on delete is a 502", async () => {
  const { app } = buildApp({
    overrides: editFakes({ async deleteMission() { throw new Error("MPP edit page failed: MPP returned its login page"); } }),
  });
  assert.equal((await app(deleteRequest())).status, 502);
});
