// ABOUTME: Unit tests for the MPP relay client: login, add-form token, mission post and lookup.
// ABOUTME: A queued fake fetch keeps every test off the network and away from real credentials.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MppInputError,
  createMppClient,
  parseFormOptions,
  parseHiddenToken,
} from "../../cloudflare/mpp-relay/src/mpp.js";
import { readLeadingFields } from "../../cloudflare/mpp-relay/src/multipart.js";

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

test("reference psn posts the group id and ends with MPP's own other-person option", async () => {
  const { mpp, calls } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    jsonResponse([{ group_psn_lst_id: "PL-1", group_psn_lst_name: "กำนัน" }]),
  ]);

  const rows = await mpp.reference("psn", { id: "GP-000001" });

  assert.equal(calls[1].url, `${BASE}/api/api_core/get_type_psn`);
  assert.equal(new URLSearchParams(calls[1].init.body).get("id"), "GP-000001");
  assert.deepEqual(rows, [
    { group_psn_lst_id: "PL-1", group_psn_lst_name: "กำนัน" },
    { group_psn_lst_id: "OTHR", group_psn_lst_name: "อื่น ๆ (ระบุ)" },
  ]);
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

const RADIO_PAGE = `
<div class="col"><label class="radio"><input type="radio" name="type_cnflct_lv_id" value="TL-000001"/><span></span></label></div><div><div>ระดับต่ำ</div></div>
<div class="col"><label class="radio"><input type="radio" name="type_cnflct_lv_id" value="TL-000002"/><span></span></label></div><div><div>ระดับสูง</div></div>
<div class="col"><label class="checkbox"><input type="checkbox" name="cnflct_axs[]" value="TX-000001"/><span></span></label></div><div><div></div></div>
<div class="col"><label class="checkbox"><input type="checkbox" name="cnflct_axs[]" value="TX-000002"/><span></span></label></div>
<div class="col"><label class="checkbox"><input type="checkbox" name="cnflct_axs[]" value="TX-000003"/><span></span></label></div><div><div>ระนาบผู้นำ</div></div>`;

test("radio and checkbox labels come from the div after the label", () => {
  const { fields } = parseFormOptions(RADIO_PAGE);
  assert.deepEqual(fields.type_cnflct_lv_id, [
    { value: "TL-000001", label: "ระดับต่ำ" },
    { value: "TL-000002", label: "ระดับสูง" },
  ]);
});

test("an empty adjacent div and a missing one fall back to the code, never the neighbour", () => {
  const { fields } = parseFormOptions(RADIO_PAGE);
  assert.deepEqual(
    fields["cnflct_axs[]"].map((option) => option.label),
    ["TX-000001", "TX-000002", "ระนาบผู้นำ"],
  );
});

test("every radio and checkbox on the real type 1 add page has Thai text, not a code", () => {
  const html = readFileSync(new URL("../fixtures/mpp/mission1-add.html", import.meta.url), "utf8");
  const { fields } = parseFormOptions(html);
  const code = /^(T[A-Z]|GP)-\d+$|^(H|L|C|N|R|P[1-4])$/;
  const choices = ["type_cnflct_lv_id", "cnflct_axs[]", "type_manage_id", "pwr_inflnc_id", "type_impct_id", "stkhldr_attd_id", "level_pblc_id"];
  for (const name of choices) {
    assert.ok(fields[name]?.length > 0, `${name} has options`);
    for (const option of fields[name]) assert.doesNotMatch(option.label, code, `${name} ${option.value}`);
  }
  assert.equal(fields.stkhldr_attd_id.find((option) => option.value === "C").label.length > 0, true);
});

const EDIT_PAGE = `<form><input type="hidden" name="id" value="TEST-1=">
<input type="text" name="topic" value="หัวข้อ &amp; ทดสอบ"><input type="file" name="file_attch">
<select name="type_cnflct_id"><option value="">--</option><option value="TF-000002" selected>x</option></select>
<label><input type="checkbox" name="cnflct_axs[]" value="TX-1" checked></label>
<label><input type="checkbox" name="cnflct_axs[]" value="TX-2"></label>
<textarea name="cnflct_decs">บรรยาย
สองบรรทัด</textarea><input type="hidden" name="latitude" value="6.8">
<input type="text" name="frwd_dt" value="เดิม"></form>`;

const UNKNOWN_ID_PAGE = readFileSync(
  new URL("../fixtures/mpp/mission-edit-unknown-id.html", import.meta.url),
  "utf8"
);

function signedIn(...rest) {
  return client([jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }), ...rest]);
}

test("editMission fetches the edit page, posts id and entries, and fills the fields it did not get", async () => {
  const { mpp, calls } = signedIn(textResponse(EDIT_PAGE), jsonResponse({ status: "success" }));
  const result = await mpp.editMission({ type: 1, id: "TEST-1=", entries: [["topic", "ใหม่"], ["frwd_dt", ""]] });
  assert.deepEqual(result, { status: "success" });
  assert.equal(calls[1].url, `${BASE}/mission/mission1_edit?id=TEST-1%3D`);
  assert.equal(calls[1].init.method, "GET");
  assert.equal(calls[2].url, `${BASE}/api/mission/mission1_edit`);
  assert.equal(calls[2].init.method, "POST");
  assert.equal(calls[2].init.headers.cookie, "MPP=sess123");
  const body = calls[2].init.body;
  assert.ok(body instanceof FormData);
  assert.equal(body.get("id"), "TEST-1=");
  assert.equal(body.get("topic"), "ใหม่");
  assert.equal(body.get("frwd_dt"), "");
  assert.deepEqual(body.getAll("cnflct_axs[]"), ["TX-1"]);
  assert.equal(body.get("cnflct_decs"), "บรรยาย\nสองบรรทัด");
  assert.equal(body.get("latitude"), "6.8");
  assert.equal(body.get("token"), null);
  assert.equal(body.get("file_attch"), null);
  assert.deepEqual([...body.keys()].slice(0, 3), ["id", "topic", "frwd_dt"]);
});

