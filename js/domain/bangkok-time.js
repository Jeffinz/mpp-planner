// ABOUTME: Thai time for the whole app: Bangkok's "today", Thai fiscal years, and event stamps.
// ABOUTME: Reads the zone from Intl, never from the machine, so a UTC Worker or a browser abroad agrees.
import { fiscalYear } from "./mpp-form.js";

export const BANGKOK = "Asia/Bangkok";

const DAY_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: BANGKOK,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const STAMP = new Intl.DateTimeFormat("th-TH", { timeZone: BANGKOK, dateStyle: "medium", timeStyle: "short" });

/** Bangkok's calendar day at `now`, as "YYYY-MM-DD". */
export function bangkokToday(now = new Date()) {
  const parts = Object.fromEntries(DAY_PARTS.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Bangkok's year and 0-based month at `now`. */
export function bangkokYearMonth(now = new Date()) {
  const [year, month] = bangkokToday(now).split("-").map(Number);
  return { year, month: month - 1 };
}

/** The Buddhist-era fiscal year (October to September) holding an ISO date, or null. */
export function fiscalYearBE(iso) {
  const year = fiscalYear(iso);
  return year == null ? null : year + 543;
}

/** The first and last ISO dates of a Buddhist-era fiscal year: 2570 runs 2026-10-01 to 2027-09-30. */
export function fiscalYearRange(beYear) {
  return { start: `${beYear - 544}-10-01`, end: `${beYear - 543}-09-30` };
}

/** An event instant (ISO string) as Thai date and time on Bangkok's clock. */
export function thaiStamp(instant) {
  return STAMP.format(new Date(instant));
}
