// ABOUTME: Unit tests for the browser relay client: token header, mission body, error and URL handling.
// ABOUTME: Fake fetch and fake token source keep every test off the network.
import test from "node:test";
import assert from "node:assert/strict";
import { createRelayClient } from "../../js/domain/mpp-relay-client.js";
import { RELAY_URL } from "../../js/mpp-relay-config.js";

const BASE = "https://relay.example.test";
const TOKEN = "id-token-123";

function jsonResponse(body, { status = 200 } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function textResponse(text, { status = 200 } = {}) {
  return new Response(text, { status, headers: { "content-type": "text/plain" } });
}

function fakeFetch(queue) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (queue.length === 0) throw new Error(`unexpected fetch: ${url}`);
    return queue.shift();
  };
  return { calls, fetchImpl };
}

function client(queue, { token = TOKEN } = {}) {
  const fake = fakeFetch(queue);
  const relay = createRelayClient({
    baseUrl: BASE,
    getIdToken: () => token,
    fetchImpl: fake.fetchImpl,
  });
  return { ...fake, relay };
}

test("config exports the deployed relay URL", () => {
  assert.equal(RELAY_URL, "https://mpp-relay.k-khemkhao.workers.dev");
});

test("formOptions gets the form for a type with a bearer token", async () => {
  const { relay, calls } = client([jsonResponse({ fields: { prjct_name: [] } })]);

  const result = await relay.formOptions(4);

  assert.deepEqual(result, { fields: { prjct_name: [] } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${BASE}/form/4`);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.headers.authorization, `Bearer ${TOKEN}`);
});

test("sendMission posts multipart type and JSON entries and returns the parsed result", async () => {
  const { relay, calls } = client([
    jsonResponse({ status: "success", mppId: "mpp-abc" }, { status: 201 }),
  ]);
  const entries = [
    ["prjct_name", "กิจกรรมทดสอบ"],
    ["date_work", "05/11/2569"],
  ];

  const result = await relay.sendMission({ type: 4, entries });

  assert.deepEqual(result, { status: "success", mppId: "mpp-abc" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${BASE}/missions`);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(calls[0].init.headers["content-type"], undefined);
  const body = calls[0].init.body;
  assert.ok(body instanceof FormData);
  assert.deepEqual([...body.keys()], ["type", "entries"]);
  assert.equal(body.get("type"), "4");
  assert.equal(body.get("entries"), JSON.stringify(entries));
});

const photo = (name) => new File([new Uint8Array([1, 2, 3])], name, { type: "image/jpeg" });

test("sendMission with files adds the manifest and then each file as pic[]", async () => {
  const { relay, calls } = client([jsonResponse({ status: "success" })]);
  const files = [photo("a.jpg"), photo("b.jpg")];
  await relay.sendMission({ type: 4, entries: [["prjct_name", "x"]], files });
  const body = calls[0].init.body;
  assert.deepEqual([...body.keys()], ["type", "entries", "manifest", "pic[]", "pic[]"]);
  assert.deepEqual(JSON.parse(body.get("manifest")), [
    { field: "pic[]", name: "a.jpg", type: "image/jpeg", size: 3 },
    { field: "pic[]", name: "b.jpg", type: "image/jpeg", size: 3 },
  ]);
  assert.deepEqual(body.getAll("pic[]").map((file) => file.name), ["a.jpg", "b.jpg"]);
});

test("editMission with files sends id before the entries, manifest and pic[] parts", async () => {
  const { relay, calls } = client([jsonResponse({ status: "success" })]);
  await relay.editMission({ type: 4, id: "mpp-1", entries: [], files: [photo("a.jpg")] });
  assert.deepEqual([...calls[0].init.body.keys()], ["type", "id", "entries", "manifest", "pic[]"]);
});

test("a 409 from the relay rejects with attachment_exists, its status and MPP's file URLs", async () => {
  const url = "https://mpp.sbpac.go.th/files/mission4/a.jpg";
  const { relay } = client([jsonResponse({ error: "attachment_exists", attachments: [url] }, { status: 409 })]);
  await assert.rejects(
    () => relay.editMission({ type: 4, id: "mpp-1", entries: [], files: [photo("a.jpg")] }),
    (error) => error.status === 409 && error.message === "attachment_exists"
      && JSON.stringify(error.attachments) === JSON.stringify([url]),
  );
});

test("a relay error body becomes the thrown message plus status", async () => {
  const { relay } = client([jsonResponse({ error: "field prjct_name is not allowed" }, { status: 400 })]);

  await assert.rejects(
    () => relay.sendMission({ type: 4, entries: [["token_field", "x"]] }),
    (err) => {
      assert.equal(err.message, "field prjct_name is not allowed");
      assert.equal(err.status, 400);
      assert.ok(!err.message.includes(TOKEN), "error message leaked the token");
      return true;
    }
  );
});

test("a non-JSON failure body falls back to the status message", async () => {
  const { relay } = client([textResponse("bad gateway", { status: 502 })]);

  await assert.rejects(
    () => relay.formOptions(4),
    (err) => {
      assert.equal(err.message, "relay request failed with status 502");
      assert.equal(err.status, 502);
      return true;
    }
  );
});

test("a JSON failure body without an error field falls back to the status message", async () => {
  const { relay } = client([jsonResponse({ message: "nope" }, { status: 403 })]);

  await assert.rejects(
    () => relay.reference("province", {}),
    (err) => {
      assert.equal(err.message, "relay request failed with status 403");
      assert.equal(err.status, 403);
      return true;
    }
  );
});

test("a non-JSON success body throws a clear error instead of a SyntaxError", async () => {
  const { relay } = client([textResponse("<html>oops</html>")]);

  await assert.rejects(() => relay.formOptions(4), (err) => {
    assert.equal(err.message, "relay returned invalid JSON");
    assert.ok(!(err instanceof SyntaxError));
    return true;
  });
});

test("reference encodes the kind and skips null or undefined params", async () => {
  const { relay, calls } = client([jsonResponse([{ district_id: "9401" }])]);

  const rows = await relay.reference("a/b", {
    id: "94",
    q: "mueang & x",
    missing: undefined,
    blank: null,
  });

  assert.deepEqual(rows, [{ district_id: "9401" }]);
  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.origin, BASE);
  assert.equal(url.pathname, "/reference/a%2Fb");
  assert.equal(url.searchParams.get("id"), "94");
  assert.equal(url.searchParams.get("q"), "mueang & x");
  assert.equal(url.searchParams.has("missing"), false);
  assert.equal(url.searchParams.has("blank"), false);
  assert.equal(calls[0].init.headers.authorization, `Bearer ${TOKEN}`);
});

