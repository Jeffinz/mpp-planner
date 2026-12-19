// ABOUTME: Tests the shared MPP form schema and the mission assembly from the planner task.
// ABOUTME: Pure domain tests for node --test; no DOM, no network.
import test from "node:test";
import assert from "node:assert/strict";
import {
  MPP_FIELD_SCHEMA,
  fiscalYear,
  formatMppDate,
  assembleMission,
  assembleEdit,
  titleField,
  allowedFieldNames,
  autoFieldNames,
  isAllowedFieldName,
  DEVELOPMENT_FIELD_SCHEMA,
  DEVELOPMENT_AUTO_FIELDS,
  assembleDevelopment,
  assembleDevelopmentEdit,
  isAllowedDevelopmentField,
  fieldsOf,
  appliesTo,
} from "../../js/domain/mpp-form.js";
import { STAKEHOLDER_COLUMNS, stakeholderName, stakeholderValues } from "../../js/domain/stakeholders.js";

const STAKEHOLDER_ROW = {
  group_psn_id: "GP-000001", group_psn_lst_id: "PL-1", pwr_inflnc_id: "H",
  type_impct_id: "L", stkhldr_attd_id: "C", level_pblc_id: "P4",
};

// Fields the task itself supplies: its date, times and the fiscal year computed from the date.
const SCHEDULE = ["yr_bg", "date_work", "time_b", "time_e"];
// The place block every add form opens after the schedule, and the sign-off block it ends with.
const LOCATION = ["province_id", "district_id", "tambon_id", "mcode"];
const SIGNOFF = ["spvr_name", "spvr_pstn"];
const SHARED = [...LOCATION, ...SIGNOFF];

// Fields each cooperation type adds to mission 3, in the order its add form shows them.
const COOPERATION_FIELDS = [
  "obj_space", "trgt_space", "prtcpnt_space", "obj_cprtn", "prtnr_id", "prtnr_othr", "pulic_sector",
  "civil_society", "trgt_cprtn", "prtcpnt_cprtn",
];

// Field names in the order MPP's own add form lays them out, checked against the
// captured /mission/mission<N>_add pages.
const SCHEMA_ORDER = {
  1: [...SCHEDULE, ...LOCATION, "topic", "type_cnflct_id", "cnflct_othr", "cnflct_decs", "cnflct_axs[]",
    "type_cnflct_lv_id", "type_cnflct_lv_decs", "type_manage_id", "stkhldr", ...SIGNOFF],
  2: [...SCHEDULE, ...LOCATION, "num_prtcpnt", "topic", "cmm_gdln_id[]", "resolve_issue", "cmm_id[]",
    "type_org_id", "type_org_list_id", "othr_org", "frwd_dt", "rslt_act", "media_link", ...SIGNOFF],
  3: [...SCHEDULE, ...LOCATION, "topic", "type_cprtn_id", ...COOPERATION_FIELDS,
    "rslt_act", "feedback", ...SIGNOFF],
  4: [...SCHEDULE, ...LOCATION, ...SIGNOFF, "type_org_id", "type_org_list_id", "othr_org", "prjct_name",
    "obj_prjct", "msn_vlntr", "rslt_act", "num_prtcpnt"],
  5: [...SCHEDULE, ...LOCATION, "type_vlntr_id", "type_org_id", "type_org_list_id", "othr_org", "act_name",
    "obj_prjct", "place", "rslt_act", ...SIGNOFF],
  6: [...SCHEDULE, ...LOCATION, "type_org_id", "type_org_list_id", "othr_org", "topic", "detail", ...SIGNOFF],
};