test("editMission sends stakeholder cells under MPP's names and drops the page's bare template cells", async () => {
  const page = readFileSync(new URL("../fixtures/mpp/mission1-edit.html", import.meta.url), "utf8");
  const { mpp, calls } = signedIn(textResponse(page), jsonResponse({ status: "success" }));
  const result = await mpp.editMission({
    type: 1,
    id: "TEST-1=",
    entries: [["topic", "ใหม่"], ["stkhldr[0][group_psn_id]", "GP-000001"], ["stkhldr[1][level_pblc_id]", "P2"]],
  });
  assert.deepEqual(result, { status: "success" });
  const body = calls[2].init.body;
  assert.equal(body.get("stkhldr[0][group_psn_id]"), "GP-000001");
  assert.equal(body.get("stkhldr[1][level_pblc_id]"), "P2");
  for (const bare of ["group_psn_id", "pwr_inflnc_id", "type_impct_id", "stkhldr_attd_id", "level_pblc_id"]) {
    assert.equal(body.get(bare), null, bare);
  }
  assert.ok(body.get("type_cnflct_id"), "other page fields are still filled in");
});

// Two MPP rows; the repeater numbers them from 0 on submit, and row 0 has a note the planner lacks.
const TABLE_EDIT_PAGE = `<form><input type="hidden" name="id" value="TEST-1=">
<input type="text" name="topic" value="เดิม">
<div data-repeater-list="stkhldr">
<div data-repeater-item><select name="group_psn_id"><option value="GP-000001" selected>a</option></select><textarea name="level_pblc_decs">โน้ต</textarea></div>
<div data-repeater-item><select name="group_psn_id"><option value="GP-000002" selected>b</option></select></div>
<a data-repeater-create></a></div></form>`;

test("editMission with no stakeholder cell re-posts MPP's own rows under the submitted names", async () => {
  const { mpp, calls } = signedIn(textResponse(TABLE_EDIT_PAGE), jsonResponse({ status: "success" }));
  await mpp.editMission({ type: 1, id: "TEST-1=", entries: [["topic", "ใหม่"]] });
  const body = calls[2].init.body;
  assert.equal(body.get("stkhldr[0][group_psn_id]"), "GP-000001");
  assert.equal(body.get("stkhldr[0][level_pblc_decs]"), "โน้ต");
  assert.equal(body.get("stkhldr[1][group_psn_id]"), "GP-000002");
});

test("editMission stakeholder cells replace every row of MPP's table", async () => {
  const { mpp, calls } = signedIn(textResponse(TABLE_EDIT_PAGE), jsonResponse({ status: "success" }));
  await mpp.editMission({ type: 1, id: "TEST-1=", entries: [["stkhldr[0][group_psn_id]", "GP-000009"]] });
  const body = calls[2].init.body;
  assert.deepEqual(body.getAll("stkhldr[0][group_psn_id]"), ["GP-000009"]);
  assert.deepEqual([...body.keys()].filter((name) => name.startsWith("stkhldr")), ["stkhldr[0][group_psn_id]"]);
  assert.equal(body.get("topic"), "เดิม", "fields outside the table are still filled in");
});

test("editMission refuses a stakeholder cell on a type without the table", async () => {
  const { mpp } = signedIn(textResponse(EDIT_PAGE));
  await assert.rejects(
    () => mpp.editMission({ type: 4, id: "TEST-1=", entries: [["stkhldr[0][group_psn_id]", "x"]] }),
    { code: "field_not_allowed" },
  );
});

test("editMission answers not_found without posting when the page has no id", async () => {
  const { mpp, calls } = signedIn(textResponse(UNKNOWN_ID_PAGE));
  assert.deepEqual(await mpp.editMission({ type: 4, id: "gone", entries: [] }), { status: "not_found" });
  assert.equal(calls.length, 2);
});

test("an edit page with neither an id nor MPP's not-found notice is a failure, not not_found", async () => {
  const { mpp, calls } = signedIn(textResponse("<html><body>ระบบปิดปรับปรุง</body></html>"));
  await assert.rejects(() => mpp.editMission({ type: 4, id: "x", entries: [] }), /edit page failed/i);
  assert.equal(calls.length, 2);
});

test("an edit page that is the login page is a failure, not not_found", async () => {
  const { mpp, calls } = signedIn(textResponse(LOGIN_PAGE));
  await assert.rejects(() => mpp.deleteMission({ type: 4, id: "x" }), /login page/i);
  assert.equal(calls.length, 2);
});

test("editMission rejects a field the edit page does not have", async () => {
  const { mpp, calls } = signedIn(textResponse(EDIT_PAGE));
  await assert.rejects(
    () => mpp.editMission({ type: 1, id: "TEST-1=", entries: [["topic", "x"], ["spvr_secret", "y"]] }),
    (err) => {
      assert.ok(err instanceof MppInputError);
      assert.equal(err.code, "field_not_allowed");
      assert.equal(err.field, "spvr_secret");
      return true;
    }
  );
  assert.equal(calls.length, 2);
});

test("editMission drops a schema field the edit page lacks instead of refusing the edit", async () => {
  // A schema field the live edit page lacks (here the page has no type_cprtn_id) must be dropped, not refuse the edit.
  const page = `<form><input type="hidden" name="id" value="TEST-3="><input name="topic" value="t"></form>`;
  const { mpp, calls } = signedIn(textResponse(page), jsonResponse({ status: "success" }));
  const result = await mpp.editMission({ type: 3, id: "TEST-3=", entries: [["topic", "ใหม่"], ["type_cprtn_id", "TC-1"]] });
  assert.deepEqual(result, { status: "success" });
  assert.equal(calls[2].init.body.get("type_cprtn_id"), null);
  assert.equal(calls[2].init.body.get("topic"), "ใหม่");
});

