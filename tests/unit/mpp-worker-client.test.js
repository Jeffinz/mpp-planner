// ABOUTME: Unit tests for the MPP relay client: login, add-form token, mission post and lookup.
// ABOUTME: A queued fake fetch keeps every test off the network and away from real credentials.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createMppClient,
  parseFormOptions,
  parseHiddenToken,
} from "../../cloudflare/mpp-relay/src/mpp.js";

const BASE = "https://mpp.example.test";
const USER = "Test.User";
const PASS = "s3cret-pass";

const ADD_PAGE = `<!doctype html><html><body>
<form id="formdata">
  <input type="hidden" name="token" value="tok&amp;123">
  <select name="type_cnflct_id">
    <option value="">--กรุณาเลือก--</option>
    <option value="TF-000001">พื้นที่ &amp; ชุมชน</option>
    <option value="TF-000006" selected>อื่น ๆ</option>
  </select>
  <label><input type="checkbox" name="cnflct_axs[]" value="AX-1"> ด้านเศรษฐกิจ</label>
  <label><input type="checkbox" name="cnflct_axs[]" value="AX-2"> ด้านสังคม</label>
  <label for="manage-a">ตัวเลือก ก</label>
  <input type="radio" id="manage-a" name="type_manage_id" value="TM-1">
  <input type="checkbox" name="flag" value="Y">
</form></body></html>`;

const ADD_PAGE_WITH_SESSION_CHECK = ADD_PAGE.replace(
  '<form id="formdata">',
  '<a href="/api/login/check_login">ตรวจสอบเซสชัน</a>\n<form id="formdata">'
);

const LIST_PAGE = `<div class="w-100 text-right"><label>จำนวน 1 รายการ</label></div>
<table><thead><tr>
<th>ลำดับ</th><th>ปีงบประมาณ</th><th>วันที่ปฏิบัติงาน</th><th>ชื่อโครงการ/กิจกรรม</th><th>จำนวนผู้เข้าร่วม</th><th>ผู้ดำเนินการ</th><td>Action</td>
</tr></thead>
<tr>
  <td>1</td><td>2027</td><td>5 พ.ย. 2569</td><td>กิจกรรมทดสอบ</td><td>10</td>
  <td>ผู้ทดสอบ</td>
  <td><a href="/mission/mission4_edit?id=mpp-abc">แก้ไข</a></td>
</tr></table>`;

const LOGIN_PAGE = `<html><body><form action="/api/login/check_login">
<input name="user"><input type="password" name="pass"><button>เข้าสู่ระบบ</button>
</form></body></html>`;

function jsonResponse(body, { status = 200, cookies = [] } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

function textResponse(html, { status = 200 } = {}) {
  return new Response(html, { status, headers: { "content-type": "text/html" } });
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

function client(queue) {
  const fake = fakeFetch(queue);
  return {
    ...fake,
    mpp: createMppClient({ baseUrl: BASE, user: USER, pass: PASS, fetchImpl: fake.fetchImpl }),
  };
}

function assertNoCredentials(message) {
  assert.ok(!message.includes(PASS), "error message leaked the password");
  assert.ok(!message.includes(USER.toLowerCase()), "error message leaked the user name");
}

test("login failure throws a stage error without credentials", async () => {
  const { mpp, calls } = client([jsonResponse({ status: "denied" })]);
  await assert.rejects(
    () => mpp.createMission({ type: 4, entries: [["date_work", "05/11/2569"]] }),
    (err) => {
      assert.match(err.message, /login/i);
      assertNoCredentials(err.message);
      return true;
    }
  );
  assert.equal(calls.length, 1);
});

test("a login page instead of JSON is a login failure", async () => {
  const { mpp, calls } = client([textResponse(LOGIN_PAGE)]);
  await assert.rejects(
    () => mpp.formOptions(4),
    (err) => {
      assert.match(err.message, /login/i);
      assertNoCredentials(err.message);
      return true;
    }
  );
  assert.equal(calls.length, 1);
});

test("an add page without a token fails at the add form stage", async () => {
  const { mpp, calls } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse("<html><body><form id=\"formdata\"></form></body></html>"),
  ]);
  await assert.rejects(
    () => mpp.createMission({ type: 4, entries: [["date_work", "05/11/2569"]] }),
    /add form/i
  );
  assert.equal(calls.length, 2);
});