// Required fields per type, as the add form's validator config marks them.
const REQUIRED = {
  1: [...SCHEDULE, ...LOCATION, "topic", "type_cnflct_id", "cnflct_decs", "cnflct_axs[]",
    "type_cnflct_lv_id", "type_cnflct_lv_decs", "type_manage_id", "stkhldr[0][group_psn_id]", ...SIGNOFF],
  2: [...SCHEDULE, ...LOCATION, "num_prtcpnt", "topic", "cmm_gdln_id[]", "rslt_act", ...SIGNOFF],
  3: [...SCHEDULE, ...LOCATION, "topic", "type_cprtn_id", "rslt_act", ...SIGNOFF],
  4: [...SCHEDULE, ...LOCATION, ...SIGNOFF, "type_org_id", "prjct_name", "obj_prjct", "msn_vlntr",
    "rslt_act", "num_prtcpnt"],
  5: [...SCHEDULE, ...LOCATION, "type_vlntr_id", "type_org_id", "act_name", "obj_prjct", "place",
    "rslt_act", ...SIGNOFF],
  6: [...SCHEDULE, ...LOCATION, "type_org_id", "topic", "detail", ...SIGNOFF],
};

const PLACE_VALUES = {
  province_id: "94", district_id: "9401", tambon_id: "940101", mcode: "94010101",
};
const SIGNOFF_VALUES = { spvr_name: "ผู้รับรอง", spvr_pstn: "ตำแหน่ง" };
const AGENCY_VALUES = { type_org_id: "TO-000001", type_org_list_id: "1" };
const SHARED_VALUES = { ...PLACE_VALUES, ...SIGNOFF_VALUES };

test("fiscalYear follows October to September", () => {
  assert.equal(fiscalYear("2026-11-05"), 2027);
  assert.equal(fiscalYear("2026-09-30"), 2026);
  assert.equal(fiscalYear("2026-10-01"), 2027);
});

test("formatMppDate writes Buddhist-era day/month/year", () => {
  assert.equal(formatMppDate("2026-11-05"), "05/11/2569");
});