test("editMission keeps MPP's duplc and maps a non-JSON answer to needs_check", async () => {
  const duplicate = signedIn(textResponse(EDIT_PAGE), jsonResponse({ status: "duplc" }));
  assert.deepEqual(await duplicate.mpp.editMission({ type: 1, id: "TEST-1=", entries: [] }), { status: "duplc" });
  const garbled = signedIn(textResponse(EDIT_PAGE), textResponse("<html>error</html>"));
  const result = await garbled.mpp.editMission({ type: 1, id: "TEST-1=", entries: [] });
  assert.equal(result.status, "needs_check");
  assert.match(result.message, /edit post/i);
});

test("deleteMission posts the id form-encoded after checking the edit page", async () => {
  const page = EDIT_PAGE;
  const { mpp, calls } = signedIn(textResponse(page), jsonResponse({ status: "success" }));
  assert.deepEqual(await mpp.deleteMission({ type: 4, id: "TEST-1=" }), { status: "success" });
  assert.equal(calls[1].url, `${BASE}/mission/mission4_edit?id=TEST-1%3D`);
  assert.equal(calls[2].url, `${BASE}/api/mission/mission4_del`);
  assert.equal(calls[2].init.method, "POST");
  assert.equal(calls[2].init.headers["content-type"], "application/x-www-form-urlencoded");
  const params = new URLSearchParams(calls[2].init.body);
  assert.equal(params.get("id"), "TEST-1=");
  assert.equal(params.get("token"), null);
});

test("deleteMission of an id MPP no longer has is not_found with no delete post", async () => {
  const { mpp, calls } = signedIn(textResponse(UNKNOWN_ID_PAGE));
  assert.deepEqual(await mpp.deleteMission({ type: 4, id: "gone" }), { status: "not_found" });
  assert.equal(calls.length, 2);
});

const EDIT_WITH_IMAGE = `<form><input type="hidden" name="id" value="TEST-4=">
<div class="preview-img" id="preview-img"><img src="/files/mission4/a.jpg?tm=1:2"></div>
<input type="file" name="file_attch" accept="image/*" multiple></form>`;
const EDIT_WITHOUT_FILES = `<form><input type="hidden" name="id" value="TEST-4=">
<div class="preview-img" id="preview-img"><img src="/imgs/no-img.png"></div>
<input type="file" name="file_attch" accept="image/*" multiple></form>`;
const DETAIL_WITH_IMAGE = `<div id="preview-img"><a href="/files/mission4/b.jpg"><img src="/files/mission4/b.jpg"></a></div>`;

test("missionFiles reads the files the edit page shows without opening the detail page", async () => {
  const { mpp, calls } = signedIn(textResponse(EDIT_WITH_IMAGE));
  assert.deepEqual(await mpp.missionFiles({ type: 4, id: "TEST-4=" }), [`${BASE}/files/mission4/a.jpg`]);
  assert.equal(calls.length, 2);
});

test("missionFiles opens the detail page when the edit page shows no file", async () => {
  const { mpp, calls } = signedIn(textResponse(EDIT_WITHOUT_FILES), textResponse(DETAIL_WITH_IMAGE));
  assert.deepEqual(await mpp.missionFiles({ type: 4, id: "TEST-4=" }), [`${BASE}/files/mission4/b.jpg`]);
  assert.equal(calls[2].url, `${BASE}/iframe/mission/mission4_dt?id=TEST-4%3D`);
  assert.equal(calls[2].init.method, "GET");
  assert.equal(calls[2].init.headers.cookie, "MPP=sess123");
});

test("missionFiles fails when the detail page is MPP's login page", async () => {
  const { mpp } = signedIn(textResponse(EDIT_WITHOUT_FILES), textResponse(LOGIN_PAGE));
  await assert.rejects(() => mpp.missionFiles({ type: 4, id: "TEST-4=" }), /detail page failed/i);
});

test("missionFiles of an id MPP does not have is null", async () => {
  const { mpp, calls } = signedIn(textResponse(UNKNOWN_ID_PAGE));
  assert.equal(await mpp.missionFiles({ type: 4, id: "gone" }), null);
  assert.equal(calls.length, 2);
});

// The file parts of a planner request, as the relay route hands them to the client.
async function uploadOf(files) {
  const form = new FormData();
  form.append("type", "4");
  form.append("manifest", JSON.stringify(files.map((file) => ({ field: "pic[]", name: file.name, type: file.type, size: file.size }))));
  for (const file of files) form.append("pic[]", file);
  const encoded = new Response(form);
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  const request = new Request("https://relay.example.test/missions", {
    method: "POST",
    body: bytes,
    headers: { "content-type": encoded.headers.get("content-type"), "content-length": String(bytes.byteLength) },
  });
  const { boundary, rest, restLength } = await readLeadingFields(request);
  return { boundary, rest, restLength };
}

async function postedForm(call) {
  const bytes = await new Response(call.init.body).arrayBuffer();
  assert.equal(String(bytes.byteLength), String(call.init.headers["content-length"] ?? bytes.byteLength));
  return new Response(bytes, { headers: { "content-type": call.init.headers["content-type"] } }).formData();
}

const PNG = () => new File([new Uint8Array([137, 80, 78, 71])], "รูป.png", { type: "image/png" });
const EDIT_PAGE_4 = `<form><input type="hidden" name="id" value="mpp-abc">
<input name="prjct_name" value="เดิม"><input name="latitude" value="6.8">
<div class="preview-img" id="preview-img"><img src="/imgs/no-img.png"></div>
<input type="file" name="file_attch" accept="image/*" multiple></form>`;
const EDIT_PAGE_4_WITH_IMAGE = EDIT_PAGE_4.replace("/imgs/no-img.png", "/files/mission4/a.jpg?tm=1:2");
const DETAIL_NO_IMAGE = `<div id="preview-img"><img src="/imgs/no-img.png"></div>`;

