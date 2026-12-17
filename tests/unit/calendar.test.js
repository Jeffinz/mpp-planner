// ABOUTME: Unit tests for the pure calendar rules in js/domain/calendar.js.
// ABOUTME: Covers Thai formatting, rest-day logic, slot conflicts, and task merging.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ymd,
  thaiDate,
  thaiTimeRange,
  isWeekend,
  isRest,
  tasksOn,
  addBlockReason,
  isFestiveMonth,
  dayLoad,
  addDays,
  taskType,
  isSentToMpp,
  matchesFilter,
  filterCounts,
  monthLoad,
  mergeTask,
  restBlockReason,
  yearOptions,
  parseThaiDate,
  formatThaiShort,
  formatThaiInput,
  monthCells,
  thaiMonthYear,
  isCourseBand,
} from "../../js/domain/calendar.js";

const task = (id, date, slot, timeStart = "08:30") => ({
  id,
  date,
  slot,
  timeStart,
  timeEnd: "12:00",
  project: `p${id}`,
});
const calendar = ({ tasks = [], holidays = [], workdays = [] } = {}) => ({
  tasks,
  holidays: new Set(holidays),
  workdays: new Set(workdays),
});

// 2026-11-10 is a Tuesday; 2026-11-14 a Saturday; 2026-11-15 a Sunday.
const TUE = "2026-11-10";
const SAT = "2026-11-14";
const SUN = "2026-11-15";

test("ymd builds zero-padded ISO dates from a 0-based month", () => {
  assert.equal(ymd(2026, 0, 5), "2026-01-05");
  assert.equal(ymd(2026, 11, 31), "2026-12-31");
});

test("thaiDate uses Thai month names and the Buddhist year", () => {
  assert.equal(thaiDate(TUE), "10 พฤศจิกายน 2569");
  assert.equal(thaiDate("2027-01-01"), "1 มกราคม 2570");
});

test("thaiTimeRange formats times in Thai notation", () => {
  assert.equal(
    thaiTimeRange({ timeStart: "08:30", timeEnd: "12:00" }),
    "08.30 น. – 12.00 น.",
  );
});

test("isWeekend is true only for Saturday and Sunday", () => {
  assert.equal(isWeekend(TUE), false);
  assert.equal(isWeekend(SAT), true);
  assert.equal(isWeekend(SUN), true);
});

test("isRest: weekdays work unless marked holiday", () => {
  assert.equal(isRest(TUE, calendar()), false);
  assert.equal(isRest(TUE, calendar({ holidays: [TUE] })), true);
});

test("isRest: weekends rest unless marked workday", () => {
  assert.equal(isRest(SAT, calendar()), true);
  assert.equal(isRest(SAT, calendar({ workdays: [SAT] })), false);
});

test("tasksOn returns that day's tasks sorted by start time", () => {
  const tasks = [
    task("a", TUE, "AFTERNOON", "13:00"),
    task("b", "2026-11-11", "MORNING"),
    task("c", TUE, "MORNING", "08:30"),
  ];
  assert.deepEqual(
    tasksOn(tasks, TUE).map((t) => t.id),
    ["c", "a"],
  );
});

test("addBlockReason allows a free working day", () => {
  assert.equal(addBlockReason(calendar(), TUE, "MORNING"), null);
});

test("addBlockReason blocks rest days", () => {
  assert.match(
    addBlockReason(calendar({ holidays: [TUE] }), TUE, "MORNING"),
    /วันหยุด/,
  );
  assert.match(addBlockReason(calendar(), SAT, "MORNING"), /วันหยุด/);
});

test("addBlockReason allows a weekend marked as workday", () => {
  assert.equal(
    addBlockReason(calendar({ workdays: [SAT] }), SAT, "MORNING"),
    null,
  );
});

test("addBlockReason blocks anything on a day with a full-day task", () => {
  const cal = calendar({ tasks: [task("f", TUE, "FULL_DAY")] });
  assert.match(addBlockReason(cal, TUE, "AFTERNOON"), /ทั้งวันแล้ว/);
});

