// ABOUTME: Builds the JSON backup of tasks, holidays and workdays the owner downloads before the one-time wipe.
// ABOUTME: Pure functions; the app turns the result into a file download.
import { bangkokToday } from "./bangkok-time.js";

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Every task as stored, holidays as a date-sorted list with the date in each entry, workdays sorted. */
export function buildBackup({ tasks, holidays, workdays, now }) {
  return {
    savedAt: new Date(now).toISOString(),
    tasks,
    holidays: [...holidays].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, doc]) => ({ ...doc, date })),
    workdays: [...workdays].sort(),
  };
}

/** "mpp-planner-backup-YYYY-MM-DD-HHmm.json" on Bangkok's clock. */
export function backupFileName(now) {
  const time = CLOCK.format(now).replace(":", "");
  return `mpp-planner-backup-${bangkokToday(now)}-${time}.json`;
}
