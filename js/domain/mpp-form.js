// ABOUTME: Shared MPP form schema and the mission assembly from the planner task and typed values.
// ABOUTME: Pure domain code for the browser app and the Worker; no DOM, no network.

import { formatThaiInput } from "./calendar.js";
import {
  STAKEHOLDER_COLUMNS,
  STAKEHOLDER_COLUMN_LABELS,
  isStakeholderName,
  stakeholderMissing,
  stakeholderName,
  stakeholderRows,
} from "./stakeholders.js";

// Every add form opens with one schedule block, filled from the task's date and times.
// The task modal never asks for these; the labels are the ones type 4 declares.
const SCHEDULE_FIELDS = [
  { name: "yr_bg", label: "ปีงบประมาณ", kind: "number", required: true },
  { name: "date_work", label: "วันที่ปฏิบัติงาน", kind: "text", required: true },
  { name: "time_b", label: "เวลาเริ่ม", kind: "text", required: true },
  { name: "time_e", label: "เวลาสิ้นสุด", kind: "text", required: true },
];

// The place block every add form lays out after the schedule. It is entered in every task:
// the province list comes from the add form's own fields, and each later select is a
// reference lookup keyed by the value of the one before it (`parent`).
// MPP marks these selects `select-srch`, so the planner shows each as a dropdown whose own
// box accepts typing to filter the list.
const LOCATION_FIELDS = [
  { name: "province_id", label: "จังหวัด", kind: "select", required: true, options: "form", searchable: true },
  { name: "district_id", label: "อำเภอ", kind: "select", required: true,
    options: "reference", referenceKind: "district", parent: "province_id", searchable: true },
  { name: "tambon_id", label: "ตำบล", kind: "select", required: true,
    options: "reference", referenceKind: "tambon", parent: "district_id", searchable: true },
  { name: "mcode", label: "หมู่บ้าน", kind: "select", required: true,
    options: "reference", referenceKind: "moo", parent: "tambon_id", searchable: true },
];

// The sign-off block is typed in every task; it sits last on most forms, before the
// project fields on type 4.
const SIGNOFF_FIELDS = [
  { name: "spvr_name", label: "ชื่อผู้รับรอง", kind: "text", required: true },
  { name: "spvr_pstn", label: "ตำแหน่งผู้รับรอง", kind: "text", required: true },
];

// MPP shows this field when the agency type is TO-000002 (the outside agency) and its
// validator marks it required there. The schema cannot say "required only then", so it
// stays optional, like the agency list next to it.
const OUTSIDE_AGENCY_FIELD =
  { name: "othr_org", label: "หน่วยงานในพื้นที่", kind: "text", required: false };

// A field with `when: { field, value }` is shown, required and sent only while the named
// field holds that value, as MPP's own form does.

// A select descriptor says where its options come from: `options: "form"` reads the add
// form's own field list (GET /form/:type); `options: "reference"` reads
// GET /reference/:kind with `parent`'s current value as `id`.

