// ABOUTME: Unit tests for the relay's MPP mission edit-page parser, on synthetic and captured pages.
// ABOUTME: The captured pages in tests/fixtures/mpp/ are real MPP markup with personal data replaced.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseAttachmentUrls, parseEditForm } from "../../cloudflare/mpp-relay/src/edit-page.js";
import { MPP_FIELD_SCHEMA } from "../../js/domain/mpp-form.js";

function fixture(name) {
  return readFileSync(new URL(`../fixtures/mpp/${name}`, import.meta.url), "utf8");
}

const EDIT = `<form><input type="hidden" name="id" value="TEST-1=">
<input type="text" name="topic" value="หัวข้อ &amp; ทดสอบ"><input type="file" name="file_attch">
<select name="type_cnflct_id"><option value="">--</option><option value="TF-000002" selected>x</option></select>
<label><input type="checkbox" name="cnflct_axs[]" value="TX-1" checked></label>
<label><input type="checkbox" name="cnflct_axs[]" value="TX-2"></label>
<textarea name="cnflct_decs">บรรยาย
สองบรรทัด</textarea><input type="hidden" name="latitude" value="6.8"></form>`;

test("parseEditForm reads id, values and the allowlist", () => {
  const form = parseEditForm(EDIT);
  assert.equal(form.id, "TEST-1=");
  assert.deepEqual(form.values, {
    topic: "หัวข้อ & ทดสอบ", type_cnflct_id: "TF-000002", "cnflct_axs[]": ["TX-1"],
    cnflct_decs: "บรรยาย\nสองบรรทัด", latitude: "6.8",
  });
  assert.deepEqual([...form.fieldNames].sort(), ["cnflct_axs[]", "cnflct_decs", "latitude", "topic", "type_cnflct_id"]);
});

test("a page without an id value reads as not found", () => {
  assert.equal(parseEditForm(`<form><input name="id" value=""></form>`).id, null);
  assert.equal(parseEditForm("<html>login</html>").id, null);
});

test("an unchecked checkbox group is an empty array, still allowed", () => {
  const form = parseEditForm(`<input type="checkbox" name="cmm_id[]" value="C1">`);
  assert.deepEqual(form.values["cmm_id[]"], []);
  assert.ok(form.fieldNames.has("cmm_id[]"));
});

test("a textarea body read from a CRLF checkout keeps LF newlines", () => {
  const form = parseEditForm(`<form><input name="id" value="x"><textarea name="t">a\r\nb</textarea></form>`);
  assert.equal(form.values.t, "a\nb");
});

test("controls outside the form are not part of the edit", () => {
  const form = parseEditForm(`<input name="q" value="search"><form><input name="id" value="x">
<input name="topic" value="t"></form>`);
  assert.deepEqual([...form.fieldNames], ["topic"]);
});

test("each captured edit page yields its id and its title field", () => {
  const titles = { 1: "topic", 2: "topic", 3: "topic", 4: "prjct_name", 5: "act_name", 6: "topic" };
  for (const [type, field] of Object.entries(titles)) {
    const form = parseEditForm(fixture(`mission${type}-edit.html`));
    assert.equal(form.id, `TEST-${type}=`, `mission${type}`);
    assert.equal(form.values[field], `ทดสอบ ${field}`, `mission${type}`);
    assert.ok(form.fieldNames.has(field), `mission${type}`);
    assert.ok(!form.fieldNames.has("file_attch") && !form.fieldNames.has("id"), `mission${type}`);
  }
});

test("the captured type 4 edit page offers exactly the type 4 schema fields", () => {
  const form = parseEditForm(fixture("mission4-edit.html"));
  assert.deepEqual([...form.fieldNames].sort(), MPP_FIELD_SCHEMA[4].map((field) => field.name).sort());
  assert.equal(form.values.time_b, "13:00:00");
  assert.equal(form.values.type_org_list_id, "TOL-000022");
  assert.equal(form.values.obj_prjct, "ทดสอบ obj_prjct\nบรรทัดสอง");
});