test("createMission with files streams the planner's pic[] parts after the token and entries", async () => {
  const { mpp, calls } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(ADD_PAGE),
    jsonResponse({ status: "success" }),
    textResponse(LIST_PAGE),
    textResponse(EDIT_PAGE_4_WITH_IMAGE),
  ]);

  const result = await mpp.createMission({
    type: 4,
    entries: [["date_work", "05/11/2569"], ["prjct_name", "กิจกรรมทดสอบ"]],
    upload: await uploadOf([PNG()]),
  });

  assert.deepEqual(result, { status: "success", mppId: "mpp-abc", attachments: [`${BASE}/files/mission4/a.jpg`] });
  const addCall = calls[2];
  assert.equal(addCall.url, `${BASE}/api/mission/mission4_add`);
  assert.match(addCall.init.headers["content-type"], /^multipart\/form-data; boundary=/);
  const form = await postedForm(addCall);
  assert.deepEqual([...form.keys()], ["token", "date_work", "prjct_name", "pic[]"]);
  assert.equal(form.get("token"), "tok&123");
  assert.equal(form.get("prjct_name"), "กิจกรรมทดสอบ");
  const file = form.get("pic[]");
  assert.equal(file.name, "รูป.png");
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [137, 80, 78, 71]);
  assert.equal(calls[4].url, `${BASE}/mission/mission4_edit?id=mpp-abc`);
});

test("createMission with files keeps success when reading the files back fails", async () => {
  const { mpp } = client([
    jsonResponse({ status: "success" }, { cookies: ["MPP=sess123; Path=/; HttpOnly"] }),
    textResponse(ADD_PAGE),
    jsonResponse({ status: "success" }),
    textResponse(LIST_PAGE),
    textResponse(LOGIN_PAGE),
  ]);
  const result = await mpp.createMission({
    type: 4,
    entries: [["date_work", "05/11/2569"], ["prjct_name", "กิจกรรมทดสอบ"]],
    upload: await uploadOf([PNG()]),
  });
  assert.deepEqual(result, { status: "success", mppId: "mpp-abc" });
});

test("editMission with files refuses a mission whose edit page shows a file, before any post", async () => {
  const { mpp, calls } = signedIn(textResponse(EDIT_PAGE_4_WITH_IMAGE));
  await assert.rejects(
    async () => mpp.editMission({ type: 4, id: "mpp-abc", entries: [["prjct_name", "ใหม่"]], upload: await uploadOf([PNG()]) }),
    (error) => error instanceof MppInputError && error.code === "attachment_exists",
  );
  assert.equal(calls.length, 2);
});

test("editMission with files refuses a mission whose detail page shows a file", async () => {
  const { mpp, calls } = signedIn(textResponse(EDIT_PAGE_4), textResponse(DETAIL_WITH_IMAGE));
  await assert.rejects(
    async () => mpp.editMission({ type: 4, id: "mpp-abc", entries: [], upload: await uploadOf([PNG()]) }),
    { code: "attachment_exists", attachments: [`${BASE}/files/mission4/b.jpg`] },
  );
  assert.equal(calls.length, 3);
});

test("editMission with files on a mission without files posts id, entries, page fields and pic[]", async () => {
  const { mpp, calls } = signedIn(
    textResponse(EDIT_PAGE_4),
    textResponse(DETAIL_NO_IMAGE),
    jsonResponse({ status: "success" }),
    textResponse(EDIT_PAGE_4_WITH_IMAGE),
  );
  const result = await mpp.editMission({
    type: 4, id: "mpp-abc", entries: [["prjct_name", "ใหม่"]], upload: await uploadOf([PNG()]),
  });
  assert.deepEqual(result, { status: "success", attachments: [`${BASE}/files/mission4/a.jpg`] });
  assert.equal(calls[3].url, `${BASE}/api/mission/mission4_edit`);
  const form = await postedForm(calls[3]);
  assert.deepEqual([...form.keys()], ["id", "prjct_name", "latitude", "pic[]"]);
  assert.equal(form.get("prjct_name"), "ใหม่");
  assert.equal(form.get("latitude"), "6.8");
  assert.equal(form.get("pic[]").name, "รูป.png");
});

test("editMission without files never reads the detail page", async () => {
  const { mpp, calls } = signedIn(textResponse(EDIT_PAGE_4_WITH_IMAGE), jsonResponse({ status: "success" }));
  assert.deepEqual(await mpp.editMission({ type: 4, id: "mpp-abc", entries: [["prjct_name", "ใหม่"]] }), { status: "success" });
  assert.equal(calls.length, 3);
  assert.ok(calls[2].init.body instanceof FormData);
});

const fixture = (name) => readFileSync(new URL(`../fixtures/mpp/${name}`, import.meta.url), "utf8");

test("listMissions posts the empty filter with the CE year and page, and maps MPP's rows", async () => {
  const { mpp, calls } = signedIn(textResponse(fixture("mission6-list.html")));
  const result = await mpp.listMissions({ type: 6, yr: 2027, page: 2 });
  assert.deepEqual(result, {
    count: 1,
    rows: [{ id: "TEST-6xxxxxxxxxxxx==", title: "คลิปทดสอบ", dateText: "26 พ.ย. 2569" }],
  });
  assert.equal(calls[1].url, `${BASE}/api/mission/mission6_list`);
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[1].init.headers.cookie, "MPP=sess123");
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[1].init.body)), {
    yr_bg: "2027", topic: "", province_id: "", district_id: "", tambon_id: "", date_b: "", date_e: "", page: "2",
  });
});

test("MPP's empty list answers count 0 with no rows", async () => {
  const { mpp } = signedIn(textResponse(fixture("mission4-list-empty.html")));
  assert.deepEqual(await mpp.listMissions({ type: 4, yr: 2020, page: 1 }), { count: 0, rows: [] });
});