test("reference without params sends no query string", async () => {
  const { relay, calls } = client([jsonResponse([])]);

  await relay.reference("province");

  assert.equal(calls[0].url, `${BASE}/reference/province`);
});

test("an async token source returning an object token is refreshed per request", async () => {
  const fake = fakeFetch([jsonResponse({ ok: 1 }), jsonResponse({ ok: 2 })]);
  const tokens = ["first-token", "second-token"];
  let issued = 0;
  const relay = createRelayClient({
    baseUrl: BASE,
    getIdToken: async () => ({ token: tokens[issued++] }),
    fetchImpl: fake.fetchImpl,
  });

  await relay.formOptions(4);
  await relay.formOptions(4);

  assert.equal(issued, 2);
  assert.equal(fake.calls[0].init.headers.authorization, "Bearer first-token");
  assert.equal(fake.calls[1].init.headers.authorization, "Bearer second-token");
});

test("the token is fetched after pending request work and before fetch", async () => {
  const events = [];
  const relay = createRelayClient({
    baseUrl: BASE,
    getIdToken: async () => {
      events.push("token");
      return TOKEN;
    },
    fetchImpl: async () => {
      events.push("fetch");
      return jsonResponse({ ok: true });
    },
  });

  await relay.formOptions(4);

  assert.deepEqual(events, ["token", "fetch"]);
});

