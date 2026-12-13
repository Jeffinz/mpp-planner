// ABOUTME: Decides how a planner save or delete reaches MPP: create, edit, or planner only.
// ABOUTME: Pure domain code; the app wires the answers to Firestore and the relay.
import { allowedFieldNames, isAllowedFieldName } from "./mpp-form.js";
import { isStakeholderName, stakeholderRows } from "./stakeholders.js";
import { courseRangeText } from "./development.js";

// A task saved as "sending" means the page reloaded mid-send: the user must check MPP,
// and the task is never resent on save.
export function effectiveMpp(mpp) {
  return mpp.status === "sending" ? { ...mpp, status: "needs_check" } : mpp;
}

const AT_MPP = new Set(["sent", "needs_check", "sending"]);

function hasValue(raw) {
  return [raw ?? []].flat().some((value) => String(value ?? "").trim() !== "");
}

/**
 * The values a bound task keeps after its form is saved. `formValues` holds the non-empty
 * values of the fields in `shownNames`, the ones the form rendered. A shown field the user
 * emptied (it had a stored value) is kept as "" or [], which the edit sends to clear it in
 * MPP. Any other schema field without a form value is left out, so the edit leaves MPP's
 * value alone. Fields only MPP's edit page has (kept from an import) carry over.
 */
export function editValues(type, storedValues = {}, formValues = {}, shownNames = new Set()) {
  const schema = allowedFieldNames(type);
  // The form shows the whole stakeholder table, so its stored cells never carry over.
  const ownedByForm = (name) => isStakeholderName(name) && isAllowedFieldName(type, name);
  const kept = Object.entries(storedValues).filter(([name]) => !schema.has(name) && !ownedByForm(name));
  const cleared = Object.entries(storedValues)
    .filter(([name, raw]) => schema.has(name) && shownNames.has(name) && hasValue(raw) && !hasValue(formValues[name]))
    .map(([name, raw]) => [name, Array.isArray(raw) ? [] : ""]);
  return { ...Object.fromEntries(kept), ...Object.fromEntries(cleared), ...formValues };
}

/**
 * Chooses what a save does at MPP. A task never sent, or whose create failed, is created;
 * a task bound to an MPP id is edited there; anything else (sent without an id, or its
 * mission gone from MPP) changes in the planner only, so it is never created twice.
 */
export function mppSaveAction(mpp) {
  if (!mpp || mpp.status === "error") return "create";
  if (AT_MPP.has(mpp.status) && mpp.mppId) return "edit";
  return "local";
}

/**
 * Says whether a save leaves MPP's stakeholder table to MPP: an edit of a mission whose table
 * the planner never stored (sent before the planner had it, or imported). An edit sends no
 * cell then, and the relay posts the edit page's own rows; rows the user types replace them.
 */
export function keepsMppTable(action, storedValues = {}) {
  return action === "edit" && stakeholderRows(storedValues).length === 0;
}

/**
 * Maps the relay's answer to an edit onto the task's MPP status. The mission still exists
 * whatever went wrong, so an edit never ends in "error".
 */
export function mppEditStatus(answer) {
  const status = answer?.status;
  if (status === "success") return { status: "sent" };
  if (status === "not_found") return { status: "missing" };
  return { status: "needs_check", message: answer?.message || `MPP ตอบกลับสถานะ ${status}` };
}

/**
 * Says whether a delete also goes to MPP, and the confirmation text naming the task and its
 * type, or for a course its title and dates.
 */
export function mppDeletePlan(task, typeLabel) {
  const mpp = task.mpp;
  const lead = mpp?.kind === "development"
    ? `ลบหลักสูตร "${task.project}" (${courseRangeText(task.date, task.endDate ?? task.date)})`
    : `ลบ "${task.project}" (${typeLabel})`;
  if (mpp?.mppId && AT_MPP.has(mpp.status)) {
    return { mode: "mpp", confirmText: `${lead} ทั้งใน planner และใน MPP ใช่หรือไม่?` };
  }
  if (mpp?.status === "needs_check" || mpp?.status === "sending") {
    return {
      mode: "local",
      confirmText: `${lead} ใน planner ใช่หรือไม่? งานนี้อาจมีภารกิจค้างอยู่ใน MPP ซึ่งลบอัตโนมัติไม่ได้ ให้ตรวจใน MPP เอง`,
    };
  }
  if (mpp?.status === "missing") {
    return { mode: "local", confirmText: `${lead} ใน planner ใช่หรือไม่? ไม่พบภารกิจนี้ใน MPP แล้ว` };
  }
  return { mode: "local", confirmText: `${lead} ใช่หรือไม่?` };
}
