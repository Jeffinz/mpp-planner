// ABOUTME: Turns the MPP sync dump into per-day mission and holiday entries.
// ABOUTME: Pure data only: no DOM, no network, so the calendar can show MPP rows read-only.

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

function push(map, iso, entry) {  const list = map.get(iso);
  if (list) list.push(entry);
  else map.set(iso, [entry]);
}

/**
 * Builds {missions, holidays} maps keyed by ISO date from one mpp-sync dump.
 * Rows whose date cannot be read are dropped; the rest keep the order MPP returned.
 */
export function mppDayMap(dump) {
  const missions = new Map();
  const holidays = new Map();

  const types = Object.keys(dump?.missions ?? {})
    .map((key) => ({ key, type: /^mission(\d+)$/.exec(key) }))
    .filter((entry) => entry.type)
    .sort((a, b) => Number(a.type[1]) - Number(b.type[1]));

  for (const { key, type } of types) {
    for (const row of dump.missions[key] ?? []) {
      const iso = parseMppDate(row.workDate);
      if (!iso) continue;
      push(missions, iso, {
        type: Number(type[1]),
        topic: row.topic ?? "",
        conflictType: row.conflictType ?? "",
        status: row.status ?? "",
        id: row.id ?? "",
      });
    }
  }

  for (const row of dump?.holidays ?? []) {
    const iso = parseMppDate(row.holidayDate);
    if (!iso) continue;
    push(holidays, iso, { detail: row.detail ?? "", id: row.id ?? "" });
  }

  // Self-development records are a separate MPP section ("การพัฒนาตนเอง"), not a mission type.
  const development = new Map();
  for (const row of dump?.development ?? []) {
    const iso = parseMppDate(row.date);
    if (!iso) continue;
    push(development, iso, {
      title: row.title ?? "",
      category: row.category ?? "",
      id: row.id ?? "",
    });
  }

  return { missions, holidays, development };
}