test("a duplicated value attribute reads as the last, which holds the saved data", () => {
  // mission6's edit page renders a hard-coded default before the saved time:
  // value="08:30" readonly value="13:00:00".
  const form = parseEditForm(
    '<form><input type="hidden" name="id" value="X=">' +
      '<input type="text" name="time_b" value="08:30" readonly value="13:00:00" />' +
      '<input type="text" name="time_e" value="16:30" readonly value="16:30:00" /></form>'
  );
  assert.equal(form.values.time_b, "13:00:00");
  assert.equal(form.values.time_e, "16:30:00");
});

test("checked checkboxes and radios on the captured type 1 page are read", () => {
  const form = parseEditForm(fixture("mission1-edit.html"));
  assert.equal(form.values["cnflct_axs[]"].length, 1);
  assert.match(form.values.type_cnflct_lv_id, /^TL-/);
  assert.match(form.values.type_manage_id, /^TL-/);
  assert.equal(form.values.latitude, "6.8");
});

test("stakeholder repeater controls carry the names MPP's repeater submits", () => {
  // MPP's jquery.repeater renames item controls to stkhldr[<index>][field] before the post.
  const form = parseEditForm(fixture("mission1-edit.html"));
  for (const field of ["group_psn_id", "group_psn_lst_id", "group_psn_othr", "pwr_inflnc_id",
    "type_impct_id", "stkhldr_attd_id", "level_pblc_id", "level_pblc_decs"]) {
    assert.ok(form.fieldNames.has(`stkhldr[0][${field}]`), field);
    assert.ok(!form.fieldNames.has(field), field);
  }
  assert.match(form.values["stkhldr[0][group_psn_id]"], /^GP-/);
  assert.match(form.values["stkhldr[0][stkhldr_attd_id]"], /^[CNR]$/);
});

test("repeater items are numbered from 0 in page order", () => {
  const page = `<form><input name="id" value="x"><div data-repeater-list="stkhldr">
<div data-repeater-item><select name="group_psn_id"><option value="GP-1" selected>a</option></select>
<input type="radio" name="pwr_inflnc_id" value="H" checked></div>
<div data-repeater-item><select name="group_psn_id"><option value="GP-2" selected>b</option></select>
<input type="radio" name="pwr_inflnc_id" value="L" checked></div>
</div><a data-repeater-create="">+</a><input name="spvr_name" value="s"></form>`;
  const form = parseEditForm(page);
  assert.deepEqual(form.values, {
    "stkhldr[0][group_psn_id]": "GP-1", "stkhldr[0][pwr_inflnc_id]": "H",
    "stkhldr[1][group_psn_id]": "GP-2", "stkhldr[1][pwr_inflnc_id]": "L",
    spvr_name: "s",
  });
});

test("a multiple select submits every selected option, whatever its name", () => {
  const form = parseEditForm(`<form><input name="id" value="x">
<select name="cmm_id[]" multiple><option value="C1" selected>a</option><option value="C2">b</option>
<option value="C3" selected>c</option></select>
<select name="tags" multiple><option value="T1" selected>a</option><option value="T2" selected>b</option></select>
<select name="none[]" multiple><option value="N1">a</option></select></form>`);
  assert.deepEqual(form.values["cmm_id[]"], ["C1", "C3"]);
  assert.deepEqual(form.values.tags, ["T1", "T2"]);
  assert.deepEqual(form.values["none[]"], []);
  assert.ok(form.fieldNames.has("none[]"));
});

test("a single select with no selected option submits its first enabled option", () => {
  const form = parseEditForm(`<form><input name="id" value="x">
<select name="a"><option value="A1">a</option><option value="A2">b</option></select>
<select name="b"><option value="B1" disabled>a</option><option value="B2">b</option></select>
<select name="c"><option value="">--</option><option value="C2">b</option></select></form>`);
  assert.equal(form.values.a, "A1");
  assert.equal(form.values.b, "B2");
  assert.equal(form.values.c, "");
});

test("a single select with several selected options submits the last", () => {
  const form = parseEditForm(`<form><input name="id" value="x"><select name="a">
<option value="A1" selected>a</option><option value="A2" selected>b</option></select></form>`);
  assert.equal(form.values.a, "A2");
});

