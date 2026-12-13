// ABOUTME: Self-development course bands: which multi-day courses a month shows and how their dates read.
// ABOUTME: Pure domain code for the calendar view; no DOM.

import { MONTHS_SHORT, isCourseBand, ymd } from "./calendar.js";

/** The multi-day courses whose dates overlap the month (0-based `month`), earliest start first. */
export function courseBandsIn(tasks, year, month) {
  const first = ymd(year, month, 1);
  const last = ymd(year, month, new Date(year, month + 1, 0).getDate());
  return tasks
    .filter((task) => isCourseBand(task) && task.date <= last && task.endDate >= first)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function parts(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return { day, month: MONTHS_SHORT[month - 1], year: year + 543 };
}

/** A course's dates in Thai: "3–5 พ.ย. 2569", "30 พ.ย. – 2 ธ.ค. 2569" or across years in full. */
export function courseRangeText(start, end) {
  const from = parts(start);
  const to = parts(end);
  if (start === end) return `${from.day} ${from.month} ${from.year}`;
  if (from.year !== to.year) return `${from.day} ${from.month} ${from.year} – ${to.day} ${to.month} ${to.year}`;
  if (from.month !== to.month) return `${from.day} ${from.month} – ${to.day} ${to.month} ${to.year}`;
  return `${from.day}–${to.day} ${to.month} ${to.year}`;
}

/**
 * For a course's start date as MPP's form writes it ("24/11/2569"), a test of whether the date
 * text MPP's list prints ("24 พ.ย. 2569", maybe with a zero before a one-digit day, maybe
 * followed by an end date) starts on it; null when the start date is unreadable.
 */
export function listedCourseDate(mppDate) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(mppDate ?? "").trim());
  const month = match ? MONTHS_SHORT[Number(match[2]) - 1] : undefined;
  if (!month) return null;
  const starts = new RegExp(`^${Number(match[1])} ${month.replaceAll(".", "\\.")} ${match[3]}`);
  return (text) => starts.test(String(text ?? "").trim().replace(/^0+(\d)/, "$1"));
}