// Field names for each mission type's form, as MPP's add page expects them.
// Field order follows each add form, except type 4, whose sign-off block comes before its
// project fields. Labels are the form's own Thai text.
export const MPP_FIELD_SCHEMA = {
  1: [
    ...SCHEDULE_FIELDS,
    ...LOCATION_FIELDS,
    { name: "topic", label: "หัวข้อการวิเคราะห์", kind: "text", required: true },
    { name: "type_cnflct_id", label: "ประเภทความขัดแย้ง", kind: "select", required: true, options: "form" },
    { name: "cnflct_othr", label: "ระบุความขัดแย้งอื่น ๆ", kind: "text", required: false },
    { name: "cnflct_decs", label: "บรรยายลักษณะของปัญหาที่พบ/สังเกตเห็น", kind: "textarea", required: true },
    { name: "cnflct_axs[]", label: "ระนาบความขัดแย้ง/คู่สัมพันธ์", kind: "checkboxes", required: true, options: "form" },
    { name: "type_cnflct_lv_id", label: "ระดับความรุนแรงและความขัดแย้ง", kind: "select", required: true, options: "form" },
    { name: "type_cnflct_lv_decs", label: "บรรยายลักษณะของปัญหาที่พบ/สังเกตเห็น", kind: "textarea", required: true },
    { name: "type_manage_id", label: "ศักยภาพและทางเลือกในการจัดการของบัณฑิตอาสาฯ", kind: "select", required: true, options: "form" },
    // One field for the whole table: its cells travel as stkhldr[<row>][<column>] (see stakeholders.js).
    { name: "stkhldr", label: "การวิเคราะห์ผู้มีส่วนได้ส่วนเสีย", kind: "stakeholders", required: true },
    ...SIGNOFF_FIELDS,
  ],
  2: [
    ...SCHEDULE_FIELDS,
    ...LOCATION_FIELDS,
    { name: "num_prtcpnt", label: "จำนวนผู้เข้าร่วมกิจกรรม", kind: "number", required: true },
    { name: "topic", label: "ประเด็นสื่อสาร", kind: "text", required: true },
    { name: "cmm_gdln_id[]", label: "แนวทางการสื่อสาร", kind: "checkboxes", required: true, options: "form" },
    { name: "resolve_issue", label: "ระบุการสื่อสารเพื่อแก้ไข", kind: "textarea", required: false },
    { name: "cmm_id[]", label: "ช่องทางการสื่อสาร", kind: "checkboxes", required: false, options: "form" },
    // MPP requires the agency list once the agency type is set (TO-000001 or TO-000002);
    // the schema cannot say "conditional", so both stay optional.
    { name: "type_org_id", label: "ประเภทหน่วยงาน", kind: "select", required: false, options: "form" },
    { name: "type_org_list_id", label: "หน่วยงาน", kind: "select", required: false,
      options: "reference", referenceKind: "orgs", parent: "type_org_id", searchable: true },
    OUTSIDE_AGENCY_FIELD,
    { name: "frwd_dt", label: "รายละเอียดการส่งต่อ", kind: "text", required: false },
    { name: "rslt_act", label: "ผลการดำเนินงานของกิจกรรม", kind: "textarea", required: true },
    { name: "media_link", label: "ลิงค์สื่อที่จัดทำ", kind: "text", required: false },
    ...SIGNOFF_FIELDS,
  ],
  3: [
    ...SCHEDULE_FIELDS,
    ...LOCATION_FIELDS,
    { name: "topic", label: "หัวข้อ/กิจกรรมประสานความมือ", kind: "text", required: true },
    { name: "type_cprtn_id", label: "ประสานความร่วมมือ", kind: "select", required: true, options: "form" },
    // MPP shows one block by the cooperation type picked: TC-000001 the shared space,
    // TC-000002 cooperation with a partner. Each field is required there.
    { name: "obj_space", label: "วัตถุประสงค์", kind: "textarea", required: true,
      when: { field: "type_cprtn_id", value: "TC-000001" } },
    { name: "trgt_space", label: "กลุ่มเป้าหมาย", kind: "textarea", required: true,
      when: { field: "type_cprtn_id", value: "TC-000001" } },
    { name: "prtcpnt_space", label: "จำนวนผู้เข้าร่วม", kind: "number", required: true,
      when: { field: "type_cprtn_id", value: "TC-000001" } },
    { name: "obj_cprtn", label: "วัตถุประสงค์", kind: "textarea", required: true,
      when: { field: "type_cprtn_id", value: "TC-000002" } },
    { name: "prtnr_id", label: "ภาคีเครือข่าย", kind: "select", required: true, options: "form",
      when: { field: "type_cprtn_id", value: "TC-000002" } },
    // MPP shows one of these by the partner picked: PN-000004 asks `prtnr_othr`, PN-000001
    // `pulic_sector` (MPP's spelling), PN-000002 `civil_society`; each is required there.
    { name: "prtnr_othr", label: "อื่น (ระบุ)", kind: "text", required: true,
      when: { field: "prtnr_id", value: "PN-000004" } },
    { name: "pulic_sector", label: "ภาครัฐ", kind: "text", required: true,
      when: { field: "prtnr_id", value: "PN-000001" } },
    { name: "civil_society", label: "ภาคประชาคม", kind: "text", required: true,
      when: { field: "prtnr_id", value: "PN-000002" } },
    { name: "trgt_cprtn", label: "กลุ่มเป้าหมาย", kind: "textarea", required: true,
      when: { field: "type_cprtn_id", value: "TC-000002" } },
    { name: "prtcpnt_cprtn", label: "จำนวนผู้เข้าร่วม", kind: "number", required: true,
      when: { field: "type_cprtn_id", value: "TC-000002" } },
    { name: "rslt_act", label: "ผลการดำเนินงานของกิจกรรม", kind: "textarea", required: true },
    { name: "feedback", label: "ปัญหาข้อเสนอแนะ", kind: "textarea", required: false },
    ...SIGNOFF_FIELDS,
  ],
  4: [
    ...SCHEDULE_FIELDS,
    ...LOCATION_FIELDS,
    ...SIGNOFF_FIELDS,
    { name: "type_org_id", label: "หน่วยงาน", kind: "select", required: true, options: "form" },
    { name: "type_org_list_id", label: "รายการหน่วยงาน", kind: "select", required: false,
      options: "reference", referenceKind: "orgs", parent: "type_org_id", searchable: true },
    OUTSIDE_AGENCY_FIELD,
    { name: "prjct_name", label: "ชื่อโครงการ", kind: "text", required: true },
    { name: "obj_prjct", label: "วัตถุประสงค์", kind: "textarea", required: true },
    { name: "msn_vlntr", label: "ภารกิจอาสา", kind: "textarea", required: true },
    { name: "rslt_act", label: "ผลการดำเนินงาน", kind: "textarea", required: true },
    { name: "num_prtcpnt", label: "จำนวนผู้เข้าร่วม", kind: "number", required: true },
  ],
  5: [
    ...SCHEDULE_FIELDS,
    ...LOCATION_FIELDS,
    { name: "type_vlntr_id", label: "ประเภทจิตอาสา", kind: "select", required: true, options: "form" },
    { name: "type_org_id", label: "ประเภทหน่วยงาน", kind: "select", required: true, options: "form" },
    { name: "type_org_list_id", label: "หน่วยงาน", kind: "select", required: false,
      options: "reference", referenceKind: "orgs", parent: "type_org_id", searchable: true },
    OUTSIDE_AGENCY_FIELD,
    { name: "act_name", label: "ชื่อกิจกรรม", kind: "text", required: true },
    { name: "obj_prjct", label: "วัตถุประสงค์กิจกรรม", kind: "textarea", required: true },
    { name: "place", label: "สถานที่", kind: "text", required: true },
    { name: "rslt_act", label: "ผลการดำเนินงานของกิจกรรม", kind: "textarea", required: true },
    ...SIGNOFF_FIELDS,
  ],
  6: [
    ...SCHEDULE_FIELDS,
    ...LOCATION_FIELDS,
    { name: "type_org_id", label: "ประเภทหน่วยงาน", kind: "select", required: true, options: "form" },
    { name: "type_org_list_id", label: "หน่วยงาน", kind: "select", required: false,
      options: "reference", referenceKind: "orgs", parent: "type_org_id", searchable: true },
    OUTSIDE_AGENCY_FIELD,
    { name: "topic", label: "ชื่อคลิป", kind: "text", required: true },
    { name: "detail", label: "รายละเอียดโดยสังเขป", kind: "textarea", required: true },
    ...SIGNOFF_FIELDS,
  ],
};