test("an add page that is the login page fails at the add form stage", async () => {
  const { mpp, calls } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(LOGIN_PAGE),
  ]);
  await assert.rejects(
    () => mpp.formOptions(4),
    /add form failed: MPP returned its login page/i
  );
  assert.equal(calls.length, 2);
});

test("a valid add page that mentions check_login is not mistaken for a login page", async () => {
  const { mpp, calls } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(ADD_PAGE_WITH_SESSION_CHECK),
    jsonResponse({ status: "success" }),
  ]);

  const result = await mpp.createMission({ type: 4, entries: [["date_work", "05/11/2569"]] });

  assert.equal(result.status, "success");
  assert.equal(calls.length, 3);
});

test("createMission posts multipart fields and returns the looked-up id", async () => {
  const { mpp, calls } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(ADD_PAGE),
    jsonResponse({ status: "success" }),
    textResponse(LIST_PAGE),
  ]);

  const result = await mpp.createMission({
    type: 4,
    entries: [
      ["yr_bg", "2027"],
      ["date_work", "05/11/2569"],
      ["province_id", "94"],
      ["prjct_name", "กิจกรรมทดสอบ"],
    ],
  });

  assert.deepEqual(result, { status: "success", mppId: "mpp-abc" });
  assert.equal(calls.length, 4);

  const [loginCall, formCall, addCall, listCall] = calls;
  assert.equal(loginCall.url, `${BASE}/api/login/check_login`);
  assert.equal(loginCall.init.method, "POST");
  const loginBody = new URLSearchParams(loginCall.init.body);
  assert.equal(loginBody.get("user"), USER.toLowerCase());
  assert.equal(loginBody.get("pass"), PASS);

  assert.equal(formCall.url, `${BASE}/mission/mission4_add`);
  assert.equal(formCall.init.method, "GET");
  assert.equal(formCall.init.headers.cookie, "MPP=sess123");

  assert.equal(addCall.url, `${BASE}/api/mission/mission4_add`);
  assert.equal(addCall.init.method, "POST");
  assert.ok(addCall.init.body instanceof FormData);
  assert.equal(addCall.init.body.get("token"), "tok&123");
  assert.equal(addCall.init.body.get("prjct_name"), "กิจกรรมทดสอบ");
  assert.equal(addCall.init.body.get("date_work"), "05/11/2569");
  assert.equal(addCall.init.headers.cookie, "MPP=sess123");
  assert.equal(addCall.init.headers["content-type"], undefined);

  assert.equal(listCall.url, `${BASE}/api/mission/mission4_list`);
  const listBody = new URLSearchParams(listCall.init.body);
  assert.equal(listBody.get("date_b"), "05/11/2569");
  assert.equal(listBody.get("date_e"), "05/11/2569");
  assert.equal(listBody.get("yr_bg"), "2027");
});

test("time_out stays time_out and skips the list lookup", async () => {
  const { mpp, calls } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(ADD_PAGE),
    jsonResponse({ status: "time_out" }),
  ]);

  const result = await mpp.createMission({ type: 4, entries: [["date_work", "05/11/2569"]] });

  assert.equal(result.status, "time_out");
  assert.equal(calls.length, 3);
});

test("a non-JSON add response is needs_check, never a definite error", async () => {
  const { mpp } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(ADD_PAGE),
    textResponse("<html><body>unexpected</body></html>"),
  ]);

  const result = await mpp.createMission({ type: 4, entries: [["date_work", "05/11/2569"]] });

  assert.equal(result.status, "needs_check");
  assert.match(result.message, /non-JSON/i);
  assert.match(result.message, /unconfirmed/i);
});

