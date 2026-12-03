// ABOUTME: Tests the shared MPP form schema and the mission assembly from planner data.
// ABOUTME: Pure domain tests for node --test; no DOM, no network.
import test from "node:test";
import assert from "node:assert/strict";
import {
  MPP_FIELD_SCHEMA,
  fiscalYear,
  formatMppDate,
  assembleMission,
  allowedFieldNames,
  autoFieldNames,
} from "../../js/domain/mpp-form.js";

// The schedule and place block every MPP add form opens with, and the sign-off block it ends with.
const SCHEDULE = ["yr_bg", "date_work", "time_b", "time_e",
  "province_id", "district_id", "tambon_id", "mcode"];
const SIGNOFF = ["spvr_name", "spvr_pstn"];

// Fields each cooperation type adds to mission 3, in the order its add form shows them.
const COOPERATION_FIELDS = [
  "obj_space", "trgt_space", "prtcpnt_space", "obj_cprtn", "prtnr_id", "trgt_cprtn", "prtcpnt_cprtn",
];

// Field names in the order MPP's own add form lays them out, checked against the
// captured /mission/mission<N>_add pages.
const SCHEMA_ORDER = {
  1: [...SCHEDULE, "topic", "type_cnflct_id", "cnflct_othr", "cnflct_decs", "cnflct_axs[]",
    "type_cnflct_lv_id", "type_cnflct_lv_decs", "type_manage_id", ...SIGNOFF],
  2: [...SCHEDULE, "num_prtcpnt", "topic", "cmm_gdln_id[]", "resolve_issue", "cmm_id[]",
    "type_org_id", "frwd_dt", "rslt_act", ...SIGNOFF],
  3: [...SCHEDULE, "topic", "type_vlntr_id", "type_cprtn_id", ...COOPERATION_FIELDS,
    "rslt_act", ...SIGNOFF],
  5: [...SCHEDULE, "type_vlntr_id", "type_org_id", "type_org_list_id", "act_name", "obj_prjct",
    "place", "rslt_act", ...SIGNOFF],
  6: [...SCHEDULE, "type_org_id", "type_org_list_id", "topic", "detail", ...SIGNOFF],
};

// Required fields per type, as the add form's validator config marks them.
const REQUIRED = {
  1: [...SCHEDULE, "topic", "type_cnflct_id", "cnflct_decs", "cnflct_axs[]",
    "type_cnflct_lv_id", "type_cnflct_lv_decs", "type_manage_id", ...SIGNOFF],
  2: [...SCHEDULE, "num_prtcpnt", "topic", "cmm_gdln_id[]", "rslt_act", ...SIGNOFF],
  3: [...SCHEDULE, "topic", "type_vlntr_id", "type_cprtn_id", "rslt_act", ...SIGNOFF],
  5: [...SCHEDULE, "type_vlntr_id", "type_org_id", "act_name", "obj_prjct", "place", "rslt_act",
    ...SIGNOFF],
  6: [...SCHEDULE, "type_org_id", "topic", "detail", ...SIGNOFF],
};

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

test("each type's schema follows MPP's add-form field order", () => {
  for (const [type, order] of Object.entries(SCHEMA_ORDER)) {
    assert.deepEqual(MPP_FIELD_SCHEMA[type].map((field) => field.name), order, `type ${type}`);
  }
});

test("every mission type requires the fields its add form marks required", () => {
  for (const [type, required] of Object.entries(REQUIRED)) {
    const { missing } = assembleMission({ type: Number(type) });
    assert.deepEqual(missing.map((field) => field.name), required, `type ${type}`);
  }
});

test("fields MPP only requires in some cases stay optional", () => {
  const conditional = [
    [1, "cnflct_othr"],
    [2, "cmm_id[]"],
    [2, "resolve_issue"],
    [2, "type_org_id"],
    [2, "frwd_dt"],
    ...COOPERATION_FIELDS.map((name) => [3, name]),
    [5, "type_org_list_id"],
    [6, "type_org_list_id"],
  ];
  for (const [type, name] of conditional) {
    assert.ok(allowedFieldNames(type).has(name), `type ${type} should allow ${name}`);
    const { missing } = assembleMission({ type });
    assert.ok(!missing.some((field) => field.name === name), `type ${type} should not require ${name}`);
  }
});

test("assembleMission emits one entry per checkbox value, in order", () => {
  const { entries, missing } = assembleMission({
    type: 1,
    task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "วิเคราะห์พื้นที่" },
    profile: {
      provinceId: "94", districtId: "9401", tambonId: "940101", mcode: "94010101",
      supervisorName: "ผู้รับรอง", supervisorPstn: "ตำแหน่ง",
    },
    values: {
      type_cnflct_id: "TF-000001",
      cnflct_decs: "ปัญหาที่พบ",
      "cnflct_axs[]": ["TX-000001", "TX-000003"],
      type_cnflct_lv_id: "TL-000001",
      type_cnflct_lv_decs: "ระดับที่พบ",
      type_manage_id: "TL-000002",
    },
  });
  assert.deepEqual(missing, []);
  assert.deepEqual(entries.filter(([name]) => name === "cnflct_axs[]"), [
    ["cnflct_axs[]", "TX-000001"],
    ["cnflct_axs[]", "TX-000003"],
  ]);
  assert.deepEqual(entries.map(([name]) => name), [
    ...SCHEDULE, "topic", "type_cnflct_id", "cnflct_decs", "cnflct_axs[]", "cnflct_axs[]",
    "type_cnflct_lv_id", "type_cnflct_lv_decs", "type_manage_id", ...SIGNOFF,
  ]);
});