test("editMission posts multipart type, id and JSON entries with a bearer token", async () => {
  const { relay, calls } = client([jsonResponse({ status: "success" })]);
  const entries = [["prjct_name", "ใหม่"], ["frwd_dt", ""]];
  const result = await relay.editMission({ type: 4, id: "mpp-1", entries });
  assert.deepEqual(result, { status: "success" });
  assert.equal(calls[0].url, `${BASE}/missions/edit`);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(calls[0].init.headers["content-type"], undefined);
  const body = calls[0].init.body;
  assert.ok(body instanceof FormData);
  assert.equal(body.get("type"), "4");
  assert.equal(body.get("id"), "mpp-1");
  assert.equal(body.get("entries"), JSON.stringify(entries));
});

test("deleteMission posts type and id as JSON", async () => {
  const { relay, calls } = client([jsonResponse({ status: "not_found" })]);
  assert.deepEqual(await relay.deleteMission({ type: 4, id: "mpp-1" }), { status: "not_found" });
  assert.equal(calls[0].url, `${BASE}/missions/delete`);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(calls[0].init.body), { type: 4, id: "mpp-1" });
});

test("listMissions gets one page of a type's list for a CE year", async () => {
  const answer = { count: 1, rows: [{ id: "TEST-4=", title: "กิจกรรม", dateText: "5 พ.ย. 2569" }] };
  const { relay, calls } = client([jsonResponse(answer)]);
  assert.deepEqual(await relay.listMissions({ type: 4, yr: 2027, page: 2 }), answer);
  assert.equal(calls[0].url, `${BASE}/missions/list?type=4&yr=2027&page=2`);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.headers.authorization, `Bearer ${TOKEN}`);
});

test("missionDetail gets a mission's values and files, its id encoded", async () => {
  const answer = { status: "success", title: "t", values: { topic: "t" }, attachments: [] };
  const { relay, calls } = client([jsonResponse(answer)]);
  assert.deepEqual(await relay.missionDetail({ type: 2, id: "a+b=" }), answer);
  assert.equal(calls[0].url, `${BASE}/missions/detail?type=2&id=a%2Bb%3D`);
});

test("missionDetail reads the relay's 404 not_found as a not_found answer", async () => {
  const { relay } = client([jsonResponse({ error: "not_found" }, { status: 404 })]);
  assert.deepEqual(await relay.missionDetail({ type: 2, id: "gone" }), { status: "not_found" });
});

test("missionDetail still throws any other failure", async () => {
  const { relay } = client([jsonResponse({ error: "mpp request failed" }, { status: 502 })]);
  await assert.rejects(() => relay.missionDetail({ type: 2, id: "x" }), { status: 502 });
});

test("listHolidays gets a CE year's rows", async () => {
  const answer = { rows: [{ id: "h-1=", holidayDate: "11/11/2569", detail: "วันหยุด" }] };
  const { relay, calls } = client([jsonResponse(answer)]);
  assert.deepEqual(await relay.listHolidays({ yr: "2026" }), answer);
  assert.equal(calls[0].url, `${BASE}/holidays?yr=2026`);
  assert.equal(calls[0].init.method, "GET");
});

test("addHoliday posts the ISO date and detail as JSON", async () => {
  const { relay, calls } = client([jsonResponse({ status: "success", id: "h-1=" })]);
  assert.deepEqual(await relay.addHoliday({ date: "2026-11-11", detail: "วันหยุด" }), { status: "success", id: "h-1=" });
  assert.equal(calls[0].url, `${BASE}/holidays`);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(calls[0].init.body), { date: "2026-11-11", detail: "วันหยุด" });
});