// The task's free-text title lands in a different field per mission type.
const TITLE_FIELD = {
  1: "topic",
  2: "topic",
  3: "topic",
  4: "prjct_name",
  5: "act_name",
  6: "topic",
};

function text(value) {
  return value == null ? "" : String(value).trim();
}

/** Says whether a field is in play: it has no `when`, or its controlling field holds that value. */
export function appliesTo(field, values) {
  return !field.when || text(values[field.when.field]) === field.when.value;
}

/**
 * Returns the CE year of the Thai fiscal year (October to September) holding an ISO date.
 * MPP's `yr_bg` is that year: a date in Oct–Dec belongs to the next fiscal year.
 * @returns {number|null} the CE fiscal year, or null when the date is unreadable.
 */
export function fiscalYear(iso) {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(text(iso));
  if (!match) return null;
  return Number(match[2]) >= 10 ? Number(match[1]) + 1 : Number(match[1]);
}

/** Formats an ISO date as MPP's Buddhist-era "dd/mm/yyyy", or "" for an unreadable date. */
export function formatMppDate(iso) {
  const value = text(iso);
  if (!/^(\d{4})-(\d{2})-(\d{2})$/.test(value)) return "";
  return formatThaiInput(value);
}

/** The form schema of a mission type (1-6) or of the self-development course (`"development"`). */
export function fieldsOf(type) {
  if (type === "development") return DEVELOPMENT_FIELD_SCHEMA;
  return Object.hasOwn(MPP_FIELD_SCHEMA, type) ? MPP_FIELD_SCHEMA[type] : [];
}

function fieldValue(name, { type, task, values }) {
  if (name === "yr_bg") {
    const year = fiscalYear(task.date);
    return year == null ? "" : String(year);
  }
  if (name === "date_work") return formatMppDate(task.date);
  if (name === "time_b") return text(task.timeStart);
  if (name === "time_e") return text(task.timeEnd);
  if (name === TITLE_FIELD[type]) return text(task.project);
  // A checkbox group arrives as an array; scalars are trimmed strings.
  return values[name] ?? "";
}