// An unreadable list must never read as "MPP has no missions": the import would mark tasks missing.
test("a list answer that is neither rows nor MPP's empty notice is a failure", async () => {
  const outage = signedIn(textResponse("<html><body>ระบบปิดปรับปรุง</body></html>"));
  await assert.rejects(() => outage.mpp.listMissions({ type: 4, yr: 2027, page: 1 }), /list failed/i);
  const login = signedIn(textResponse(LOGIN_PAGE));
  await assert.rejects(() => login.mpp.listMissions({ type: 4, yr: 2027, page: 1 }), /login page/i);
});

test("missionDetail returns the edit page's values, its title and the files it shows", async () => {
  const { mpp, calls } = signedIn(textResponse(fixture("mission2-edit.html")));
  const result = await mpp.missionDetail({ type: 2, id: "TEST-2=" });
  assert.equal(result.status, "success");
  assert.equal(result.title, "ทดสอบ topic");
  assert.equal(result.values.topic, "ทดสอบ topic");
  assert.equal(result.values.date_work, "10/11/2569");
  assert.equal(result.values.time_b, "08:30:00");
  assert.equal(Object.hasOwn(result.values, "id"), false);
  assert.deepEqual(result.attachments, [`${BASE}/files/mission2/TEST-1.jpg`, `${BASE}/files/mission2/TEST-2.jpg`]);
  assert.equal(calls[1].url, `${BASE}/mission/mission2_edit?id=TEST-2%3D`);
  assert.equal(calls.length, 2);
});

test("missionDetail reads the files from the detail page when the edit page shows none", async () => {
  const { mpp, calls } = signedIn(textResponse(fixture("mission4-edit.html")), textResponse(DETAIL_WITH_IMAGE));
  const result = await mpp.missionDetail({ type: 4, id: "TEST-4=" });
  assert.equal(result.title, "ทดสอบ prjct_name");
  assert.deepEqual(result.attachments, [`${BASE}/files/mission4/b.jpg`]);
  assert.equal(calls[2].url, `${BASE}/iframe/mission/mission4_dt?id=TEST-4%3D`);
});

test("missionDetail of an id MPP does not have is not_found", async () => {
  const { mpp, calls } = signedIn(textResponse(UNKNOWN_ID_PAGE));
  assert.deepEqual(await mpp.missionDetail({ type: 4, id: "gone" }), { status: "not_found" });
  assert.equal(calls.length, 2);
});

// ---- holidays ----

const holidayTable = (count, rows) =>
  `<div><label>จำนวน ${count} รายการ</label></div><table><thead><tr><th>ลำดับ</th><th>วันหยุด</th><th>รายละเอียด</th><th>Action</th></tr></thead>` +
  rows
    .map(
      ([date, id], index) =>
        `<tr><td>${index + 1}</td><td>${date}</td><td>วันหยุด</td><td><a class="btn-del" href-val="${id}">ลบ</a></td></tr>`
    )
    .join("") +
  "</table>";

test("listHolidays posts the CE year and every page, and maps MPP's rows", async () => {
  const { mpp, calls } = signedIn(
    textResponse(holidayTable(3, [["10/11/2569", "a="], ["11/11/2569", "b="]])),
    textResponse(holidayTable(3, [["12/11/2569", "c="]]))
  );
  const rows = await mpp.listHolidays({ yr: "2026" });
  assert.deepEqual(rows.map((row) => [row.id, row.holidayDate]), [
    ["a=", "10/11/2569"], ["b=", "11/11/2569"], ["c=", "12/11/2569"],
  ]);
  assert.equal(calls[1].url, `${BASE}/api/mission/holiday_list`);
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[1].init.headers.cookie, "MPP=sess123");
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[1].init.body)), { yr: "2026", holiday_dt: "", page: "1" });
  assert.equal(new URLSearchParams(calls[2].init.body).get("page"), "2");
});

test("listHolidays reads MPP's own capture, and fails when that page is all it gets of a longer list", async () => {
  const { mpp } = signedIn(textResponse(fixture("holiday-list-fragment.html")), textResponse(holidayTable(47, [])));
  await assert.rejects(() => mpp.listHolidays({ yr: "2026" }), /of 47/);
});

// MPP's empty holiday list was never captured; the empty mission list stands in, on the guess that
// both lists share one empty row. Live acceptance settles it.
test("a year without holidays is an empty list, not a failure", async () => {
  const { mpp } = signedIn(textResponse(fixture("mission4-list-empty.html")));
  assert.deepEqual(await mpp.listHolidays({ yr: "2027" }), []);
});

test("a holiday list that ends short of MPP's count, or is not a list, is a failure", async () => {
  const short = signedIn(textResponse(holidayTable(3, [["10/11/2569", "a="]])), textResponse(holidayTable(3, [])));
  await assert.rejects(() => short.mpp.listHolidays({ yr: "2026" }), /1 of 3/);
  const outage = signedIn(textResponse("<html><body>ระบบปิดปรับปรุง</body></html>"));
  await assert.rejects(() => outage.mpp.listHolidays({ yr: "2026" }), /not a holiday list/i);
  const login = signedIn(textResponse(LOGIN_PAGE));
  await assert.rejects(() => login.mpp.listHolidays({ yr: "2026" }), /login page/i);
});

test("addHoliday posts the Buddhist-era date and detail, then returns the id found in that year's list", async () => {
  const { mpp, calls } = signedIn(
    jsonResponse({ status: "success" }),
    textResponse(holidayTable(2, [["10/11/2569", "a="], ["11/11/2569", "b="]]))
  );
  assert.deepEqual(await mpp.addHoliday({ date: "2026-11-11", detail: "วันหยุด" }), { status: "success", id: "b=" });
  assert.equal(calls[1].url, `${BASE}/api/mission/holiday_add`);
  assert.equal(calls[1].init.method, "POST");
  assert.ok(calls[1].init.body instanceof FormData);
  assert.deepEqual([...calls[1].init.body.entries()], [["holiday_date", "11/11/2569"], ["holiday_dt", "วันหยุด"]]);
  assert.equal(calls[2].url, `${BASE}/api/mission/holiday_list`);
  assert.equal(new URLSearchParams(calls[2].init.body).get("yr"), "2026");
});