test("a required checkbox group with no values is reported missing", () => {
  const { entries, missing } = assembleMission({ type: 1, values: { "cnflct_axs[]": [] } });
  assert.ok(missing.some((field) => field.name === "cnflct_axs[]"));
  assert.ok(!entries.some(([name]) => name === "cnflct_axs[]"));
});

test("type 2 sends every checked guideline and channel as its own entry", () => {
  const { entries } = assembleMission({
    type: 2,
    values: {
      num_prtcpnt: "12",
      topic: "ประเด็น",
      "cmm_gdln_id[]": ["CG-000001", "CG-000002"],
      resolve_issue: "แนวทางแก้ไข",
      "cmm_id[]": ["CM-000001", "CM-000002"],
      rslt_act: "ผล",
    },
  });
  assert.deepEqual(entries.filter(([name]) => name === "cmm_gdln_id[]"), [
    ["cmm_gdln_id[]", "CG-000001"],
    ["cmm_gdln_id[]", "CG-000002"],
  ]);
  assert.deepEqual(entries.filter(([name]) => name === "cmm_id[]"), [
    ["cmm_id[]", "CM-000001"],
    ["cmm_id[]", "CM-000002"],
  ]);
});

test("types 5 and 6 take the org and title from the profile and task", () => {
  const task = { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "ชื่อกิจกรรม" };
  const profile = {
    provinceId: "94", districtId: "9401", tambonId: "940101", mcode: "94010101",
    supervisorName: "ผู้รับรอง", supervisorPstn: "ตำแหน่ง", typeOrgId: "TO-000001",
    orgListId: "11",
  };
  const type5 = assembleMission({
    type: 5, task, profile,
    values: { type_vlntr_id: "TV-000001", obj_prjct: "วัตถุประสงค์", place: "สถานที่", rslt_act: "ผล" },
  });
  assert.deepEqual(type5.missing, []);
  assert.deepEqual(Object.fromEntries(type5.entries), {
    yr_bg: "2027", date_work: "05/11/2569", time_b: "08:30", time_e: "12:00",
    province_id: "94", district_id: "9401", tambon_id: "940101", mcode: "94010101",
    type_vlntr_id: "TV-000001", type_org_id: "TO-000001", type_org_list_id: "11",
    act_name: "ชื่อกิจกรรม", obj_prjct: "วัตถุประสงค์", place: "สถานที่", rslt_act: "ผล",
    spvr_name: "ผู้รับรอง", spvr_pstn: "ตำแหน่ง",
  });
  const type6 = assembleMission({ type: 6, task, profile, values: { detail: "รายละเอียด" } });
  assert.deepEqual(type6.missing, []);
  assert.equal(Object.fromEntries(type6.entries).topic, "ชื่อกิจกรรม");
  assert.equal(Object.fromEntries(type6.entries).detail, "รายละเอียด");
  assert.equal(Object.fromEntries(type6.entries).type_org_list_id, "11");
});

test("type 3 sends the cooperation details the chosen type needs", () => {
  const { entries, missing } = assembleMission({
    type: 3,
    values: {
      topic: "กิจกรรมประสาน",
      type_vlntr_id: "TV-000001",
      type_cprtn_id: "TC-000001",
      obj_space: "วัตถุประสงค์พื้นที่",
      trgt_space: "กลุ่มเป้าหมายพื้นที่",
      prtcpnt_space: "20",
      obj_cprtn: "วัตถุประสงค์ความร่วมมือ",
      prtnr_id: "PR-000001",
      trgt_cprtn: "กลุ่มเป้าหมายความร่วมมือ",
      prtcpnt_cprtn: "15",
      rslt_act: "ผล",
    },
  });
  assert.ok(!missing.some((field) => COOPERATION_FIELDS.includes(field.name)));
  assert.deepEqual(entries.filter(([name]) => COOPERATION_FIELDS.includes(name)), [
    ["obj_space", "วัตถุประสงค์พื้นที่"],
    ["trgt_space", "กลุ่มเป้าหมายพื้นที่"],
    ["prtcpnt_space", "20"],
    ["obj_cprtn", "วัตถุประสงค์ความร่วมมือ"],
    ["prtnr_id", "PR-000001"],
    ["trgt_cprtn", "กลุ่มเป้าหมายความร่วมมือ"],
    ["prtcpnt_cprtn", "15"],
  ]);
});

test("type 2 sends the forwarding detail and the org the profile supplies", () => {
  const { entries } = assembleMission({
    type: 2,
    profile: { typeOrgId: "TO-000002" },
    values: { frwd_dt: "ส่งต่อให้ อบต." },
  });
  const sent = Object.fromEntries(entries);
  assert.equal(sent.frwd_dt, "ส่งต่อให้ อบต.");
  assert.equal(sent.type_org_id, "TO-000002");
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
