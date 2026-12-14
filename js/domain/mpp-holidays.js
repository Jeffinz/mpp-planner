// ABOUTME: Rules for keeping planner holidays in step with MPP: id lookup, removal texts, import plan.
// ABOUTME: Pure functions shared by the app and the relay Worker; no network, Firestore or DOM.
import { fiscalYearRange } from "./bangkok-time.js";
import { parseMppDate } from "./mpp.js";

export const HOLIDAY_DETAIL = "วันหยุด";

/** The CE year whose MPP holiday list holds an ISO date. */
export function holidayListYear(iso) {
  return iso.slice(0, 4);
}

/**
 * The one list row for an ISO date. MPP's add answers without an id, so the row is found by its
 * date; two rows on one date (one added by hand) cannot say which is ours.
 */
export function findHolidayId(rows, iso) {
  const matches = rows.filter((row) => parseMppDate(row.holidayDate) === iso);
  if (matches.length === 1) return { id: matches[0].id };
  return { problem: matches.length === 0 ? "none" : "ambiguous" };
}

/** The status line of a holiday in the planner's list; "" for a holiday MPP never heard of. */
export function holidayStatusText(doc) {
  const { status, message } = doc?.mpp ?? {};
  const parts = [];
  if (status === "sent") parts.push("อยู่ใน MPP แล้ว");
  else if (status === "needs_check") parts.push(message || "ให้ตรวจใน MPP");
  else if (status === "error") parts.push(`ส่งเข้า MPP ไม่สำเร็จ: ${message ?? "ไม่ทราบสาเหตุ"}`);
  if (doc?.source === "mpp") parts.push("จาก MPP");
  return parts.join(" · ");
}

/** How cancelling a holiday proceeds and what the confirmation says. */
export function holidayRemovePlan(doc, iso, thaiDate) {
  if (doc?.mpp?.id) {
    return { mode: "mpp", confirmText: `ยกเลิกวันหยุด ${thaiDate} ทั้งใน planner และใน MPP ใช่หรือไม่?` };
  }
  if (doc?.source === "mpp" || doc?.mpp?.status === "needs_check") {
    return {
      mode: "local",
      confirmText: `ยกเลิกวันหยุด ${thaiDate} ใน planner ใช่หรือไม่? ไม่มี id ของวันนี้ใน MPP ให้ตรวจและลบใน MPP เอง`,
    };
  }
  return { mode: "local", confirmText: `ยกเลิกวันหยุด ${thaiDate} ใช่หรือไม่?` };
}

/**
 * Plans the holiday part of a fiscal-year import. `holidays` maps ISO date to the planner's doc,
 * `rows` are MPP's holiday list rows. A new date becomes a source "mpp" holiday; a planner
 * holiday without that id gets it, keeping its source; one already bound is not written.
 * A planner holiday of the year bound to an id that no row holds, on a date no row holds, is
 * deleted; one with no id is kept. An empty `rows` with such a bound holiday throws, since an
 * empty list more likely means MPP failed than emptied.
 */
export function planHolidayImport({ holidays, rows, beYear, now }) {
  const { start, end } = fiscalYearRange(beYear);
  const writes = [];
  const deletes = [];
  const summary = { found: 0, created: 0, bound: 0, deleted: 0 };
  const boundInYear = [...holidays].filter(([iso, doc]) => doc.mpp?.id && iso >= start && iso <= end);
  if (rows.length === 0 && boundInYear.length > 0) {
    throw new Error("MPP listed no holidays although the planner holds bound ones of this year");
  }
  for (const row of rows) {
    const iso = parseMppDate(row.holidayDate);
    if (!iso || iso < start || iso > end) continue;
    summary.found += 1;
    const doc = holidays.get(iso);
    if (!doc) {
      writes.push({ iso, data: { date: iso, source: "mpp", mpp: { id: row.id, status: "sent", lastImportedAt: now } } });
      summary.created += 1;
    } else if (doc.mpp?.id !== row.id) {
      writes.push({ iso, data: { ...doc, source: doc.source ?? "planner", mpp: { ...doc.mpp, id: row.id, status: "sent", lastImportedAt: now } } });
      summary.bound += 1;
    }
  }
  const rowDates = new Set(rows.map((row) => parseMppDate(row.holidayDate)));
  for (const [iso, doc] of boundInYear) {
    if (rows.some((row) => row.id === doc.mpp.id) || rowDates.has(iso)) continue;
    deletes.push(iso);
    summary.deleted += 1;
  }
  return { writes, deletes, summary };
}