test("an option without a value attribute submits its text", () => {
  const form = parseEditForm(`<form><input name="id" value="x"><select name="a">
<option>  ไม่มี   value  </option><option selected>เลือก &amp; ส่ง</select></form>`);
  assert.equal(form.values.a, "เลือก & ส่ง");
});

test("disabled controls and disabled options are not submitted", () => {
  const form = parseEditForm(`<form><input name="id" value="x">
<input name="locked" value="L" disabled><textarea name="note" disabled>n</textarea>
<select name="pick" disabled><option value="P" selected>p</option></select>
<input type="checkbox" name="box[]" value="B" checked disabled>
<select name="opt"><option value="O1" selected disabled>a</option><option value="O2">b</option></select>
<select name="many[]" multiple><option value="M1" selected disabled>a</option><option value="M2" selected>b</option></select>
<input name="kept" value="K"></form>`);
  // A selected disabled option stays the selection, so the browser posts nothing for opt.
  assert.deepEqual(form.values, { "many[]": ["M2"], kept: "K" });
  assert.deepEqual([...form.fieldNames].sort(), ["kept", "many[]", "opt"]);
});

test("MPP's unknown-id page reads as not found", () => {
  assert.equal(parseEditForm(fixture("mission-edit-unknown-id.html")).id, null);
});

const MPP_ROOT = "https://mpp.example.test";

test("parseAttachmentUrls dedupes the link and image MPP print for each file", () => {
  const html = `<a href="/files/mission4/a.jpg"><img src="/files/mission4/a.jpg"></a>`
    + `<a href="/files/mission4/b.jpg"><img src="/files/mission4/b.jpg"></a>`;
  assert.deepEqual(parseAttachmentUrls(html, "/files/mission4/", MPP_ROOT), [
    `${MPP_ROOT}/files/mission4/a.jpg`,
    `${MPP_ROOT}/files/mission4/b.jpg`,
  ]);
});

test("parseAttachmentUrls keeps only the mission's own folder on MPP's host", () => {
  const html = `<img src="/files/mission5/x.jpg"><img src="https://other.example/files/mission4/y.jpg">`
    + `<img src="/imgs/no-img.png"><img src="${MPP_ROOT}/files/mission4/z.jpg">`;
  assert.deepEqual(parseAttachmentUrls(html, "/files/mission4/", MPP_ROOT), [`${MPP_ROOT}/files/mission4/z.jpg`]);
});

test("parseAttachmentUrls drops MPP's cache-busting query so a file has one URL", () => {
  assert.deepEqual(
    parseAttachmentUrls(`<img src="/files/mission2/a.jpg?tm=48:13">`, "/files/mission2/", MPP_ROOT),
    [`${MPP_ROOT}/files/mission2/a.jpg`],
  );
});

test("captured detail pages yield their files once each", () => {
  assert.deepEqual(parseAttachmentUrls(fixture("mission2-detail.html"), "/files/mission2/", MPP_ROOT), [
    `${MPP_ROOT}/files/mission2/TEST-1.jpg`,
    `${MPP_ROOT}/files/mission2/TEST-2.jpg`,
  ]);
  assert.deepEqual(parseAttachmentUrls(fixture("mission4-detail-no-image.html"), "/files/mission4/", MPP_ROOT), []);
});

test("a PDF behind MPP's pdf viewer link is read from its file parameter, the export link is not", () => {
  assert.deepEqual(parseAttachmentUrls(fixture("mission1-detail.html"), "/files/mission1/", MPP_ROOT), [
    `${MPP_ROOT}/files/mission1/TEST-1.pdf`,
  ]);
  assert.deepEqual(parseAttachmentUrls(fixture("mission1-edit.html"), "/files/mission1/", MPP_ROOT), [
    `${MPP_ROOT}/files/mission1/TEST-1.pdf`,
  ]);
});

test("captured edit pages show their images, and the no-image placeholder is not a file", () => {
  assert.equal(parseAttachmentUrls(fixture("mission2-edit.html"), "/files/mission2/", MPP_ROOT).length, 2);
  assert.equal(parseAttachmentUrls(fixture("mission5-edit.html"), "/files/mission5/", MPP_ROOT).length, 1);
  assert.deepEqual(parseAttachmentUrls(fixture("mission4-edit.html"), "/files/mission4/", MPP_ROOT), []);
});
