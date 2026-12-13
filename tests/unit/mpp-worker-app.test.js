// ABOUTME: Unit tests for the MPP relay Worker app: auth ordering, CORS, routes and entry validation.
// ABOUTME: Fake verifier and fake MPP client keep every test off the network and assert MPP is never reached early.
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../cloudflare/mpp-relay/src/index.js";
import { MppInputError } from "../../cloudflare/mpp-relay/src/mpp.js";
import { MultipartError } from "../../cloudflare/mpp-relay/src/multipart.js";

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

// A request the planner would send: multipart with type, entries (JSON), the manifest and the
// pic[] parts, and the Content-Length a browser sets. `raw` replaces the body with a plain string.
async function postRequest({ body = {}, token = GOOD_TOKEN, origin = ALLOWED_ORIGIN, raw, path = "/missions", manifest, files = [], length } = {}) {
  const form = new FormData();
  if (body.type !== undefined) form.append("type", String(body.type));
  if (body.id !== undefined) form.append("id", body.id);
  if (body.entries !== undefined) {
    form.append("entries", typeof body.entries === "string" ? body.entries : JSON.stringify(body.entries));
  }
  const listed = manifest ?? files.map((file) => ({ field: "pic[]", name: file.name, type: file.type, size: file.size }));
  if (listed.length > 0) form.append("manifest", JSON.stringify(listed));
  for (const file of files) form.append("pic[]", file);
  const encoded = new Response(form);
  const bytes = raw ?? new Uint8Array(await encoded.arrayBuffer());
  const headers = {
    "content-type": raw === undefined ? encoded.headers.get("content-type") : "application/json",
    "content-length": String(length ?? (typeof bytes === "string" ? bytes.length : bytes.byteLength)),
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (origin) headers.origin = origin;
  return new Request(`${URL_ROOT}${path}`, { method: "POST", headers, body: bytes });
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

  const response = await app(await postRequest({ body: VALID_BODY, token: null }));

  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /token/i);
  assert.equal(response.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
  assert.equal(calls.length, 0);
});