test("an unknown add status is needs_check, because MPP may have created the mission", async () => {
  const { mpp } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(ADD_PAGE),
    jsonResponse({ status: "weird_new_status" }),
  ]);

  const result = await mpp.createMission({ type: 4, entries: [["date_work", "05/11/2569"]] });

  assert.equal(result.status, "needs_check");
  assert.match(result.message, /weird_new_status/);
  assert.match(result.message, /unconfirmed/i);
});

test("an add reply without a status is needs_check", async () => {
  const { mpp } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(ADD_PAGE),
    jsonResponse({ message: "ok?" }),
  ]);

  const result = await mpp.createMission({ type: 4, entries: [["date_work", "05/11/2569"]] });

  assert.equal(result.status, "needs_check");
  assert.match(result.message, /no status/i);
});

test("MPP's own duplicate statuses pass through untouched", async () => {
  for (const status of ["dup_snd", "duplc"]) {
    const { mpp } = client([
      jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
      textResponse(ADD_PAGE),
      jsonResponse({ status }),
    ]);

    const result = await mpp.createMission({ type: 4, entries: [["date_work", "05/11/2569"]] });

    assert.equal(result.status, status);
  }
});

test("a failed list lookup leaves mppId undefined but keeps success", async () => {
  const { mpp, calls } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(ADD_PAGE),
    jsonResponse({ status: "success" }),
    textResponse("server error", { status: 500 }),
  ]);

  const result = await mpp.createMission({
    type: 4,
    entries: [["date_work", "05/11/2569"], ["prjct_name", "กิจกรรมทดสอบ"]],
  });

  assert.deepEqual(result, { status: "success" });
  assert.equal(calls.length, 4);
});

test("reference maps kinds to api_core endpoints and returns the array", async () => {
  const { mpp, calls } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    jsonResponse([{ district_id: "9401", district_name_thai: "เมือง" }]),
  ]);

  const rows = await mpp.reference("district", { id: "94" });

  assert.deepEqual(rows, [{ district_id: "9401", district_name_thai: "เมือง" }]);
  assert.equal(calls[1].url, `${BASE}/api/api_core/get_district`);
  assert.equal(new URLSearchParams(calls[1].init.body).get("id"), "94");
  assert.equal(calls.filter((call) => call.url.endsWith("/login/check_login")).length, 1);
});

test("reference rejects an unknown kind before any fetch", async () => {
  const { mpp, calls } = client([]);
  await assert.rejects(() => mpp.reference("constructor", {}), /unknown kind/i);
  assert.equal(calls.length, 0);
});

test("parseHiddenToken reads the token in any attribute order", () => {
  assert.equal(parseHiddenToken(`<input value="tok&amp;1" type="hidden" name="token" id="token">`), "tok&1");
  assert.equal(parseHiddenToken(`<input type='hidden' name='token' value='x&#39;y'>`), "x'y");
  assert.equal(parseHiddenToken(`<input type="hidden" name="csrf" value="nope">`), null);
});

test("parseFormOptions groups selects and checkboxes by name", () => {
  const { fields } = parseFormOptions(ADD_PAGE);
  assert.deepEqual(fields.type_cnflct_id, [
    { value: "", label: "--กรุณาเลือก--" },
    { value: "TF-000001", label: "พื้นที่ & ชุมชน" },
    { value: "TF-000006", label: "อื่น ๆ" },
  ]);
  assert.deepEqual(fields["cnflct_axs[]"], [
    { value: "AX-1", label: "ด้านเศรษฐกิจ" },
    { value: "AX-2", label: "ด้านสังคม" },
  ]);
  assert.deepEqual(fields.type_manage_id, [{ value: "TM-1", label: "ตัวเลือก ก" }]);
  assert.deepEqual(fields.flag, [{ value: "Y", label: "Y" }]);
  assert.equal(fields.token, undefined);
});