test("a holiday added on 1 January is looked up in the new year's list", async () => {
  const { mpp, calls } = signedIn(jsonResponse({ status: "success" }), textResponse(holidayTable(1, [["01/01/2570", "n="]])));
  assert.deepEqual(await mpp.addHoliday({ date: "2027-01-01", detail: "วันหยุด" }), { status: "success", id: "n=" });
  assert.equal(new URLSearchParams(calls[2].init.body).get("yr"), "2027");
});

// Two rows on one date (one added by hand in MPP) cannot say which id is ours.
test("addHoliday answers needs_check when the id is ambiguous or missing", async () => {
  const twice = signedIn(
    jsonResponse({ status: "success" }),
    textResponse(holidayTable(2, [["11/11/2569", "a="], ["11/11/2569", "b="]]))
  );
  assert.deepEqual(await twice.mpp.addHoliday({ date: "2026-11-11", detail: "วันหยุด" }), {
    status: "needs_check",
    message: "เพิ่มใน MPP แล้วแต่หา id ไม่ได้ (ambiguous)",
  });
  const none = signedIn(jsonResponse({ status: "success" }), textResponse(holidayTable(1, [["10/11/2569", "a="]])));
  assert.equal((await none.mpp.addHoliday({ date: "2026-11-11", detail: "วันหยุด" })).message, "เพิ่มใน MPP แล้วแต่หา id ไม่ได้ (none)");
});

test("addHoliday turns a duplicate into needs_check and passes other statuses through", async () => {
  for (const status of ["duplc", "dup_snd"]) {
    const { mpp, calls } = signedIn(jsonResponse({ status }));
    const result = await mpp.addHoliday({ date: "2026-11-11", detail: "วันหยุด" });
    assert.equal(result.status, "needs_check");
    assert.equal(calls.length, 2);
  }
  const expired = signedIn(jsonResponse({ status: "time_out" }));
  assert.deepEqual(await expired.mpp.addHoliday({ date: "2026-11-11", detail: "วันหยุด" }), { status: "time_out" });
});

test("addHoliday refuses a date it cannot write for MPP before any call", async () => {
  const { mpp, calls } = client([]);
  await assert.rejects(() => mpp.addHoliday({ date: "10/11/2569", detail: "วันหยุด" }), MppInputError);
  assert.equal(calls.length, 0);
});

test("deleteHoliday posts the id form-encoded", async () => {
  const { mpp, calls } = signedIn(jsonResponse({ status: "success" }));
  assert.deepEqual(await mpp.deleteHoliday({ id: "b=" }), { status: "success" });
  assert.equal(calls[1].url, `${BASE}/api/mission/holiday_del`);
  assert.equal(calls[1].init.headers["content-type"], "application/x-www-form-urlencoded");
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[1].init.body)), { id: "b=" });
});

// Self-development: its own add and edit pages under /devlp/, no token, files under MPP's own names.
const COURSE_ADD = fixture("devslf-add.html");
const COURSE_EDIT = fixture("devslf-edit.html");
const COURSE_EDIT_WITH_CERT = COURSE_EDIT.replace(
  "</form>",
  '<a href="/files/devslf_cert/DS-TEST.pdf">ใบรับรอง</a></form>',
);
const COURSE_LIST = fixture("devslf-list-fragment.html");
const COURSE_ENTRIES = [
  ["yr_bg", "2027"], ["dev_name", "อบรมทดสอบ"], ["time_b", "08:30"], ["time_e", "16:30"],
  ["agncy", "หน่วยงานทดสอบ"], ["dev_type_id", "DT-000001"], ["start_date", "24/11/2569"],
  ["end_date", "24/11/2569"], ["location", "สถานที่ทดสอบ"], ["benefit", "ประโยชน์ทดสอบ"],
  ["spvr_name", "นายทดสอบ"], ["spvr_pstn", "ตำแหน่งทดสอบ"],
];

// A course upload as the relay route hands it over: the file parts as the browser sent them.
async function courseUploadOf(files) {
  const form = new FormData();
  form.append("manifest", JSON.stringify(files.map(({ field, file }) => ({ field, name: file.name, type: file.type, size: file.size }))));
  for (const { field, file } of files) form.append(field, file);
  const encoded = new Response(form);
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  const request = new Request("https://relay.example.test/development", {
    method: "POST",
    body: bytes,
    headers: { "content-type": encoded.headers.get("content-type"), "content-length": String(bytes.byteLength) },
  });
  const { boundary, rest, restLength } = await readLeadingFields(request);
  return { boundary, rest, restLength, fields: files.map(({ field }) => field) };
}
const CERT = () => ({ field: "file_cert", file: new File([new Uint8Array([37, 80, 68, 70])], "ใบรับรอง.pdf", { type: "application/pdf" }) });
const PIC = () => ({ field: "file_pic", file: new File([new Uint8Array([137, 80, 78, 71])], "รูป.png", { type: "image/png" }) });

test("developmentForm of a new course reads the add page's options and nothing else", async () => {
  const { mpp, calls } = signedIn(textResponse(COURSE_ADD));
  const form = await mpp.developmentForm({});
  assert.equal(calls[1].url, `${BASE}/devlp/devslf_add`);
  assert.equal(form.status, "success");
  assert.deepEqual(form.fields.dev_type_id.map((option) => option.value),
    ["", "DT-000001", "DT-000002", "DT-000003", "DT-000004"]);
  assert.deepEqual(form.values, {});
  assert.deepEqual(form.attachments, []);
});

