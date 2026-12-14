// ABOUTME: MPP vocabulary the planner shares: the six mission types and the reader of MPP list dates.
// ABOUTME: Pure data and parsing only: no DOM, no network.

import { MONTHS, MONTHS_SHORT, ymd } from "./calendar.js";

// Thai month names as MPP writes them, with and without the trailing dot.
const MONTH_INDEX = new Map();
MONTHS.forEach((name, i) => MONTH_INDEX.set(name, i));
MONTHS_SHORT.forEach((name, i) => {
  MONTH_INDEX.set(name, i);
  MONTH_INDEX.set(name.replace(/\.$/, ""), i);
});

// Mission categories as MPP numbers them (mission1 ... mission6).
export const MPP_TYPES = {
  1: "การวิเคราะห์เชิงพื้นที่",
  2: "สื่อสารและสร้างความเข้าใจ",
  3: "ประสานความร่วมมือ",
  4: "สนับสนุน ศอ.บต.",
  5: "จิตอาสา",
  6: "ของดีพื้นที่ จชต.",
};

function toIso(y, m, d) {
  // Date rolls 31/04 over to 1/05, so a round trip exposes impossible days.
  const date = new Date(Date.UTC(y, m, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m || date.getUTCDate() !== d) return null;
  return ymd(y, m, d);
}

/**
 * Reads an MPP list date and returns the CE ISO date, or null.
 * Mission rows look like "5 พ.ย. 2569" (a time may follow); holidays like "27/12/2569".
 * Years are Buddhist Era in both forms.
 */
export function parseMppDate(text) {
  const value = String(text ?? "").trim();
  const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (numeric) {
    const be = Number(numeric[3]);
    if (be < 2400) return null;
    return toIso(be - 543, Number(numeric[2]) - 1, Number(numeric[1]));
  }
  const named = /^(\d{1,2})\s+(\S+)\s+(\d{4})/.exec(value);
  if (named) {
    const month = MONTH_INDEX.get(named[2]);
    const be = Number(named[3]);
    if (month === undefined || be < 2400) return null;
    return toIso(be - 543, month, Number(named[1]));
  }
  return null;
}
