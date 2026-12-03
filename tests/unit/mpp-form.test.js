// ABOUTME: Tests the shared MPP form schema and the mission assembly from planner data.
// ABOUTME: Pure domain tests for node --test; no DOM, no network.
import test from "node:test";
import assert from "node:assert/strict";
import {
  fiscalYear,
  formatMppDate,
  assembleMission,
  allowedFieldNames,
  autoFieldNames,
} from "../../js/domain/mpp-form.js";

test("fiscalYear follows October to September", () => {
  assert.equal(fiscalYear("2026-11-05"), 2027);
  assert.equal(fiscalYear("2026-09-30"), 2026);
  assert.equal(fiscalYear("2026-10-01"), 2027);
});

test("formatMppDate writes Buddhist-era day/month/year", () => {
  assert.equal(formatMppDate("2026-11-05"), "05/11/2569");
});

test("assembleMission fills task, profile and per-type values", () => {
  const { entries, missing } = assembleMission({
    type: 4,
    task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "กิจกรรมทดสอบ" },
    profile: { provinceId: "94", districtId: "9401", tambonId: "940101", mcode: "94010101",
      supervisorName: "ผู้รับรอง", supervisorPstn: "ตำแหน่ง", typeOrgId: "TO-000001", orgListId: "1" },
    values: { obj_prjct: "วัตถุประสงค์", msn_vlntr: "ภารกิจ", rslt_act: "ผล", num_prtcpnt: "10" },
  });
  assert.deepEqual(missing, []);
  assert.deepEqual(Object.fromEntries(entries), {
    yr_bg: "2027", date_work: "05/11/2569", time_b: "08:30", time_e: "12:00",
    province_id: "94", district_id: "9401", tambon_id: "940101", mcode: "94010101",
    spvr_name: "ผู้รับรอง", spvr_pstn: "ตำแหน่ง", type_org_id: "TO-000001",
    type_org_list_id: "1", prjct_name: "กิจกรรมทดสอบ",
    obj_prjct: "วัตถุประสงค์", msn_vlntr: "ภารกิจ", rslt_act: "ผล", num_prtcpnt: "10",
  });
});

test("assembleMission reports missing required fields by label", () => {
  const { missing } = assembleMission({ type: 4, task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "x" }, profile: {}, values: {} });
  assert.ok(missing.some((f) => f.name === "spvr_name"));
  assert.ok(missing.some((f) => f.name === "rslt_act"));
});

test("allowedFieldNames matches the schema", () => {
  assert.ok(allowedFieldNames(4).has("msn_vlntr"));
  assert.ok(!allowedFieldNames(4).has("cnflct_decs"));
});

test("autoFieldNames holds the title, schedule and profile fields for every type", () => {
  const shared = [
    "yr_bg", "date_work", "time_b", "time_e",
    "province_id", "district_id", "tambon_id", "mcode",
    "spvr_name", "spvr_pstn", "type_org_id", "type_org_list_id",
  ];
  const titles = { 1: "topic", 2: "topic", 3: "topic", 4: "prjct_name", 5: "act_name", 6: "topic" };
  for (const type of [1, 2, 3, 4, 5, 6]) {
    const auto = autoFieldNames(type);
    for (const name of [...shared, titles[type]]) {
      assert.ok(auto.has(name), `type ${type} should auto-fill ${name}`);
    }
  }
  // Descriptive fields stay in the modal; they are not filled from the task or profile.
  assert.ok(!autoFieldNames(4).has("obj_prjct"));
  assert.ok(!autoFieldNames(4).has("num_prtcpnt"));
});