test("developmentForm of a saved course returns the edit page's values and the files it shows", async () => {
  const { mpp, calls } = signedIn(textResponse(COURSE_EDIT));
  const form = await mpp.developmentForm({ id: "TEST-DEV1=" });
  assert.equal(calls[1].url, `${BASE}/devlp/devslf_edit?id=TEST-DEV1%3D`);
  assert.equal(form.values.dev_name, "อบรมทดสอบ");
  assert.equal(form.values.dev_type_id, "DT-000001");
  assert.equal(form.values.time_b, "08:30:00");
  assert.deepEqual(form.attachments, [`${BASE}/files/devslf_pic/DS-TEST.jpg`]);
});

test("developmentForm of an id MPP does not have is not_found, and a page with no id and no notice fails", async () => {
  const unknown = signedIn(textResponse(fixture("devslf-edit-unknown-id.html")));
  assert.deepEqual(await unknown.mpp.developmentForm({ id: "zz" }), { status: "not_found" });
  const broken = signedIn(textResponse("<html><body>maintenance</body></html>"));
  await assert.rejects(() => broken.mpp.developmentForm({ id: "zz" }), /no mission id/);
});

test("createDevelopment posts the course without a token and returns the id found in the list", async () => {
  const { mpp, calls } = signedIn(textResponse(COURSE_ADD), jsonResponse({ status: "success" }), textResponse(COURSE_LIST));
  const result = await mpp.createDevelopment({ entries: COURSE_ENTRIES });
  assert.deepEqual(result, { status: "success", mppId: "TEST-DEV1=" });
  assert.equal(calls[1].url, `${BASE}/devlp/devslf_add`);
  assert.equal(calls[2].url, `${BASE}/api/devlp/devslf_add`);
  assert.equal(calls[2].init.method, "POST");
  assert.equal(calls[2].init.headers.cookie, "MPP=sess123");
  const form = calls[2].init.body;
  assert.ok(form instanceof FormData);
  assert.deepEqual([...form.keys()], COURSE_ENTRIES.map(([name]) => name));
  assert.equal(form.get("start_date"), "24/11/2569");
  assert.equal(calls[3].url, `${BASE}/api/devlp/devslf_list`);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[3].init.body)), {
    dev_type_id: "", dev_name: "อบรมทดสอบ", yr_bg: "2027", page: "1",
  });
});

test("createDevelopment streams file_cert and file_pic after the entries, never pic[]", async () => {
  const { mpp, calls } = signedIn(
    textResponse(COURSE_ADD), jsonResponse({ status: "success" }), textResponse(COURSE_LIST), textResponse(COURSE_EDIT),
  );
  const result = await mpp.createDevelopment({ entries: COURSE_ENTRIES, upload: await courseUploadOf([CERT(), PIC()]) });
  assert.deepEqual(result, {
    status: "success", mppId: "TEST-DEV1=", attachments: [`${BASE}/files/devslf_pic/DS-TEST.jpg`],
  });
  const form = await postedForm(calls[2]);
  assert.deepEqual([...form.keys()], [...COURSE_ENTRIES.map(([name]) => name), "file_cert", "file_pic"]);
  assert.equal(form.get("file_cert").name, "ใบรับรอง.pdf");
  assert.equal(form.get("file_pic").name, "รูป.png");
  assert.equal(calls[4].url, `${BASE}/devlp/devslf_edit?id=TEST-DEV1%3D`);
});

test("createDevelopment keeps success but no id when the list holds two courses with that title and date", async () => {
  const twice = COURSE_LIST.replace("TEST-DEV2=", "TEST-DEV1=").replace("หลักสูตรทดสอบสอง", "อบรมทดสอบ")
    .replace("18 ส.ค. 2569", "24 พ.ย. 2569");
  const { mpp } = signedIn(textResponse(COURSE_ADD), jsonResponse({ status: "success" }), textResponse(twice));
  assert.deepEqual(await mpp.createDevelopment({ entries: COURSE_ENTRIES }), { status: "success" });
});

test("createDevelopment keeps success when the list lookup fails, and passes MPP's other answers through", async () => {
  const failed = signedIn(textResponse(COURSE_ADD), jsonResponse({ status: "success" }), textResponse(LOGIN_PAGE));
  assert.deepEqual(await failed.mpp.createDevelopment({ entries: COURSE_ENTRIES }), { status: "success" });
  const expired = signedIn(textResponse(COURSE_ADD), jsonResponse({ status: "time_out" }));
  assert.deepEqual(await expired.mpp.createDevelopment({ entries: COURSE_ENTRIES }), { status: "time_out" });
  assert.equal(expired.calls.length, 3);
  const odd = signedIn(textResponse(COURSE_ADD), textResponse("<html>error</html>"));
  assert.equal((await odd.mpp.createDevelopment({ entries: COURSE_ENTRIES })).status, "needs_check");
});

test("editDevelopment posts id, the entries and every other page field with its current value", async () => {
  const { mpp, calls } = signedIn(textResponse(COURSE_EDIT), jsonResponse({ status: "success" }));
  const result = await mpp.editDevelopment({ id: "TEST-DEV1=", entries: [["benefit", "ใหม่"], ["end_date", "26/11/2569"]] });
  assert.deepEqual(result, { status: "success" });
  assert.equal(calls[2].url, `${BASE}/api/devlp/devslf_edit`);
  const form = calls[2].init.body;
  assert.deepEqual([...form.keys()], [
    "id", "benefit", "end_date", "yr_bg", "dev_name", "time_b", "time_e", "agncy", "dev_type_id",
    "start_date", "location", "spvr_name", "spvr_pstn",
  ]);
  assert.equal(form.get("id"), "TEST-DEV1=");
  assert.equal(form.get("benefit"), "ใหม่");
  assert.equal(form.get("start_date"), "24/11/2569");
  assert.equal(form.get("time_b"), "08:30:00");
});