// One mission entry per non-empty value, so a checkbox group submits each checked value.
function submittedValues(raw) {
  if (!Array.isArray(raw)) {
    const value = text(raw);
    return value === "" ? [] : [value];
  }
  return raw.map(text).filter((value) => value !== "");
}

// The table's entries in MPP's column order, and its required cells reported by their real
// names so the form can point at the cell. An empty "other" text is not sent. `emptyGroups`
// is as in stakeholderMissing.
function stakeholderEntries(field, values, emptyGroups) {
  const rows = stakeholderRows(values);
  const entries = [];
  rows.forEach((row, index) => {
    for (const column of STAKEHOLDER_COLUMNS) {
      if (text(row[column]) !== "") entries.push([stakeholderName(index, column), text(row[column])]);
    }
  });
  const missing = stakeholderMissing(rows, { emptyGroups }).map(({ row, column }) => ({
    name: stakeholderName(row, column),
    label: `${field.label} แถวที่ ${row + 1}: ${STAKEHOLDER_COLUMN_LABELS[column]}`,
  }));
  return { entries, missing };
}

/**
 * Assembles one mission's form entries from the planner task and the values typed into it.
 * Entries follow schema order and skip empty values; `missing` lists required fields left empty.
 * `emptyGroups` holds the stakeholder groups whose loaded person list holds no one.
 * `keepMppTable` marks a save that leaves MPP's stakeholder table alone unless rows are typed,
 * so a table with no cell is not required.
 */
export function assembleMission({ type, task = {}, values = {}, emptyGroups = new Set(), keepMppTable = false }) {
  const entries = [];
  const missing = [];
  for (const field of fieldsOf(type)) {
    if (field.kind === "stakeholders") {
      if (keepMppTable && stakeholderRows(values).length === 0) continue;
      const table = stakeholderEntries(field, values, emptyGroups);
      entries.push(...table.entries);
      missing.push(...table.missing);
      continue;
    }
    if (!appliesTo(field, values)) continue;
    const submitted = submittedValues(fieldValue(field.name, { type, task, values }));
    if (submitted.length === 0) {
      if (field.required) missing.push({ name: field.name, label: field.label });
      continue;
    }
    for (const value of submitted) entries.push([field.name, value]);
  }
  return { entries, missing };
}

/** The field that carries the task's title for this mission type, or undefined. */
export function titleField(type) {
  return Object.hasOwn(TITLE_FIELD, type) ? TITLE_FIELD[type] : undefined;
}

/**
 * Assembles the entries of an edit to an existing mission.
 * The task owns the schedule and title; every other schema field is sent only when values
 * holds it, a cleared one as "" so MPP clears it. A schema field absent from values is left
 * out, so the relay posts the edit page's current value. Keys of values outside the schema
 * (fields only MPP's edit page has) follow in their own order. `missing` is as in assembleMission.
 */
export function assembleEdit({ type, task = {}, values = {} }) {
  return buildEdit({
    fields: fieldsOf(type),
    auto: autoFieldNames(type),
    valueOf: (name) => fieldValue(name, { type, task, values }),
    values,
  });
}

// The edit rule both missions and courses follow: `auto` fields come from `valueOf`, the rest
// from `values` as described at assembleEdit.
function buildEdit({ fields, auto, valueOf, values }) {
  const entries = [];
  const missing = [];
  const add = (name, raw, isGroup) => {
    if (isGroup || Array.isArray(raw)) {
      for (const value of [raw ?? []].flat()) entries.push([name, text(value)]);
    } else {
      entries.push([name, text(raw)]);
    }
  };

  for (const field of fields.filter((candidate) => auto.has(candidate.name))) {
    const submitted = submittedValues(valueOf(field.name));
    if (submitted.length === 0 && field.required) missing.push({ name: field.name, label: field.label });
    for (const value of submitted) entries.push([field.name, value]);
  }
  for (const field of fields.filter((candidate) => !auto.has(candidate.name))) {
    if (field.kind === "stakeholders") {
      const table = stakeholderEntries(field, values);
      entries.push(...table.entries);
      missing.push(...table.missing);
      continue;
    }
    const raw = values[field.name];
    if (field.required && appliesTo(field, values) && submittedValues(raw ?? "").length === 0) {
      missing.push({ name: field.name, label: field.label });
    }
    if (Object.hasOwn(values, field.name)) add(field.name, raw, field.name.endsWith("[]"));
  }
  const schemaNames = new Set(fields.map((field) => field.name));
  const hasTable = fields.some((field) => field.kind === "stakeholders");
  for (const [name, raw] of Object.entries(values)) {
    if (hasTable && isStakeholderName(name)) continue;
    if (!schemaNames.has(name)) add(name, raw, name.endsWith("[]"));
  }
  return { entries, missing };
}