test("addBlockReason blocks a full-day task on a day with other tasks", () => {
  const cal = calendar({ tasks: [task("m", TUE, "MORNING")] });
  assert.match(addBlockReason(cal, TUE, "FULL_DAY"), /เช้าหรือบ่าย/);
});

test("addBlockReason allows two tasks in the same half-day slot", () => {
  const cal = calendar({ tasks: [task("m", TUE, "MORNING")] });
  assert.equal(addBlockReason(cal, TUE, "MORNING"), null);
});

test("addBlockReason ignores the task being edited", () => {
  const cal = calendar({ tasks: [task("m", TUE, "MORNING")] });
  assert.equal(addBlockReason(cal, TUE, "FULL_DAY", "m"), null);
});

test("mergeTask keeps legacy fields the form does not edit", () => {
  const existing = {
    ...task("old", TUE, "MORNING"),
    images: ["x.jpg"],
    mission: "m1",
  };
  const merged = mergeTask(existing, {
    id: "old",
    date: TUE,
    slot: "AFTERNOON",
    timeStart: "13:00",
    timeEnd: "16:30",
    project: "edited",
  });
  assert.deepEqual(merged.images, ["x.jpg"]);
  assert.equal(merged.mission, "m1");
  assert.equal(merged.slot, "AFTERNOON");
  assert.equal(merged.project, "edited");
});

test("mergeTask with no existing task returns just the form fields", () => {
  const fields = task("n", TUE, "MORNING");
  assert.deepEqual(mergeTask(undefined, fields), fields);
});

test("restBlockReason allows marking an empty day as rest", () => {
  assert.equal(restBlockReason(calendar(), TUE), null);
});

test("restBlockReason blocks marking a day with tasks as rest", () => {
  const cal = calendar({ tasks: [task("m", TUE, "MORNING")] });
  assert.match(restBlockReason(cal, TUE), /มีงาน/);
});

test("yearOptions spans last year to five years ahead", () => {
  assert.deepEqual(
    yearOptions(2026, 2026),
    [2025, 2026, 2027, 2028, 2029, 2030, 2031],
  );
});

test("yearOptions stretches to include the shown year", () => {
  assert.equal(yearOptions(2026, 2035).at(-1), 2035);
  assert.equal(yearOptions(2026, 2020)[0], 2020);
});

test("parseThaiDate reads dd/mm/BE into a CE ISO date", () => {
  assert.equal(parseThaiDate("10/11/2569"), "2026-11-10");
  assert.equal(parseThaiDate("1/1/2570"), "2027-01-01");
  assert.equal(parseThaiDate(" 05/03/2569 "), "2026-03-05");
});

test("parseThaiDate reads a two-digit year as 25xx", () => {
  assert.equal(parseThaiDate("10/11/69"), "2026-11-10");
});

test("parseThaiDate checks leap years on the CE year", () => {
  // 2567 BE = 2024 CE, a leap year; 2569 BE = 2026 CE is not.
  assert.equal(parseThaiDate("29/02/2567"), "2024-02-29");
  assert.equal(parseThaiDate("29/02/2569"), null);
});

test("parseThaiDate rejects impossible, empty, and CE-looking input", () => {
  assert.equal(parseThaiDate("31/04/2569"), null);
  assert.equal(parseThaiDate("0/1/2569"), null);
  assert.equal(parseThaiDate("1/13/2569"), null);
  assert.equal(parseThaiDate(""), null);
  assert.equal(parseThaiDate("abc"), null);
  // A year below 2400 is almost certainly CE typed by mistake.
  assert.equal(parseThaiDate("10/11/2026"), null);
});

test("formatThaiShort gives day, short month, and two-digit BE year", () => {
  assert.equal(formatThaiShort("2026-11-10"), "10 พ.ย. 69");
  assert.equal(formatThaiShort("2027-01-01"), "1 ม.ค. 70");
});