test("deleteHoliday posts the id as JSON", async () => {
  const { relay, calls } = client([jsonResponse({ status: "success" })]);
  assert.deepEqual(await relay.deleteHoliday({ id: "h-1=" }), { status: "success" });
  assert.equal(calls[0].url, `${BASE}/holidays/delete`);
  assert.deepEqual(JSON.parse(calls[0].init.body), { id: "h-1=" });
});

const cert = () => ({ field: "file_cert", file: new File([new Uint8Array([37, 80])], "c.pdf", { type: "application/pdf" }) });
const pic = () => ({ field: "file_pic", file: new File([new Uint8Array([1, 2, 3])], "p.png", { type: "image/png" }) });

test("sendDevelopment posts entries, then a manifest and each file under its own part name", async () => {
  const { relay, calls } = client([jsonResponse({ status: "success" })]);
  await relay.sendDevelopment({ entries: [["dev_name", "x"]], files: [cert(), pic()] });
  assert.equal(calls[0].url, `${BASE}/development`);
  assert.equal(calls[0].init.method, "POST");
  const body = calls[0].init.body;
  assert.deepEqual([...body.keys()], ["entries", "manifest", "file_cert", "file_pic"]);
  assert.deepEqual(JSON.parse(body.get("entries")), [["dev_name", "x"]]);
  assert.deepEqual(JSON.parse(body.get("manifest")), [
    { field: "file_cert", name: "c.pdf", type: "application/pdf", size: 2 },
    { field: "file_pic", name: "p.png", type: "image/png", size: 3 },
  ]);
  assert.equal(body.get("file_cert").name, "c.pdf");
});

test("sendDevelopment without files sends no manifest", async () => {
  const { relay, calls } = client([jsonResponse({ status: "success" })]);
  await relay.sendDevelopment({ entries: [] });
  assert.deepEqual([...calls[0].init.body.keys()], ["entries"]);
});

test("editDevelopment sends id first, and a 409 carries MPP's file URLs", async () => {
  const urls = ["https://mpp.example/files/devslf_pic/a.jpg"];
  const { relay, calls } = client([jsonResponse({ error: "attachment_exists", attachments: urls }, { status: 409 })]);
  await assert.rejects(
    () => relay.editDevelopment({ id: "TEST-DEV1=", entries: [], files: [pic()] }),
    { status: 409, message: "attachment_exists", attachments: urls },
  );
  assert.equal(calls[0].url, `${BASE}/development/edit`);
  assert.deepEqual([...calls[0].init.body.keys()], ["id", "entries", "manifest", "file_pic"]);
});

test("deleteDevelopment posts the id as JSON", async () => {
  const { relay, calls } = client([jsonResponse({ status: "success" })]);
  await relay.deleteDevelopment({ id: "a=" });
  assert.equal(calls[0].url, `${BASE}/development/delete`);
  assert.equal(calls[0].init.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(calls[0].init.body), { id: "a=" });
});

test("listDevelopment gets one page for a CE year", async () => {
  const answer = { count: 0, rows: [] };
  const { relay, calls } = client([jsonResponse(answer)]);
  assert.deepEqual(await relay.listDevelopment({ yr: 2027, page: 3 }), answer);
  assert.equal(calls[0].url, `${BASE}/development/list?yr=2027&page=3`);
});

test("developmentForm reads the add form without an id, a saved course with one, and 404 is not_found", async () => {
  const { relay, calls } = client([
    jsonResponse({ status: "success" }), jsonResponse({ status: "success" }), jsonResponse({ error: "not_found" }, { status: 404 }),
  ]);
  await relay.developmentForm({});
  await relay.developmentForm({ id: "a+b=" });
  assert.deepEqual(await relay.developmentForm({ id: "gone" }), { status: "not_found" });
  assert.equal(calls[0].url, `${BASE}/development/form`);
  assert.equal(calls[1].url, `${BASE}/development/form?id=a%2Bb%3D`);
});
