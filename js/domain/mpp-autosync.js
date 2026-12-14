// ABOUTME: One auto sync run: reads MPP's lists, fixes this month's weekends there, reads details, plans both imports.
// ABOUTME: Pure orchestration over an injected relay; it never touches Firestore, so the app writes the plans.
import { HOLIDAY_DETAIL, planHolidayImport } from "./mpp-holidays.js";
import { collectMppHolidays, listMppRows, planImport, readMppRecords, rowsToRead } from "./mpp-import.js";
import { planWeekendHolidays } from "./mpp-weekends.js";
import { fiscalYearBE } from "./bangkok-time.js";

// Adds and removes this month's weekend holidays at MPP. A failed call is recorded and the rest go on.
async function applyWeekends({ relay, plan }) {
  const result = { added: 0, removed: 0, failed: [] };
  for (const iso of plan.add) {
    try {
      const answer = await relay.addHoliday({ date: iso, detail: HOLIDAY_DETAIL });
      if (answer.status === "success") result.added += 1;
      else result.failed.push(iso);
    } catch (error) {
      console.error(error);
      result.failed.push(iso);
    }
  }
  for (const { iso, id } of plan.remove) {
    try {
      const answer = await relay.deleteHoliday({ id });
      if (answer?.status === "success") result.removed += 1;
      else result.failed.push(iso);
    } catch (error) {
      console.error(error);
      result.failed.push(iso);
    }
  }
  return result;
}

/**
 * Prepares one run's writes. `mode` "full" reads every row's detail, "light" only new or changed
 * rows. Every MPP read finishes before the weekend step, and the weekend step is the only MPP
 * write: a relay failure before it rejects with nothing changed anywhere. Returns the two plans
 * (`planImport`, `planHolidayImport`) and the weekend counts; the caller writes Firestore.
 */
export async function prepareSync({ relay, tasks, holidays, workdays, mode, today, now, onProgress }) {
  const beYear = fiscalYearBE(today);
  const rows = await listMppRows({ relay, beYear });
  let holidayRows = await collectMppHolidays({ relay, beYear });

  const weekendPlan = planWeekendHolidays({ today, rows: holidayRows, workdays });
  const weekend = await applyWeekends({ relay, plan: weekendPlan });
  if (weekend.added + weekend.removed > 0) holidayRows = await collectMppHolidays({ relay, beYear });

  const toRead = mode === "full" ? rows : rowsToRead({ rows, tasks });
  const records = await readMppRecords({ relay, rows: toRead, onProgress });
  const listed = rows.map((row) => ({ kind: row.kind, mppId: row.id }));
  const plan = planImport({ tasks, records, listed, beYear, now });
  const holidayPlan = planHolidayImport({ holidays, rows: holidayRows, beYear, now });
  return { plan, holidayPlan, weekend };
}