/** Field names a mission of this type may submit, for the relay's whitelist. */
export function allowedFieldNames(type) {
  return new Set(fieldsOf(type).map((field) => field.name));
}

/**
 * Says whether a mission of this type may submit a field name: a schema field, or a cell of
 * the type 1 stakeholder table. The table's own schema name `stkhldr` is never sent.
 */
export function isAllowedFieldName(type, name) {
  const field = fieldsOf(type).find((candidate) => candidate.name === name);
  if (field) return field.kind !== "stakeholders";
  return isStakeholderName(name) && fieldsOf(type).some((candidate) => candidate.kind === "stakeholders");
}

// Fields assembleMission fills from the task, so the task modal never asks for them.
const AUTO_FIELDS = new Set(["yr_bg", "date_work", "time_b", "time_e"]);

/** Field names the task supplies for this mission type. */
export function autoFieldNames(type) {
  if (type === "development") return new Set(DEVELOPMENT_AUTO_FIELDS);
  const names = new Set(AUTO_FIELDS);
  if (Object.hasOwn(TITLE_FIELD, type)) names.add(TITLE_FIELD[type]);
  return names;
}

// Self-development ("การพัฒนาตนเอง") is its own MPP section with its own add form, not a
// mission type. Labels and order are the add page's (tests/fixtures/mpp/devslf-add.html); MPP's
// validator requires every field, the supervisor's position included.
export const DEVELOPMENT_FIELD_SCHEMA = [
  { name: "yr_bg", label: "ปีงบประมาณ", kind: "number", required: true },
  { name: "dev_name", label: "ชื่อหลักสูตร/กิจกรรม", kind: "text", required: true },
  { name: "time_b", label: "เวลามา", kind: "text", required: true },
  { name: "time_e", label: "เวลากลับ", kind: "text", required: true },
  { name: "agncy", label: "หน่วยงานที่จัด", kind: "text", required: true },
  { name: "dev_type_id", label: "ประเภทการพัฒนา", kind: "select", required: true, options: "form" },
  { name: "start_date", label: "วันที่เริ่ม", kind: "text", required: true },
  { name: "end_date", label: "วันสิ้นสุด", kind: "text", required: true },
  { name: "location", label: "สถานที่", kind: "text", required: true },
  { name: "benefit", label: "ประโยชน์ที่ได้รับ", kind: "textarea", required: true },
  { name: "spvr_name", label: "ชื่อ-นามสกุลผู้รับรอง", kind: "text", required: true },
  { name: "spvr_pstn", label: "ตำแหน่งผู้รับรอง", kind: "text", required: true },
];

/** Fields the task supplies for a course, so the task modal never asks for them. */
export const DEVELOPMENT_AUTO_FIELDS = new Set(["yr_bg", "dev_name", "start_date", "end_date", "time_b", "time_e"]);

function developmentValue(name, { task, values }) {
  if (name === "yr_bg") {
    const year = fiscalYear(task.date);
    return year == null ? "" : String(year);
  }
  if (name === "dev_name") return text(task.project);
  if (name === "start_date") return formatMppDate(task.date);
  // A one-day course carries no end date of its own.
  if (name === "end_date") return formatMppDate(text(task.endDate) || task.date);
  if (name === "time_b") return text(task.timeStart);
  if (name === "time_e") return text(task.timeEnd);
  return values[name] ?? "";
}

/**
 * Assembles a course's form entries from the planner task and the typed values, as
 * assembleMission does for a mission: schema order, empty values skipped, `missing` lists
 * the required fields left empty.
 */
export function assembleDevelopment({ task = {}, values = {} }) {
  const entries = [];
  const missing = [];
  for (const field of DEVELOPMENT_FIELD_SCHEMA) {
    const submitted = submittedValues(developmentValue(field.name, { task, values }));
    if (submitted.length === 0) {
      if (field.required) missing.push({ name: field.name, label: field.label });
      continue;
    }
    for (const value of submitted) entries.push([field.name, value]);
  }
  return { entries, missing };
}

/** Assembles a course edit by the rule of assembleEdit. */
export function assembleDevelopmentEdit({ task = {}, values = {} }) {
  return buildEdit({
    fields: DEVELOPMENT_FIELD_SCHEMA,
    auto: DEVELOPMENT_AUTO_FIELDS,
    valueOf: (name) => developmentValue(name, { task, values }),
    values,
  });
}

/** Says whether a course may submit a field name: the relay's whitelist. */
export function isAllowedDevelopmentField(name) {
  return DEVELOPMENT_FIELD_SCHEMA.some((field) => field.name === name);
}
