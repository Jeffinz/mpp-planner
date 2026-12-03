// ABOUTME: Shared MPP form schema and the mission assembly from planner task, profile and values.
// ABOUTME: Pure domain code for the browser app and the Worker; no DOM, no network.

import { formatThaiInput } from "./calendar.js";

// Field names for each mission type's form, as MPP's add page expects them.
// Types 1, 2, 3, 5 and 6 stay empty until their fields are verified against the real forms.
export const MPP_FIELD_SCHEMA = {
  1: [],
  2: [],
  3: [],
  4: [
    { name: "yr_bg", label: "ปีงบประมาณ", kind: "number", required: true },
    { name: "date_work", label: "วันที่ปฏิบัติงาน", kind: "text", required: true },
    { name: "time_b", label: "เวลาเริ่ม", kind: "text", required: true },
    { name: "time_e", label: "เวลาสิ้นสุด", kind: "text", required: true },
    { name: "province_id", label: "จังหวัด", kind: "text", required: true },
    { name: "district_id", label: "อำเภอ", kind: "text", required: true },
    { name: "tambon_id", label: "ตำบล", kind: "text", required: true },
    { name: "mcode", label: "หมู่บ้าน", kind: "text", required: true },
    { name: "spvr_name", label: "ชื่อผู้รับรอง", kind: "text", required: true },
    { name: "spvr_pstn", label: "ตำแหน่งผู้รับรอง", kind: "text", required: true },
    { name: "type_org_id", label: "หน่วยงาน", kind: "text", required: true },
    { name: "type_org_list_id", label: "รายการหน่วยงาน", kind: "text", required: false },
    { name: "prjct_name", label: "ชื่อโครงการ", kind: "text", required: true },
    { name: "obj_prjct", label: "วัตถุประสงค์", kind: "textarea", required: true },
    { name: "msn_vlntr", label: "ภารกิจอาสา", kind: "textarea", required: true },
    { name: "rslt_act", label: "ผลการดำเนินงาน", kind: "textarea", required: true },
    { name: "num_prtcpnt", label: "จำนวนผู้เข้าร่วม", kind: "number", required: true },
  ],
  5: [],
  6: [],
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

// Profile field name in Firestore maps to the form field name MPP expects.
const PROFILE_FIELD = {
  province_id: "provinceId",
  district_id: "districtId",
  tambon_id: "tambonId",
  mcode: "mcode",
  spvr_name: "supervisorName",
  spvr_pstn: "supervisorPstn",
  type_org_id: "typeOrgId",
  type_org_list_id: "orgListId",
};

function text(value) {
  return value == null ? "" : String(value).trim();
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

function fieldsOf(type) {
  return Object.hasOwn(MPP_FIELD_SCHEMA, type) ? MPP_FIELD_SCHEMA[type] : [];
}

function fieldValue(name, { type, task, profile, values }) {
  if (name === "yr_bg") {
    const year = fiscalYear(task.date);
    return year == null ? "" : String(year);
  }
  if (name === "date_work") return formatMppDate(task.date);
  if (name === "time_b") return text(task.timeStart);
  if (name === "time_e") return text(task.timeEnd);
  if (name === TITLE_FIELD[type]) return text(task.project);
  const profileKey = PROFILE_FIELD[name];
  if (profileKey) return text(profile[profileKey]);
  return text(values[name]);
}

/**
 * Assembles one mission's form entries from the planner task and profile.
 * Entries follow schema order and skip empty values; `missing` lists required fields left empty.
 */
export function assembleMission({ type, task = {}, profile = {}, values = {} }) {
  const entries = [];
  const missing = [];
  for (const field of fieldsOf(type)) {
    const value = fieldValue(field.name, { type, task, profile, values });
    if (value === "") {
      if (field.required) missing.push({ name: field.name, label: field.label });
      continue;
    }
    entries.push([field.name, value]);
  }
  return { entries, missing };
}

/** Field names a mission of this type may submit, for the relay's whitelist. */
export function allowedFieldNames(type) {
  return new Set(fieldsOf(type).map((field) => field.name));
}

// Fields assembleMission fills from the task or the profile, so the task modal never asks for them.
const AUTO_FIELDS = new Set([
  "yr_bg",
  "date_work",
  "time_b",
  "time_e",
  ...Object.keys(PROFILE_FIELD),
]);

/** Field names supplied by the task or profile for this mission type. */
export function autoFieldNames(type) {
  const names = new Set(AUTO_FIELDS);
  if (Object.hasOwn(TITLE_FIELD, type)) names.add(TITLE_FIELD[type]);
  return names;
}