test("editDevelopment refuses a field the edit page lacks, and answers not_found without posting", async () => {
  const lacking = signedIn(textResponse(COURSE_EDIT));
  await assert.rejects(
    () => lacking.mpp.editDevelopment({ id: "TEST-DEV1=", entries: [["topic", "x"]] }),
    (error) => error instanceof MppInputError && error.code === "field_not_allowed",
  );
  assert.equal(lacking.calls.length, 2);
  const gone = signedIn(textResponse(fixture("devslf-edit-unknown-id.html")));
  assert.deepEqual(await gone.mpp.editDevelopment({ id: "zz", entries: [] }), { status: "not_found" });
  assert.equal(gone.calls.length, 2);
});

test("editDevelopment with files refuses a course that already shows a file, before any post", async () => {
  const { mpp, calls } = signedIn(textResponse(COURSE_EDIT));
  await assert.rejects(
    async () => mpp.editDevelopment({ id: "TEST-DEV1=", entries: [], upload: await courseUploadOf([PIC()]) }),
    { code: "attachment_exists", attachments: [`${BASE}/files/devslf_pic/DS-TEST.jpg`] },
  );
  assert.equal(calls.length, 2);
  const withCert = signedIn(textResponse(COURSE_EDIT_WITH_CERT));
  await assert.rejects(
    async () => withCert.mpp.editDevelopment({ id: "TEST-DEV1=", entries: [], upload: await courseUploadOf([CERT()]) }),
    (error) => error.attachments.includes(`${BASE}/files/devslf_cert/DS-TEST.pdf`),
  );
});

test("editDevelopment adds a file of a kind the course lacks, and still refuses a kind it holds", async () => {
  const { mpp, calls } = signedIn(textResponse(COURSE_EDIT_WITH_CERT.replace("/files/devslf_pic/DS-TEST.jpg?tm=20:03", "/imgs/no-img.png")),
    jsonResponse({ status: "success" }), textResponse(COURSE_EDIT_WITH_CERT));
  const result = await mpp.editDevelopment({ id: "TEST-DEV1=", entries: [], upload: await courseUploadOf([PIC()]) });
  assert.equal(result.status, "success");
  assert.equal([...(await postedForm(calls[2])).keys()].at(-1), "file_pic");
  const both = signedIn(textResponse(COURSE_EDIT_WITH_CERT));
  await assert.rejects(
    async () => both.mpp.editDevelopment({ id: "TEST-DEV1=", entries: [], upload: await courseUploadOf([CERT(), PIC()]) }),
    { code: "attachment_exists" },
  );
});

test("editDevelopment with files on a course without files posts id, page fields and the parts", async () => {
  const bare = COURSE_EDIT.replace("/files/devslf_pic/DS-TEST.jpg?tm=20:03", "/imgs/no-img.png");
  const { mpp, calls } = signedIn(textResponse(bare), jsonResponse({ status: "success" }), textResponse(COURSE_EDIT));
  const result = await mpp.editDevelopment({ id: "TEST-DEV1=", entries: [], upload: await courseUploadOf([PIC()]) });
  assert.deepEqual(result, { status: "success", attachments: [`${BASE}/files/devslf_pic/DS-TEST.jpg`] });
  const form = await postedForm(calls[2]);
  assert.deepEqual([...form.keys()].slice(0, 2), ["id", "yr_bg"]);
  assert.equal([...form.keys()].at(-1), "file_pic");
});

test("deleteDevelopment checks the edit page, then posts the id form-encoded", async () => {
  const { mpp, calls } = signedIn(textResponse(COURSE_EDIT), jsonResponse({ status: "success" }));
  assert.deepEqual(await mpp.deleteDevelopment({ id: "TEST-DEV1=" }), { status: "success" });
  assert.equal(calls[1].url, `${BASE}/devlp/devslf_edit?id=TEST-DEV1%3D`);
  assert.equal(calls[2].url, `${BASE}/api/devlp/devslf_del`);
  assert.equal(calls[2].init.headers["content-type"], "application/x-www-form-urlencoded");
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[2].init.body)), { id: "TEST-DEV1=" });
});

test("deleteDevelopment of an id MPP no longer has is not_found with no delete post", async () => {
  const { mpp, calls } = signedIn(textResponse(fixture("devslf-edit-unknown-id.html")));
  assert.deepEqual(await mpp.deleteDevelopment({ id: "zz" }), { status: "not_found" });
  assert.equal(calls.length, 2);
});

test("listDevelopment posts the CE year and page, and maps MPP's rows", async () => {
  const { mpp, calls } = signedIn(textResponse(COURSE_LIST));
  assert.deepEqual(await mpp.listDevelopment({ yr: 2027, page: 1 }), {
    count: 2,
    rows: [
      { id: "TEST-DEV1=", title: "อบรมทดสอบ", dateText: "24 พ.ย. 2569", typeText: "อบรม" },
      { id: "TEST-DEV2=", title: "หลักสูตรทดสอบสอง", dateText: "18 ส.ค. 2569", typeText: "อบรม" },
    ],
  });
  assert.equal(calls[1].url, `${BASE}/api/devlp/devslf_list`);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[1].init.body)), {
    dev_type_id: "", dev_name: "", yr_bg: "2027", page: "1",
  });
});

test("an empty course list is count 0, and an answer that is not a list is a failure", async () => {
  const empty = signedIn(textResponse(fixture("mission4-list-empty.html")));
  assert.deepEqual(await empty.mpp.listDevelopment({ yr: 2027, page: 1 }), { count: 0, rows: [] });
  const broken = signedIn(textResponse("<html>maintenance</html>"));
  await assert.rejects(() => broken.mpp.listDevelopment({ yr: 2027, page: 1 }), /not a course list/);
  const login = signedIn(textResponse(LOGIN_PAGE));
  await assert.rejects(() => login.mpp.listDevelopment({ yr: 2027, page: 1 }), /login page/);
});