test("formatThaiInput gives the dd/mm/BE text parseThaiDate reads back", () => {
  assert.equal(formatThaiInput("2026-11-10"), "10/11/2569");
  assert.equal(formatThaiInput("2027-01-05"), "05/01/2570");
  assert.equal(parseThaiDate(formatThaiInput("2024-02-29")), "2024-02-29");
});

test("monthCells pads to the first weekday, then lists every day", () => {
  // November 2026 starts on a Sunday; February 2024 (leap) on a Thursday.
  const nov = monthCells(2026, 10);
  assert.equal(nov[0], "2026-11-01");
  assert.equal(nov.length, 30);
  const feb = monthCells(2024, 1);
  assert.deepEqual(feb.slice(0, 5), [null, null, null, null, "2024-02-01"]);
  assert.equal(feb.at(-1), "2024-02-29");
});

test("thaiMonthYear names the month with its BE year", () => {
  assert.equal(thaiMonthYear(2026, 10), "พฤศจิกายน 2569");
});

const course = (id, date, endDate, slot = "FULL_DAY", timeStart = "08:30") => ({
  ...task(id, date, slot, timeStart),
  ...(endDate ? { endDate } : {}),
  mpp: { kind: "development" },
});

test("isCourseBand is true for a development task that ends after it starts", () => {
  assert.equal(isCourseBand(course("c", TUE, "2026-11-12")), true);
  assert.equal(isCourseBand(course("c", TUE)), false);
  assert.equal(isCourseBand(course("c", TUE, TUE)), false);
  assert.equal(isCourseBand({ ...task("m", TUE, "FULL_DAY"), endDate: "2026-11-12", mpp: { type: 4 } }), false);
  assert.equal(isCourseBand(task("m", TUE, "FULL_DAY")), false);
});

test("tasksOn leaves a multi-day course out of its days and keeps a one-day course", () => {
  const band = course("band", TUE, "2026-11-12");
  const oneDay = course("one", TUE, undefined, "MORNING");
  assert.deepEqual(tasksOn([band, oneDay], TUE).map((t) => t.id), ["one"]);
  assert.deepEqual(tasksOn([band], "2026-11-11"), []);
});

test("a multi-day course blocks no slot but a one-day morning course blocks a full-day task", () => {
  const band = calendar({ tasks: [course("band", TUE, "2026-11-12")] });
  assert.equal(addBlockReason(band, TUE, "FULL_DAY"), null);
  assert.equal(addBlockReason(band, "2026-11-11", "MORNING"), null);
  const morning = calendar({ tasks: [course("one", TUE, undefined, "MORNING")] });
  assert.match(addBlockReason(morning, TUE, "FULL_DAY"), /เช้าหรือบ่าย/);
});

test("a day under a multi-day course can still become a rest day", () => {
  const band = calendar({ tasks: [course("band", TUE, "2026-11-12")] });
  assert.equal(restBlockReason(band, TUE), null);
});

test("isFestiveMonth: only December and January (0-based months)", () => {
  assert.equal(isFestiveMonth(11), true);
  assert.equal(isFestiveMonth(0), true);
  for (const month of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) assert.equal(isFestiveMonth(month), false);
});

const loadTask = (date, slot, extra = {}) => ({ date, slot, timeStart: "08:30", timeEnd: "12:00", ...extra });

test("dayLoad: morning, afternoon, and a full-day task fills both halves", () => {
  assert.deepEqual(dayLoad([], "2026-12-14"), { morning: false, afternoon: false, full: false });
  assert.deepEqual(dayLoad([loadTask("2026-12-14", "MORNING")], "2026-12-14"), { morning: true, afternoon: false, full: false });
  assert.deepEqual(dayLoad([loadTask("2026-12-14", "AFTERNOON")], "2026-12-14"), { morning: false, afternoon: true, full: false });
  assert.deepEqual(dayLoad([loadTask("2026-12-14", "FULL_DAY")], "2026-12-14"), { morning: true, afternoon: true, full: true });
  assert.deepEqual(
    dayLoad([loadTask("2026-12-14", "MORNING"), loadTask("2026-12-14", "AFTERNOON")], "2026-12-14"),
    { morning: true, afternoon: true, full: true },
  );
});

