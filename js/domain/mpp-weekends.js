// ABOUTME: Plans which Saturdays and Sundays of the current month MPP gets as holidays, and which it loses.
// ABOUTME: Pure functions over MPP's holiday list rows and the planner's workdays; the relay calls live elsewhere.
import { isWeekend } from "./calendar.js";
import { HOLIDAY_DETAIL } from "./mpp-holidays.js";
import { parseMppDate } from "./mpp.js";

/** Every Saturday and Sunday of the month holding `todayIso`, as ascending ISO dates. */
export function weekendDatesOfMonth(todayIso) {
  const [year, month] = todayIso.split("-").map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthPrefix = todayIso.slice(0, 8);
  const dates = [];
  for (let day = 1; day <= days; day += 1) {
    const iso = `${monthPrefix}${String(day).padStart(2, "0")}`;
    if (isWeekend(iso)) dates.push(iso);
  }
  return dates;
}

/**
 * The MPP changes this month's weekends need. `rows` are MPP holiday rows `{ id, holidayDate }`,
 * `workdays` the ISO dates the planner marks as working days. A weekend with no MPP row on its
 * date (whatever the row's name) is added unless it is a workday; a workday weekend that MPP
 * holds exactly once, under the planner's own name, is removed: another name may be an official holiday. Two rows on one date leave it alone: we cannot tell which is ours.
 */
export function planWeekendHolidays({ today, rows, workdays }) {
  const idsByDate = new Map();
  const rowsOn = new Map();
  for (const row of rows) {
    const iso = parseMppDate(row.holidayDate);
    if (!iso) continue;
    idsByDate.set(iso, [...(idsByDate.get(iso) ?? []), row.id]);
    rowsOn.set(iso, [...(rowsOn.get(iso) ?? []), row]);
  }
  const add = [];
  const remove = [];
  for (const iso of weekendDatesOfMonth(today)) {
    const ids = idsByDate.get(iso) ?? [];
    if (workdays.has(iso)) {
      if (rowsOn.get(iso)?.length === 1 && rowsOn.get(iso)[0].detail === HOLIDAY_DETAIL) remove.push({ iso, id: ids[0] });
    } else if (ids.length === 0) {
      add.push(iso);
    }
  }
  return { add, remove };
}