test("assembleMission fills the task schedule and every other field from values", () => {
  const { entries, missing } = assembleMission({
    type: 4,
    task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "กิจกรรมทดสอบ" },
    values: {
      ...SHARED_VALUES, ...AGENCY_VALUES,
      obj_prjct: "วัตถุประสงค์", msn_vlntr: "ภารกิจ", rslt_act: "ผล", num_prtcpnt: "10",
    },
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

test("assembleMission reads the shared fields from values, with no profile argument", () => {
  const { entries } = assembleMission({
    type: 3,
    values: { ...SHARED_VALUES, topic: "กิจกรรม", type_cprtn_id: "TC-1", rslt_act: "ผล" },
  });
  const sent = Object.fromEntries(entries);
  assert.equal(sent.province_id, "94");
  assert.equal(sent.spvr_name, "ผู้รับรอง");
  assert.equal(sent.spvr_pstn, "ตำแหน่ง");
});

test("assembleMission reports missing required fields by label", () => {
  const { missing } = assembleMission({
    type: 4,
    task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "x" },
    values: {},
  });
  assert.ok(missing.some((f) => f.name === "province_id"));
  assert.ok(missing.some((f) => f.name === "spvr_name"));
  assert.ok(missing.some((f) => f.name === "rslt_act"));
});

test("allowedFieldNames matches the schema", () => {
  assert.ok(allowedFieldNames(4).has("msn_vlntr"));
  assert.ok(!allowedFieldNames(4).has("cnflct_decs"));
});

test("every type allows the shared place and sign-off fields", () => {
  for (const type of [1, 2, 3, 4, 5, 6]) {
    for (const name of SHARED) {
      assert.ok(allowedFieldNames(type).has(name), `type ${type} should allow ${name}`);
    }
  }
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

test("place and agency selects say where their options come from", () => {
  const byName = Object.fromEntries(MPP_FIELD_SCHEMA[4].map((field) => [field.name, field]));
  assert.equal(byName.province_id.options, "form");
  assert.equal(byName.type_org_id.options, "form");
  assert.deepEqual(
    [byName.district_id.options, byName.district_id.referenceKind, byName.district_id.parent],
    ["reference", "district", "province_id"],
  );
  assert.deepEqual(
    [byName.tambon_id.referenceKind, byName.tambon_id.parent],
    ["tambon", "district_id"],
  );
  assert.deepEqual(
    [byName.mcode.referenceKind, byName.mcode.parent],
    ["moo", "tambon_id"],
  );
  assert.deepEqual(
    [byName.type_org_list_id.referenceKind, byName.type_org_list_id.parent],
    ["orgs", "type_org_id"],
  );
});

test("type 3 picks its partner from MPP's own list, not free text", () => {
  const partner = MPP_FIELD_SCHEMA[3].find((field) => field.name === "prtnr_id");
  assert.deepEqual([partner.kind, partner.options], ["select", "form"]);
});

// MPP asks for one partner block by the partner picked: PN-000001 the public sector,
// PN-000002 civil society, PN-000004 the typed "other"; PN-000003 asks for nothing more.
const TYPE3_BASE = {
  ...SHARED_VALUES, type_cprtn_id: "TC-000002", obj_cprtn: "o", trgt_cprtn: "t", prtcpnt_cprtn: "5", rslt_act: "ผล",
};
const PARTNER_BLOCKS = [
  ["PN-000001", "pulic_sector"], ["PN-000002", "civil_society"], ["PN-000004", "prtnr_othr"],
];

test("a partner block is required, and sent, only for the partner that asks for it", () => {
  for (const [partner, block] of PARTNER_BLOCKS) {
    const empty = assembleMission({ type: 3, task: TASK, values: { ...TYPE3_BASE, prtnr_id: partner } });
    assert.ok(empty.missing.some((field) => field.name === block), `${partner} requires ${block}`);
    const filled = assembleMission({ type: 3, task: TASK, values: { ...TYPE3_BASE, prtnr_id: partner, [block]: "x" } });
    assert.ok(!filled.missing.some((field) => field.name === block));
    assert.ok(filled.entries.some(([name]) => name === block));
  }
});

test("a partner block left over from another partner is neither required nor sent", () => {
  const others = PARTNER_BLOCKS.filter(([partner]) => partner !== "PN-000001").map(([, block]) => block);
  const values = { ...TYPE3_BASE, prtnr_id: "PN-000001", pulic_sector: "รัฐ", prtnr_othr: "เก่า", civil_society: "เก่า" };
  const { entries, missing } = assembleMission({ type: 3, task: TASK, values });
  assert.deepEqual(missing.map((field) => field.name).filter((name) => others.includes(name)), []);
  assert.deepEqual(entries.filter(([name]) => others.includes(name)), []);
  const local = assembleMission({ type: 3, task: TASK, values: { ...TYPE3_BASE, prtnr_id: "PN-000003" } });
  assert.deepEqual(local.missing, []);
});

// MPP asks for one block by the cooperation type picked: TC-000001 (a shared space) its
// space fields, TC-000002 (cooperation) its objective, partner and target fields.
const SPACE_ONLY = ["obj_space", "trgt_space", "prtcpnt_space"];
const COOPERATION_ONLY = ["obj_cprtn", "prtnr_id", "trgt_cprtn", "prtcpnt_cprtn"];
const names = (list) => list.map((item) => (Array.isArray(item) ? item[0] : item.name));

test("each cooperation type requires, and sends, only its own fields", () => {
  const base = { ...SHARED_VALUES, rslt_act: "ผล" };
  const run = (values) => assembleMission({ type: 3, task: TASK, values: { ...base, ...values } });
  const stale = { obj_cprtn: "เก่า", trgt_cprtn: "เก่า", prtcpnt_cprtn: "9", prtnr_id: "PN-000003",
    obj_space: "เก่า", trgt_space: "เก่า", prtcpnt_space: "9" };

  const space = run({ ...stale, type_cprtn_id: "TC-000001" });
  assert.deepEqual(space.missing, []);
  assert.deepEqual(names(space.entries).filter((n) => COOPERATION_ONLY.includes(n)), []);
  assert.deepEqual(names(space.entries).filter((n) => SPACE_ONLY.includes(n)), SPACE_ONLY);

  const cooperation = run({ ...stale, type_cprtn_id: "TC-000002" });
  assert.deepEqual(cooperation.missing, []);
  assert.deepEqual(names(cooperation.entries).filter((n) => SPACE_ONLY.includes(n)), []);
  assert.deepEqual(names(cooperation.entries).filter((n) => COOPERATION_ONLY.includes(n)), COOPERATION_ONLY);

  assert.deepEqual(names(run({ type_cprtn_id: "TC-000001" }).missing), SPACE_ONLY);
  assert.deepEqual(names(run({ type_cprtn_id: "TC-000002" }).missing), COOPERATION_ONLY);
  assert.deepEqual(names(run({}).missing).filter((n) => [...SPACE_ONLY, ...COOPERATION_ONLY].includes(n)), []);
});

test("an edit requires the partner block only for the partner that asks for it", () => {
  const edit = (values) => assembleEdit({ type: 3, task: TASK, values: { ...TYPE3_BASE, ...values } });
  assert.ok(edit({ prtnr_id: "PN-000002" }).missing.some((field) => field.name === "civil_society"));
  assert.ok(!edit({ prtnr_id: "PN-000003" }).missing.some((field) => field.name === "civil_society"));
});

test("appliesTo tells whether a conditional field is in play", () => {
  const block = MPP_FIELD_SCHEMA[3].find((field) => field.name === "pulic_sector");
  assert.equal(appliesTo(block, { prtnr_id: "PN-000001" }), true);
  assert.equal(appliesTo(block, { prtnr_id: "PN-000002" }), false);
  assert.equal(appliesTo(block, {}), false);
  assert.equal(appliesTo(MPP_FIELD_SCHEMA[3][0], {}), true);
});

test("fields MPP only requires in some cases stay optional", () => {
  const conditional = [
    [1, "cnflct_othr"],
    [2, "cmm_id[]"],
    [2, "resolve_issue"],
    [2, "type_org_id"],
    [2, "frwd_dt"],
    [2, "media_link"],
    [3, "feedback"],
    ...COOPERATION_FIELDS.map((name) => [3, name]),
    [4, "type_org_list_id"],
    [5, "type_org_list_id"],
    [6, "type_org_list_id"],
    [2, "othr_org"],
    [4, "othr_org"],
    [5, "othr_org"],
    [6, "othr_org"],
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
    values: {
      ...SHARED_VALUES,
      type_cnflct_id: "TF-000001",
      cnflct_decs: "ปัญหาที่พบ",
      "cnflct_axs[]": ["TX-000001", "TX-000003"],
      type_cnflct_lv_id: "TL-000001",
      type_cnflct_lv_decs: "ระดับที่พบ",
      type_manage_id: "TL-000002",
      ...stakeholderValues([STAKEHOLDER_ROW]),
    },
  });
  assert.deepEqual(missing, []);
  assert.deepEqual(entries.filter(([name]) => name === "cnflct_axs[]"), [
    ["cnflct_axs[]", "TX-000001"],
    ["cnflct_axs[]", "TX-000003"],
  ]);
  assert.deepEqual(entries.map(([name]) => name), [
    ...SCHEDULE, ...LOCATION, "topic", "type_cnflct_id", "cnflct_decs", "cnflct_axs[]",
    "cnflct_axs[]", "type_cnflct_lv_id", "type_cnflct_lv_decs", "type_manage_id",
    ...STAKEHOLDER_COLUMNS.filter((column) => column !== "group_psn_othr").map((column) => stakeholderName(0, column)),
    ...SIGNOFF,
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

test("types 5 and 6 take the org and title from values and the task", () => {
  const task = { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "ชื่อกิจกรรม" };
  const type5 = assembleMission({
    type: 5, task,
    values: {
      ...SHARED_VALUES, ...AGENCY_VALUES,
      type_vlntr_id: "TV-000001", obj_prjct: "วัตถุประสงค์", place: "สถานที่", rslt_act: "ผล",
    },
  });
  assert.deepEqual(type5.missing, []);
  assert.deepEqual(Object.fromEntries(type5.entries), {
    yr_bg: "2027", date_work: "05/11/2569", time_b: "08:30", time_e: "12:00",
    province_id: "94", district_id: "9401", tambon_id: "940101", mcode: "94010101",
    type_vlntr_id: "TV-000001", type_org_id: "TO-000001", type_org_list_id: "1",
    act_name: "ชื่อกิจกรรม", obj_prjct: "วัตถุประสงค์", place: "สถานที่", rslt_act: "ผล",
    spvr_name: "ผู้รับรอง", spvr_pstn: "ตำแหน่ง",
  });
  const type6 = assembleMission({
    type: 6, task, values: { ...SHARED_VALUES, ...AGENCY_VALUES, detail: "รายละเอียด" },
  });
  assert.deepEqual(type6.missing, []);
  assert.equal(Object.fromEntries(type6.entries).topic, "ชื่อกิจกรรม");
  assert.equal(Object.fromEntries(type6.entries).detail, "รายละเอียด");
  assert.equal(Object.fromEntries(type6.entries).type_org_list_id, "1");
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
  ]);
});

test("type 2 sends the forwarding detail and the org chosen for the task", () => {
  const { entries } = assembleMission({
    type: 2,
    values: { type_org_id: "TO-000002", frwd_dt: "ส่งต่อให้ อบต." },
  });
  const sent = Object.fromEntries(entries);
  assert.equal(sent.frwd_dt, "ส่งต่อให้ อบต.");
  assert.equal(sent.type_org_id, "TO-000002");
});

test("the types with an agency block also take the outside agency's name", () => {
  // MPP shows this field for TO-000002 and its validator marks it required there, but the
  // schema cannot say "required only when the type is TO-000002", so it ships optional.
  for (const type of [2, 4, 5, 6]) {
    const field = MPP_FIELD_SCHEMA[type].find((item) => item.name === "othr_org");
    assert.deepEqual(
      [field?.label, field?.kind, field?.required],
      ["หน่วยงานในพื้นที่", "text", false],
      `type ${type}`,
    );
  }
  for (const type of [1, 3]) {
    assert.ok(!allowedFieldNames(type).has("othr_org"), `type ${type} has no outside agency field`);
  }
});

test("type 2 carries the agency pair and sends both from values", () => {
  assert.ok(allowedFieldNames(2).has("type_org_id"));
  assert.ok(allowedFieldNames(2).has("type_org_list_id"));
  const list = MPP_FIELD_SCHEMA[2].find((field) => field.name === "type_org_list_id");
  assert.deepEqual(
    [list.kind, list.required, list.options, list.referenceKind, list.parent],
    ["select", false, "reference", "orgs", "type_org_id"],
  );

  const { entries } = assembleMission({
    type: 2,
    task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "ประเด็น" },
    values: {
      ...SHARED_VALUES,
      num_prtcpnt: "5",
      "cmm_gdln_id[]": ["CG-000001"],
      rslt_act: "ผล",
      type_org_id: "TO-000001",
      type_org_list_id: "TOL-000001",
    },
  });
  const sent = Object.fromEntries(entries);
  assert.equal(sent.type_org_id, "TO-000001");
  assert.equal(sent.type_org_list_id, "TOL-000001");
});

test("autoFieldNames holds only the task schedule fields and the title", () => {
  const titles = { 1: "topic", 2: "topic", 3: "topic", 4: "prjct_name", 5: "act_name", 6: "topic" };
  for (const type of [1, 2, 3, 4, 5, 6]) {
    assert.deepEqual(
      [...autoFieldNames(type)].sort(),
      ["date_work", "time_b", "time_e", "yr_bg", titles[type]].sort(),
      `type ${type}`,
    );
  }
  // The place, sign-off, agency and descriptive fields are all typed into the task modal.
  assert.ok(!autoFieldNames(4).has("province_id"));
  assert.ok(!autoFieldNames(4).has("spvr_name"));
  assert.ok(!autoFieldNames(4).has("obj_prjct"));
});

const TASK = { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "ประเด็นใหม่" };
const TYPE2_REQUIRED = {
  ...SHARED_VALUES, num_prtcpnt: "10", "cmm_gdln_id[]": ["CG-1"], rslt_act: "ผล",
};

test("titleField names each type's title field", () => {
  assert.equal(titleField(4), "prjct_name");
  assert.equal(titleField(5), "act_name");
  assert.equal(titleField(1), "topic");
  assert.equal(titleField(9), undefined);
});

test("assembleEdit lets the task own title, date, times and fiscal year", () => {
  const { entries } = assembleEdit({ type: 4,
    task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "ชื่อใหม่" },
    values: { prjct_name: "ชื่อเก่า", yr_bg: "2020", obj_prjct: "ว", latitude: "6.8", frwd_dt: "" } });
  const map = Object.fromEntries(entries);
  assert.equal(map.prjct_name, "ชื่อใหม่");
  assert.equal(map.yr_bg, "2027");
  assert.equal(map.date_work, "05/11/2569");
  assert.equal(map.time_b, "08:30");
  assert.equal(map.latitude, "6.8"); // edit-page-only field kept
  assert.equal(entries.filter(([name]) => name === "prjct_name").length, 1);
  assert.equal(entries.filter(([name]) => name === "yr_bg").length, 1);
});

test("assembleEdit sends an emptied optional schema field as an empty string", () => {
  const { entries } = assembleEdit({ type: 2, task: TASK, values: { ...TYPE2_REQUIRED, frwd_dt: "" } });
  assert.deepEqual(entries.find(([n]) => n === "frwd_dt"), ["frwd_dt", ""]);
});

test("assembleEdit omits a schema field absent from values, so the relay keeps MPP's value", () => {
  const { entries } = assembleEdit({ type: 2, task: TASK, values: TYPE2_REQUIRED });
  assert.equal(entries.some(([n]) => n === "resolve_issue"), false);
  assert.equal(entries.some(([n]) => n === "type_org_list_id"), false);
});

test("assembleEdit sends each checked value and nothing for an empty group", () => {
  const { entries } = assembleEdit({ type: 2, task: TASK,
    values: { ...TYPE2_REQUIRED, "cmm_gdln_id[]": ["CG-1", "CG-2"], "cmm_id[]": [] } });
  assert.deepEqual(entries.filter(([n]) => n === "cmm_gdln_id[]"), [["cmm_gdln_id[]", "CG-1"], ["cmm_gdln_id[]", "CG-2"]]);
  assert.equal(entries.some(([n]) => n === "cmm_id[]"), false);
});

test("assembleEdit puts task fields, then schema fields, then edit-page-only fields", () => {
  const { entries } = assembleEdit({ type: 2, task: TASK,
    values: { msn1_id: "https://x", ...TYPE2_REQUIRED, "stkhldr[0][group_psn_id]": "GP-1" } });
  const names = entries.map(([name]) => name);
  assert.deepEqual(names.slice(0, 5), ["yr_bg", "date_work", "time_b", "time_e", "topic"]);
  assert.deepEqual(names.slice(-2), ["msn1_id", "stkhldr[0][group_psn_id]"]);
});

test("assembleEdit reports missing required fields like assembleMission", () => {
  const { missing } = assembleEdit({ type: 2, task: TASK, values: {} });
  assert.ok(missing.some((field) => field.name === "rslt_act"));
  assert.ok(!missing.some((field) => field.name === "topic"));
});

test("a type 1 mission sends each stakeholder cell under MPP's name and reports missing cells", () => {
  const rows = [STAKEHOLDER_ROW, { ...STAKEHOLDER_ROW, group_psn_lst_id: "OTHR", group_psn_othr: "ครู", level_pblc_id: "P1" }];
  const { entries, missing } = assembleMission({ type: 1, values: stakeholderValues(rows) });
  assert.ok(entries.some(([name, value]) => name === "stkhldr[0][stkhldr_attd_id]" && value === "C"));
  assert.ok(entries.some(([name, value]) => name === "stkhldr[1][group_psn_othr]" && value === "ครู"));
  assert.ok(!entries.some(([name]) => name === "stkhldr[0][group_psn_othr]"));
  assert.ok(!missing.some((field) => field.name.startsWith("stkhldr")));

  const incomplete = assembleMission({ type: 1, values: stakeholderValues([{ ...STAKEHOLDER_ROW, level_pblc_id: "" }]) });
  const gap = incomplete.missing.find((field) => field.name === "stkhldr[0][level_pblc_id]");
  assert.match(gap.label, /แถวที่ 1/);
  assert.match(gap.label, /ระดับการมีส่วนร่วม/);
});

test("a type 1 mission needs no person for a group whose person list holds no one", () => {
  const values = stakeholderValues([{ ...STAKEHOLDER_ROW, group_psn_lst_id: "" }]);
  const { entries, missing } = assembleMission({ type: 1, values, emptyGroups: new Set(["GP-000001"]) });
  assert.ok(!missing.some((field) => field.name.startsWith("stkhldr")));
  assert.ok(!entries.some(([name]) => name === "stkhldr[0][group_psn_lst_id]"));
});

test("a save that keeps MPP's table neither requires nor sends an untouched table", () => {
  const { entries, missing } = assembleMission({ type: 1, values: {}, keepMppTable: true });
  assert.ok(!missing.some((field) => field.name.startsWith("stkhldr")));
  assert.ok(!entries.some(([name]) => name.startsWith("stkhldr")));
});

test("rows typed over MPP's table must still be complete", () => {
  const values = stakeholderValues([{ group_psn_id: "GP-000001" }]);
  const { missing } = assembleMission({ type: 1, values, keepMppTable: true });
  assert.ok(missing.some((field) => field.name === "stkhldr[0][level_pblc_id]"));
});

test("assembleEdit sends the stakeholder rows once, with no stale row", () => {
  const { entries } = assembleEdit({
    type: 1,
    task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "x" },
    values: stakeholderValues([STAKEHOLDER_ROW]),
  });
  assert.equal(entries.filter(([name]) => name === "stkhldr[0][group_psn_id]").length, 1);
  assert.ok(!entries.some(([name]) => name === "stkhldr"));
});

test("isAllowedFieldName lets only type 1 submit stakeholder cells", () => {
  assert.ok(isAllowedFieldName(1, "stkhldr[0][level_pblc_id]"));
  assert.ok(isAllowedFieldName(1, "topic"));
  assert.ok(!isAllowedFieldName(4, "stkhldr[0][level_pblc_id]"));
  assert.ok(!isAllowedFieldName(1, "stkhldr[0][evil]"));
  assert.ok(!isAllowedFieldName(1, "stkhldr"));
  assert.ok(isAllowedFieldName(1, "stkhldr[100][level_pblc_id]"));
});

// Self-development: its own add form (captured /devlp/devslf_add), not mission type 7.
const DEVELOPMENT_ORDER = [
  "yr_bg", "dev_name", "time_b", "time_e", "agncy", "dev_type_id", "start_date", "end_date",
  "location", "benefit", "spvr_name", "spvr_pstn",
];
const COURSE_VALUES = {
  agncy: "สำนักงานทดสอบ", dev_type_id: "DT-000001", location: "ห้องทดสอบ", benefit: "ได้ความรู้",
  spvr_name: "นายทดสอบ", spvr_pstn: "หัวหน้า",
};

test("the development schema follows the add form with its own labels", () => {
  assert.deepEqual(DEVELOPMENT_FIELD_SCHEMA.map((field) => field.name), DEVELOPMENT_ORDER);
  const byName = Object.fromEntries(DEVELOPMENT_FIELD_SCHEMA.map((field) => [field.name, field]));
  assert.equal(byName.dev_name.label, "ชื่อหลักสูตร/กิจกรรม");
  assert.equal(byName.agncy.label, "หน่วยงานที่จัด");
  assert.deepEqual(byName.dev_type_id, {
    name: "dev_type_id", label: "ประเภทการพัฒนา", kind: "select", required: true, options: "form",
  });
  assert.equal(byName.benefit.kind, "textarea");
  // MPP's validator requires every field, the supervisor's position included.
  assert.ok(DEVELOPMENT_FIELD_SCHEMA.every((field) => field.required));
});

test("the planner fills the development schedule, title and dates from the task", () => {
  assert.deepEqual([...DEVELOPMENT_AUTO_FIELDS].sort(),
    ["dev_name", "end_date", "start_date", "time_b", "time_e", "yr_bg"]);
});

test("assembleDevelopment sends a one-day course with the same start and end date", () => {
  const task = { date: "2026-11-10", timeStart: "08:30", timeEnd: "16:30", project: "อบรมทดสอบ" };
  const { entries, missing } = assembleDevelopment({ task, values: COURSE_VALUES });
  assert.deepEqual(missing, []);
  assert.deepEqual(entries.map(([name]) => name), DEVELOPMENT_ORDER);
  const sent = Object.fromEntries(entries);
  assert.equal(sent.start_date, "10/11/2569");
  assert.equal(sent.end_date, "10/11/2569");
  assert.equal(sent.yr_bg, "2027");
  assert.equal(sent.dev_name, "อบรมทดสอบ");
  assert.equal(sent.time_b, "08:30");
  assert.equal(sent.time_e, "16:30");
});

test("assembleDevelopment ends a course on the task's end date", () => {
  const task = { date: "2026-11-10", endDate: "2026-11-12", timeStart: "08:30", timeEnd: "16:30", project: "อบรมทดสอบ" };
  const sent = Object.fromEntries(assembleDevelopment({ task, values: COURSE_VALUES }).entries);
  assert.equal(sent.start_date, "10/11/2569");
  assert.equal(sent.end_date, "12/11/2569");
});

test("assembleDevelopment lists every empty field by its label", () => {
  const task = { date: "2026-11-10", timeStart: "08:30", timeEnd: "16:30", project: "อบรมทดสอบ" };
  const { missing } = assembleDevelopment({ task, values: { dev_type_id: "DT-000002" } });
  assert.deepEqual(missing.map((field) => field.name), ["agncy", "location", "benefit", "spvr_name", "spvr_pstn"]);
  assert.equal(missing[0].label, "หน่วยงานที่จัด");
});

test("assembleDevelopment reports a title the task lacks", () => {
  const { missing } = assembleDevelopment({ task: { date: "2026-11-10" }, values: COURSE_VALUES });
  assert.deepEqual(missing.map((field) => field.name), ["dev_name", "time_b", "time_e"]);
});

test("assembleDevelopmentEdit sends the task's fields, a cleared field as empty, and keeps unknown keys", () => {
  const task = { date: "2026-11-10", endDate: "2026-11-12", timeStart: "08:30", timeEnd: "16:30", project: "อบรมทดสอบ" };
  const { entries, missing } = assembleDevelopmentEdit({
    task,
    values: { benefit: "", agncy: "สำนักงานทดสอบ", id: "abc" },
  });
  assert.deepEqual(entries.map(([name]) => name), [
    "yr_bg", "dev_name", "time_b", "time_e", "start_date", "end_date", "agncy", "benefit", "id",
  ]);
  assert.deepEqual(entries.find(([name]) => name === "benefit"), ["benefit", ""]);
  assert.deepEqual(missing.map((field) => field.name),
    ["dev_type_id", "location", "benefit", "spvr_name", "spvr_pstn"]);
});

test("isAllowedDevelopmentField accepts schema names only", () => {
  assert.equal(isAllowedDevelopmentField("agncy"), true);
  assert.equal(isAllowedDevelopmentField("topic"), false);
  assert.equal(isAllowedDevelopmentField("id"), false);
  assert.equal(isAllowedDevelopmentField("pic[]"), false);
});

test("the course kind answers the shared schema lookups the task form uses", () => {
  assert.equal(fieldsOf("development"), DEVELOPMENT_FIELD_SCHEMA);
  assert.deepEqual(autoFieldNames("development"), DEVELOPMENT_AUTO_FIELDS);
  assert.ok(allowedFieldNames("development").has("agncy"));
  assert.ok(!allowedFieldNames("development").has("obj_prjct"));
  assert.equal(isAllowedFieldName("development", "benefit"), true);
  assert.equal(isAllowedFieldName("development", "obj_prjct"), false);
});