test("dayLoad: ignores other dates and multi-day courses", () => {
  const tasks = [loadTask("2026-12-15", "MORNING"), loadTask("2026-12-14", "MORNING", { endDate: "2026-12-16", mpp: { kind: "development" } })];
  assert.deepEqual(dayLoad(tasks, "2026-12-14"), { morning: false, afternoon: false, full: false });
});

test("monthLoad: counts only working days, split into full, half and free", () => {
  const calendar = {
    holidays: new Map([["2026-12-10", {}]]),
    workdays: new Set(["2026-12-05"]),
    tasks: [
      loadTask("2026-12-01", "MORNING"),
      loadTask("2026-12-01", "AFTERNOON"),
      loadTask("2026-12-02", "FULL_DAY"),
      loadTask("2026-12-03", "MORNING"),
      loadTask("2026-12-05", "AFTERNOON"),
      loadTask("2026-12-06", "MORNING"),
    ],
  };
  const load = monthLoad(calendar, 2026, 11);
  // 31 days, 8 weekend days (Dec 5 is a worked Saturday, so 7 rest), and holiday Dec 10.
  assert.equal(load.days.length, 31 - 7 - 1);
  assert.equal(load.full, 2);
  assert.equal(load.half, 2);
  assert.equal(load.free, load.days.length - 4);
  assert.equal(load.days.find((d) => d.iso === "2026-12-10"), undefined);
  assert.equal(load.days.find((d) => d.iso === "2026-12-06"), undefined);
  assert.equal(load.days.find((d) => d.iso === "2026-12-05").load.afternoon, true);
});

test("addDays: moves an ISO date across month and year ends", () => {
  assert.equal(addDays("2026-12-17", 1), "2026-12-18");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

const typed = (id, date, mpp) => ({ id, date, slot: "MORNING", timeStart: "08:30", timeEnd: "12:00", project: id, mpp });

test("taskType: mission type 1-6, 0 for a self-development course, null when the task has none", () => {
  assert.equal(taskType(typed("a", "2026-12-01", { type: 3 })), 3);
  assert.equal(taskType(typed("b", "2026-12-01", { kind: "development" })), 0);
  assert.equal(taskType(typed("c", "2026-12-01", undefined)), null);
});

test("isSentToMpp: only status sent counts", () => {
  assert.equal(isSentToMpp(typed("a", "2026-12-01", { type: 1, status: "sent" })), true);
  assert.equal(isSentToMpp(typed("b", "2026-12-01", { type: 1, status: "error" })), false);
  assert.equal(isSentToMpp(typed("c", "2026-12-01", undefined)), false);
});

test("matchesFilter: type and unsent combine; no filter matches all", () => {
  const sent2 = typed("a", "2026-12-01", { type: 2, status: "sent" });
  const open2 = typed("b", "2026-12-01", { type: 2, status: "error" });
  assert.equal(matchesFilter(sent2, {}), true);
  assert.equal(matchesFilter(sent2, { type: 2 }), true);
  assert.equal(matchesFilter(sent2, { type: 3 }), false);
  assert.equal(matchesFilter(sent2, { unsent: true }), false);
  assert.equal(matchesFilter(open2, { type: 2, unsent: true }), true);
});

test("filterCounts: tasks of one month by type, plus the unsent total", () => {
  const tasks = [
    typed("a", "2026-12-01", { type: 2, status: "sent" }),
    typed("b", "2026-12-02", { type: 2, status: "error" }),
    typed("c", "2026-12-03", { kind: "development", status: "sent" }),
    typed("d", "2027-01-01", { type: 2, status: "sent" }),
  ];
  const counts = filterCounts(tasks, "2026-12");
  assert.equal(counts.byType.get(2), 2);
  assert.equal(counts.byType.get(0), 1);
  assert.equal(counts.byType.get(1), undefined);
  assert.equal(counts.unsent, 1);
});
