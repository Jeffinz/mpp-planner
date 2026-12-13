// ABOUTME: Unit tests for the relay's MPP mission edit-page parser, on synthetic and captured pages.
// ABOUTME: The captured pages in tests/fixtures/mpp/ are real MPP markup with personal data replaced.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEditForm } from "../../cloudflare/mpp-relay/src/edit-page.js";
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

test("a duplicated value attribute reads as the first, as a browser does", () => {
  // mission6's edit page renders time_b as value="08:30" readonly value="08:30:00".
  const form = parseEditForm(fixture("mission6-edit.html"));
  assert.equal(form.values.time_b, "08:30");
  assert.equal(form.values.time_e, "16:30");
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

test("MPP's unknown-id page reads as not found", () => {
  assert.equal(parseEditForm(fixture("mission-edit-unknown-id.html")).id, null);
});