test("a POST with a rejected token is 401 and never touches MPP", async () => {
  const { app, calls } = buildApp();

  const response = await app(await postRequest({ body: VALID_BODY, token: "bad-token" }));

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("auth runs before body validation, so a bad token beats a malformed body", async () => {
  const { app, calls } = buildApp();

  const response = await app(
    await postRequest({ raw: "{not json", token: "bad-token" })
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

  const response = await app(await postRequest({ body: VALID_BODY, origin: DISALLOWED_ORIGIN }));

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

  const response = await app(await postRequest({ body: VALID_BODY }));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
  assert.deepEqual(await response.json(), { status: "success", mppId: "mpp-1" });
  assert.deepEqual(calls, [{ name: "createMission", args: [{ ...VALID_BODY, upload: null }] }]);
});

test("a response without an Origin header never sends a wildcard origin", async () => {
  const { app } = buildApp();

  const response = await app(await postRequest({ body: VALID_BODY, origin: null }));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("an unsupported mission type is 400 before any MPP call", async () => {
  const { app, calls } = buildApp();

  const response = await app(await postRequest({ body: { type: 9, entries: [] } }));

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /mission type 9/i);
  assert.equal(calls.length, 0);
});

test("a non-numeric mission type is 400 before any MPP call", async () => {
  const { app, calls } = buildApp();

  const response = await app(await postRequest({ body: { type: true, entries: [] } }));

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("entries naming a field outside the type's whitelist are 400", async () => {
  const { app, calls } = buildApp();

  const response = await app(
    await postRequest({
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

    const response = await app(await postRequest({ body: { type: Number(type), entries } }));

    assert.equal(response.status, 200, `type ${type}`);
    assert.deepEqual(calls[0].args[0], { type: Number(type), entries, upload: null }, `type ${type}`);
  }
});

test("type 1 accepts stakeholder cells; other types and unknown columns are 400", async () => {
  const cell = [["stkhldr[0][level_pblc_id]", "P4"]];
  const ok = buildApp();
  assert.equal((await ok.app(await postRequest({ body: { type: 1, entries: cell } }))).status, 200);
  for (const [type, entries] of [[4, cell], [1, [["stkhldr[0][evil]", "x"]]], [1, [["stkhldr", "x"]]]]) {
    const { app, calls } = buildApp();
    const response = await app(await postRequest({ body: { type, entries } }));
    assert.equal(response.status, 400, `type ${type} ${entries[0][0]}`);
    assert.equal(calls.length, 0);
  }
});

test("a non-multipart body is 400, never 500", async () => {
  const { app, calls } = buildApp();

  const response = await app(await postRequest({ raw: "{not json" }));

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /multipart/i);
  assert.equal(calls.length, 0);
});

test("entries that are not JSON are 400, never 500", async () => {
  const { app, calls } = buildApp();

  const response = await app(await postRequest({ body: { type: 4, entries: "{not json" } }));

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /json/i);
  assert.equal(calls.length, 0);
});

test("a body without type is 400", async () => {
  const { app, calls } = buildApp();

  const response = await app(await postRequest({ body: { entries: [] } }));

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("a body without entries is 400", async () => {
  const { app, calls } = buildApp();

  const response = await app(await postRequest({ body: { type: 4 } }));

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("a malformed entry pair is 400", async () => {
  const { app, calls } = buildApp();

  const response = await app(
    await postRequest({ body: { type: 4, entries: [{ name: "prjct_name", value: "x" }] } })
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

  const response = await app(await postRequest({ body: VALID_BODY }));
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

function editForm({ type = "4", id = "mpp-1", entries = JSON.stringify([["prjct_name", "ใหม่"]]) } = {}) {
  const form = new FormData();
  if (type !== undefined) form.append("type", type);
  if (id !== undefined) form.append("id", id);
  if (entries !== undefined) form.append("entries", entries);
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
    args: { type: 4, id: "mpp-1", entries: [["prjct_name", "ใหม่"]], upload: null },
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

const image = (name = "a.png", size = 3) => new File([new Uint8Array(size)], name, { type: "image/png" });
const MPP_IMAGE = "https://mpp.example.test/files/mission4/a.png";
const EDIT_BODY = { type: 4, id: "mpp-1", entries: [["prjct_name", "ใหม่"]] };

async function restText(upload) {
  return new TextDecoder().decode(await new Response(upload.rest).arrayBuffer());
}

test("a create with an image hands MPP the untouched pic[] parts", async () => {
  let received;
  const { app } = buildApp({
    overrides: {
      async createMission(args) {
        received = { ...args, rest: await restText(args.upload) };
        return { status: "success", mppId: "mpp-1", attachments: ["https://mpp.example.test/files/mission4/a.png"] };
      },
    },
  });

  const response = await app(await postRequest({ body: VALID_BODY, files: [image("รูป.png")] }));

  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).attachments, ["https://mpp.example.test/files/mission4/a.png"]);
  assert.deepEqual(received.entries, VALID_BODY.entries);
  assert.match(received.rest, /name="pic\[\]"; filename="รูป.png"/);
  assert.match(received.rest, /--\r\n$/);
  assert.equal(received.rest.length > 0, true);
  assert.equal(typeof received.upload.boundary, "string");
  assert.equal(received.upload.restLength, new TextEncoder().encode(received.rest).byteLength);
});

test("file checks refuse a bad manifest with 400 before any MPP call", async () => {
  const cases = [
    [{ files: [image("1.png"), image("2.png"), image("3.png")] }, /แนบได้ไม่เกิน 2 ไฟล์/],
    [{ files: [new File(["%PDF"], "a.pdf", { type: "application/pdf" })] }, /ไม่ใช่ชนิดที่ MPP รับ/],
    [{ files: [image()], manifest: [{ field: "pic[]", name: "a.png", type: "image/png", size: 10 * 1024 * 1024 + 1 }] }, /ใหญ่เกิน 10MB/],
    [{ files: [image()], manifest: [{ field: "file_attch", name: "a.png", type: "image/png", size: 3 }] }, /pic\[\]/],
    [{ files: [image()], manifest: [] }, /manifest/],
    [{ manifest: [{ field: "pic[]", name: "a.png", type: "image/png", size: 3 }] }, /manifest/],
    [{ files: [image()], manifest: "not a list" }, /manifest/],
  ];
  for (const [options, error] of cases) {
    const { app, calls } = buildApp();
    const request = await postRequest({ body: VALID_BODY, ...options });
    const response = await app(request);
    assert.equal(response.status, 400, String(error));
    assert.match((await response.json()).error, error);
    assert.equal(calls.length, 0);
  }
});

test("a first file part whose type the rule refuses is 400 though the manifest lists an image", async () => {
  const { app, calls } = buildApp();
  const response = await app(await postRequest({
    body: VALID_BODY,
    files: [new File(["%PDF"], "a.pdf", { type: "application/pdf" })],
    manifest: [{ field: "pic[]", name: "a.png", type: "image/png", size: 4 }],
  }));
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /image\/\*/);
  assert.equal(calls.length, 0);
});

test("a body larger than its manifest declares is 413", async () => {
  const { app, calls } = buildApp();
  const response = await app(await postRequest({
    body: VALID_BODY,
    files: [image("a.png", 100 * 1024)],
    manifest: [{ field: "pic[]", name: "a.png", type: "image/png", size: 3 }],
  }));
  assert.equal(response.status, 413);
  assert.match((await response.json()).error, /larger than declared/);
  assert.equal(calls.length, 0);
});

test("a field value holding the multipart boundary is the 400 its error carries, not a 502", async () => {
  const refuse = async () => {
    throw new MultipartError(400, "field prjct_name holds the multipart boundary");
  };
  const { app } = buildApp({ overrides: editFakes({ createMission: refuse, editMission: refuse }) });
  for (const request of [
    await postRequest({ body: VALID_BODY, files: [image()] }),
    await postRequest({ path: "/missions/edit", body: EDIT_BODY, files: [image()] }),
  ]) {
    const response = await app(request);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "field prjct_name holds the multipart boundary" });
  }
});

test("an edit with an image passes the upload to MPP", async () => {
  let received;
  const { app } = buildApp({
    overrides: editFakes({
      async editMission(args) {
        received = { ...args, rest: await restText(args.upload) };
        return { status: "success" };
      },
    }),
  });
  const response = await app(await postRequest({ path: "/missions/edit", body: EDIT_BODY, files: [image()] }));
  assert.equal(response.status, 200);
  assert.equal(received.id, "mpp-1");
  assert.deepEqual(received.entries, EDIT_BODY.entries);
  assert.match(received.rest, /name="pic\[\]"; filename="a.png"/);
});

test("an edit without files passes no upload", async () => {
  let received;
  const { app } = buildApp({ overrides: editFakes({ async editMission(args) { received = args; return { status: "success" }; } }) });
  assert.equal((await app(await postRequest({ path: "/missions/edit", body: EDIT_BODY }))).status, 200);
  assert.equal(received.upload, null);
});

test("an edit onto a mission that has files is 409 attachment_exists", async () => {
  const { app } = buildApp({
    overrides: editFakes({
      async editMission() {
        throw new MppInputError("attachment_exists", "attachment_exists", { attachments: [MPP_IMAGE] });
      },
    }),
  });
  const response = await app(await postRequest({ path: "/missions/edit", body: EDIT_BODY, files: [image()] }));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "attachment_exists", attachments: [MPP_IMAGE] });
});

test("an edit with files for a create-only type is 400 before any MPP call", async () => {
  let reached = false;
  const { app } = buildApp({ overrides: editFakes({ async editMission() { reached = true; } }) });
  for (const [type, file] of [[1, new File(["%PDF"], "a.pdf", { type: "application/pdf" })], [6, new File(["v"], "a.mp4", { type: "video/mp4" })]]) {
    const response = await app(await postRequest({ path: "/missions/edit", body: { ...EDIT_BODY, type }, files: [file] }));
    assert.equal(response.status, 400, `type ${type}`);
    assert.match((await response.json()).error, /only be added when the mission is created/);
  }
  assert.equal(reached, false);
});

test("a create with a PDF for type 1 is accepted", async () => {
  const { app, calls } = buildApp({
    overrides: {
      async createMission(args) {
        calls.push(args);
        await args.upload.rest.cancel();
        return { status: "success" };
      },
    },
  });
  const response = await app(await postRequest({
    body: { type: 1, entries: [["topic", "x"]] },
    files: [new File(["%PDF"], "a.pdf", { type: "application/pdf" })],
  }));
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
});

// A relay whose MPP client records every list and detail read.
function listingApp() {
  const calls = [];
  const { app } = buildApp({
    overrides: {
      async listMissions(args) {
        calls.push(args);
        return { count: 1, rows: [{ id: "TEST-4=", title: "กิจกรรม", dateText: "5 พ.ย. 2569" }] };
      },
      async missionDetail(args) {
        calls.push(args);
        if (args.id === "gone") return { status: "not_found" };
        return { status: "success", title: "กิจกรรม", values: { prjct_name: "กิจกรรม" }, attachments: [] };
      },
    },
  });
  return { app, calls };
}

test("GET /missions/list passes type, CE year and page to MPP and answers its rows", async () => {
  const { app, calls } = listingApp();
  const response = await app(getRequest("/missions/list?type=4&yr=2027&page=2"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
  assert.deepEqual(await response.json(), {
    count: 1, rows: [{ id: "TEST-4=", title: "กิจกรรม", dateText: "5 พ.ย. 2569" }],
  });
  assert.deepEqual(calls, [{ type: 4, yr: 2027, page: 2 }]);
});

test("GET /missions/list refuses a BE year, a bad page and a bad type before MPP", async () => {
  const { app, calls } = listingApp();
  for (const query of [
    "type=4&yr=2570&page=1", // a BE year sent by mistake reads 0 rows at MPP (gotcha 2026-12-03)
    "type=4&yr=27&page=1",
    "type=4&yr=2027&page=0",
    "type=4&yr=2027&page=101",
    "type=4&yr=2027&page=1.5",
    "type=4&yr=2027",
    "type=9&yr=2027&page=1",
  ]) {
    const response = await app(getRequest(`/missions/list?${query}`));
    assert.equal(response.status, 400, query);
  }
  assert.equal(calls.length, 0);
});

test("GET /missions/detail answers MPP's values and files, and 404 for an id MPP lacks", async () => {
  const { app } = listingApp();
  const found = await app(getRequest("/missions/detail?type=4&id=TEST-4%3D"));
  assert.equal(found.status, 200);
  assert.deepEqual(await found.json(), {
    status: "success", title: "กิจกรรม", values: { prjct_name: "กิจกรรม" }, attachments: [],
  });
  const gone = await app(getRequest("/missions/detail?type=4&id=gone"));
  assert.equal(gone.status, 404);
  assert.deepEqual(await gone.json(), { error: "not_found" });
  const noId = await app(getRequest("/missions/detail?type=4"));
  assert.equal(noId.status, 400);
});

test("the list and detail routes need a valid token", async () => {
  const { app, calls } = listingApp();
  const response = await app(getRequest("/missions/list?type=4&yr=2027&page=1", { token: null }));
  assert.equal(response.status, 401);
  const detail = await app(getRequest("/missions/detail?type=4&id=x", { token: "bad-token" }));
  assert.equal(detail.status, 401);
  assert.equal(calls.length, 0);
});

test("an MPP failure while listing is a 502", async () => {
  const { app } = buildApp({
    overrides: { async listMissions() { throw new Error("MPP list failed: the answer is not a mission list"); } },
  });
  const response = await app(getRequest("/missions/list?type=4&yr=2027&page=1"));
  assert.equal(response.status, 502);
});

// ---- holidays ----

function holidayApp() {
  const calls = [];
  const { app } = buildApp({
    overrides: {
      async listHolidays(args) {
        calls.push(["list", args]);
        return [{ id: "h-1=", holidayDate: "11/11/2569", detail: "วันหยุด" }];
      },
      async addHoliday(args) {
        calls.push(["add", args]);
        return { status: "success", id: "h-1=" };
      },
      async deleteHoliday(args) {
        calls.push(["delete", args]);
        return { status: "success" };
      },
    },
  });
  return { app, calls };
}

function jsonPost(path, body, { token = GOOD_TOKEN } = {}) {
  const headers = { "content-type": "application/json", origin: ALLOWED_ORIGIN };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(`${URL_ROOT}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

test("GET /holidays passes the CE year to MPP and answers its rows", async () => {
  const { app, calls } = holidayApp();
  const response = await app(getRequest("/holidays?yr=2026"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { rows: [{ id: "h-1=", holidayDate: "11/11/2569", detail: "วันหยุด" }] });
  assert.deepEqual(calls, [["list", { yr: "2026" }]]);
});

test("GET /holidays refuses a BE or malformed year before MPP", async () => {
  const { app, calls } = holidayApp();
  for (const query of ["yr=2570", "yr=26", "yr=", ""]) {
    assert.equal((await app(getRequest(`/holidays?${query}`))).status, 400, query);
  }
  assert.equal(calls.length, 0);
});

test("POST /holidays adds the date with the default detail", async () => {
  const { app, calls } = holidayApp();
  const response = await app(jsonPost("/holidays", { date: "2026-11-11" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "success", id: "h-1=" });
  assert.deepEqual(calls, [["add", { date: "2026-11-11", detail: "วันหยุด" }]]);
});

test("POST /holidays refuses a Buddhist-era date, an impossible day and a bad detail before MPP", async () => {
  const { app, calls } = holidayApp();
  for (const body of [
    { date: "10/11/2569" },
    { date: "2026-02-30" },
    { date: "2026-11-11", detail: "" },
    { date: "2026-11-11", detail: "x".repeat(201) },
    { date: "2026-11-11", detail: 5 },
    {},
  ]) {
    assert.equal((await app(jsonPost("/holidays", body))).status, 400, JSON.stringify(body).slice(0, 40));
  }
  assert.equal(calls.length, 0);
});

test("POST /holidays/delete passes the id to MPP", async () => {
  const { app, calls } = holidayApp();
  const response = await app(jsonPost("/holidays/delete", { id: "h-1=" }));
  assert.deepEqual(await response.json(), { status: "success" });
  assert.deepEqual(calls, [["delete", { id: "h-1=" }]]);
  assert.equal((await app(jsonPost("/holidays/delete", {}))).status, 400);
});

test("the holiday routes need a valid token", async () => {
  const { app, calls } = holidayApp();
  assert.equal((await app(getRequest("/holidays?yr=2026", { token: null }))).status, 401);
  assert.equal((await app(jsonPost("/holidays", { date: "2026-11-11" }, { token: "bad" }))).status, 401);
  assert.equal((await app(jsonPost("/holidays/delete", { id: "x" }, { token: null }))).status, 401);
  assert.equal(calls.length, 0);
});

test("an MPP failure while adding a holiday is a 502", async () => {
  const { app } = buildApp({ overrides: { async addHoliday() { throw new Error("MPP holiday add failed: HTTP 500"); } } });
  assert.equal((await app(jsonPost("/holidays", { date: "2026-11-11" }))).status, 502);
});

// Self-development routes: the same gate as the mission routes, with MPP's own file part names.
const COURSE_ENTRIES = [["dev_name", "อบรมทดสอบ"], ["start_date", "24/11/2569"], ["end_date", "26/11/2569"]];
const courseFile = (field, name, type, size = 3) => new File([new Uint8Array(size)], name, { type });
const courseRequest = async ({ path = "/development", body = {}, files = [], manifest, token = GOOD_TOKEN } = {}) => {
  const form = new FormData();
  if (body.id !== undefined) form.append("id", body.id);
  if (body.entries !== undefined) form.append("entries", JSON.stringify(body.entries));
  const listed = manifest ?? files.map(({ field, file }) => ({ field, name: file.name, type: file.type, size: file.size }));
  if (listed.length > 0) form.append("manifest", JSON.stringify(listed));
  for (const { field, file } of files) form.append(field, file);
  const encoded = new Response(form);
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  const headers = {
    "content-type": encoded.headers.get("content-type"),
    "content-length": String(bytes.byteLength),
    origin: ALLOWED_ORIGIN,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(`${URL_ROOT}${path}`, { method: "POST", headers, body: bytes });
};
const certPdf = () => ({ field: "file_cert", file: courseFile("file_cert", "c.pdf", "application/pdf") });
const picPng = () => ({ field: "file_pic", file: courseFile("file_pic", "p.png", "image/png") });

function courseApp(overrides = {}) {
  const received = [];
  const { app, calls } = buildApp({
    overrides: {
      async createDevelopment(args) {
        received.push({ name: "create", ...args, rest: args.upload ? await restText(args.upload) : null });
        return { status: "success", mppId: "TEST-DEV1=" };
      },
      async editDevelopment(args) {
        received.push({ name: "edit", ...args, rest: args.upload ? await restText(args.upload) : null });
        return { status: "success" };
      },
      async deleteDevelopment(args) {
        received.push({ name: "delete", ...args });
        return args.id === "gone" ? { status: "not_found" } : { status: "success" };
      },
      async listDevelopment(args) {
        received.push({ name: "list", ...args });
        return { count: 0, rows: [] };
      },
      async developmentForm(args) {
        received.push({ name: "form", ...args });
        return args.id === "gone" ? { status: "not_found" } : { status: "success", fields: {}, values: {}, attachments: [] };
      },
      ...overrides,
    },
  });
  return { app, calls, received };
}

test("POST /development hands MPP the entries and the untouched file_cert and file_pic parts", async () => {
  const { app, received } = courseApp();
  const response = await app(await courseRequest({ body: { entries: COURSE_ENTRIES }, files: [certPdf(), picPng()] }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "success", mppId: "TEST-DEV1=" });
  assert.deepEqual(received[0].entries, COURSE_ENTRIES);
  assert.match(received[0].rest, /name="file_cert"; filename="c.pdf"/);
  assert.match(received[0].rest, /name="file_pic"; filename="p.png"/);
});

test("POST /development without files passes no upload", async () => {
  const { app, received } = courseApp();
  assert.equal((await app(await courseRequest({ body: { entries: COURSE_ENTRIES } }))).status, 200);
  assert.equal(received[0].upload, null);
});

test("POST /development refuses bad entries and bad files with 400 before MPP", async () => {
  const { app, received } = courseApp();
  const cases = [
    [{ body: {} }, /entries is required/],
    [{ body: { entries: [["topic", "x"]] } }, /field topic is not allowed for a course/],
    [{ body: { entries: [["pic[]", "x"]] } }, /not allowed/],
    [{ body: { entries: COURSE_ENTRIES }, files: [{ field: "pic[]", file: courseFile("pic[]", "p.png", "image/png") }] }, /file_cert or file_pic/],
    [{ body: { entries: COURSE_ENTRIES }, files: [{ field: "file_cert", file: courseFile("file_cert", "c.png", "image/png") }] }, /ไม่ใช่ชนิดที่ MPP รับ \(application\/pdf\)/],
    [{ body: { entries: COURSE_ENTRIES }, files: [{ field: "file_pic", file: courseFile("file_pic", "p.gif", "image/gif") }] }, /ไม่ใช่ชนิดที่ MPP รับ \(image\/jpeg,image\/png\)/],
    [{ body: { entries: COURSE_ENTRIES }, files: [certPdf(), { field: "file_cert", file: courseFile("file_cert", "d.pdf", "application/pdf") }] }, /ไม่เกิน 1 ไฟล์/],
    [{ body: { entries: COURSE_ENTRIES }, files: [{ field: "file_pic", file: courseFile("file_pic", "big.png", "image/png", 10 * 1024 * 1024 + 1) }] }, /ใหญ่เกิน 10MB/],
  ];
  for (const [input, message] of cases) {
    const response = await app(await courseRequest(input));
    assert.equal(response.status, 400, String(message));
    assert.match((await response.json()).error, message);
  }
  assert.deepEqual(received, []);
});

test("POST /development/edit passes id, entries and an upload, and a course with files is 409", async () => {
  const ok = courseApp();
  const response = await ok.app(await courseRequest({
    path: "/development/edit", body: { id: "TEST-DEV1=", entries: [["benefit", "ใหม่"]] }, files: [picPng()],
  }));
  assert.equal(response.status, 200);
  assert.equal(ok.received[0].id, "TEST-DEV1=");
  assert.deepEqual(ok.received[0].entries, [["benefit", "ใหม่"]]);
  assert.match(ok.received[0].rest, /name="file_pic"/);

  const urls = ["https://mpp.example.test/files/devslf_pic/a.jpg"];
  const conflict = courseApp({
    async editDevelopment() {
      throw new MppInputError("attachment_exists", "attachment_exists", { attachments: urls });
    },
  });
  const refused = await conflict.app(await courseRequest({
    path: "/development/edit", body: { id: "TEST-DEV1=", entries: [] }, files: [picPng()],
  }));
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), { error: "attachment_exists", attachments: urls });

  const lacking = courseApp({
    async editDevelopment() {
      throw new MppInputError("field_not_allowed", "field x is not on the MPP edit form");
    },
  });
  const bad = await lacking.app(await courseRequest({ path: "/development/edit", body: { id: "a", entries: [["x", "1"]] } }));
  assert.equal(bad.status, 400);
});

test("POST /development/edit refuses a missing id or malformed entries before MPP", async () => {
  const { app, received } = courseApp();
  for (const body of [{ entries: [] }, { id: "", entries: [] }, { id: "a" }, { id: "a", entries: [["only-one"]] }]) {
    assert.equal((await app(await courseRequest({ path: "/development/edit", body }))).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(received, []);
});

test("POST /development/delete passes the id, and refuses a bad body", async () => {
  const { app, received } = courseApp();
  const send = (body) => app(new Request(`${URL_ROOT}/development/delete`, {
    method: "POST",
    headers: { authorization: `Bearer ${GOOD_TOKEN}`, origin: ALLOWED_ORIGIN },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
  assert.deepEqual(await (await send({ id: "TEST-DEV1=" })).json(), { status: "success" });
  assert.deepEqual(await (await send({ id: "gone" })).json(), { status: "not_found" });
  assert.equal((await send({ id: "" })).status, 400);
  assert.equal((await send("not json")).status, 400);
  assert.deepEqual(received.map((call) => call.id), ["TEST-DEV1=", "gone"]);
});

test("GET /development/list passes a CE year and page, and refuses a BE year or bad page", async () => {
  const { app, received } = courseApp();
  const response = await app(getRequest("/development/list?yr=2027&page=2"));
  assert.deepEqual(await response.json(), { count: 0, rows: [] });
  assert.deepEqual(received, [{ name: "list", yr: 2027, page: 2 }]);
  for (const query of ["yr=2570&page=1", "yr=2027&page=0", "yr=2027&page=101", "page=1"]) {
    assert.equal((await app(getRequest(`/development/list?${query}`))).status, 400, query);
  }
  assert.equal(received.length, 1);
});

test("GET /development/form reads the add form, or a saved course by id, and 404s an unknown id", async () => {
  const { app, received } = courseApp();
  assert.equal((await app(getRequest("/development/form"))).status, 200);
  assert.equal((await app(getRequest("/development/form?id=TEST-DEV1%3D"))).status, 200);
  assert.equal((await app(getRequest("/development/form?id=gone"))).status, 404);
  assert.equal((await app(getRequest("/development/form?id="))).status, 400);
  assert.deepEqual(received.map((call) => call.id ?? null), [null, "TEST-DEV1=", "gone"]);
});

test("the development routes need a valid token and fail as 502 when MPP fails", async () => {
  const { app, received } = courseApp({ async listDevelopment() { throw new Error("MPP course list failed: HTTP 500"); } });
  assert.equal((await app(getRequest("/development/list?yr=2027&page=1", { token: null }))).status, 401);
  assert.equal((await app(getRequest("/development/form", { token: "bad" }))).status, 401);
  assert.equal((await app(await courseRequest({ body: { entries: COURSE_ENTRIES }, token: null }))).status, 401);
  assert.equal((await app(getRequest("/development/list?yr=2027&page=1"))).status, 502);
  assert.deepEqual(received, []);
});
