// ABOUTME: Unit tests for the MPP holiday rules: id lookup, removal texts, fiscal-year import plan.
// ABOUTME: Pure data in, pure data out; no relay, Firestore or DOM.
import test from "node:test";
import assert from "node:assert/strict";
import {
  HOLIDAY_DETAIL,
  findHolidayId,
  holidayListYear,
  holidayRemovePlan,
  holidayStatusText,
  planHolidayImport,
} from "../../js/domain/mpp-holidays.js";

const row = (holidayDate, id) => ({ holidayDate, id, detail: HOLIDAY_DETAIL });

test("the CE year of a date picks the list to read", () => {
  assert.equal(holidayListYear("2026-12-31"), "2026");
  assert.equal(holidayListYear("2027-01-01"), "2027");
});

test("findHolidayId matches the Buddhist-era date of one row", () => {
  assert.deepEqual(findHolidayId([row("10/11/2569", "a="), row("11/11/2569", "b=")], "2026-11-11"), { id: "b=" });
});

test("findHolidayId reports none and ambiguous", () => {
  assert.deepEqual(findHolidayId([row("10/11/2569", "a=")], "2026-11-11"), { problem: "none" });
  assert.deepEqual(findHolidayId([row("11/11/2569", "a="), row("11/11/2569", "b=")], "2026-11-11"), {
    problem: "ambiguous",
  });
});

test("findHolidayId never matches an unreadable date", () => {
  assert.deepEqual(findHolidayId([row("", "a=")], "not-a-date"), { problem: "none" });
});

test("a holiday with an MPP id asks to delete in both places", () => {
  const plan = holidayRemovePlan({ date: "2026-11-11", mpp: { id: "h-1", status: "sent" } }, "2026-11-11", "11 พฤศจิกายน 2569");
  assert.deepEqual(plan, {
    mode: "mpp",
    confirmText: "ยกเลิกวันหยุด 11 พฤศจิกายน 2569 ทั้งใน planner และใน MPP ใช่หรือไม่?",
  });
});

test("an MPP-sourced or needs_check holiday without an id warns to check MPP by hand", () => {
  const text =
    "ยกเลิกวันหยุด 11 พฤศจิกายน 2569 ใน planner ใช่หรือไม่? ไม่มี id ของวันนี้ใน MPP ให้ตรวจและลบใน MPP เอง";
  for (const doc of [
    { date: "2026-11-11", source: "mpp" },
    { date: "2026-11-11", source: "planner", mpp: { status: "needs_check" } },
  ]) {
    assert.deepEqual(holidayRemovePlan(doc, "2026-11-11", "11 พฤศจิกายน 2569"), { mode: "local", confirmText: text });
  }
});

test("a legacy holiday is removed in the planner with the plain confirm", () => {
  for (const doc of [undefined, { date: "2026-11-11" }]) {
    assert.deepEqual(holidayRemovePlan(doc, "2026-11-11", "11 พฤศจิกายน 2569"), {
      mode: "local",
      confirmText: "ยกเลิกวันหยุด 11 พฤศจิกายน 2569 ใช่หรือไม่?",
    });
  }
});

const BE = 2570; // 2026-10-01 .. 2027-09-30
const NOW = "2026-12-13T03:00:00.000Z";

test("import adds a new MPP holiday as source mpp", () => {
  const { writes, summary } = planHolidayImport({
    holidays: new Map(),
    rows: [row("11/11/2569", "h-1=")],
    beYear: BE,
    now: NOW,
  });
  assert.deepEqual(writes, [{ iso: "2026-11-11", data: { date: "2026-11-11", source: "mpp", mpp: { id: "h-1=", status: "sent", lastImportedAt: NOW } } }]);
  assert.deepEqual(summary, { found: 1, created: 1, bound: 0, deleted: 0 });
});

test("import binds the id to the planner's own holiday and keeps its source", () => {
  const holidays = new Map([["2026-11-11", { date: "2026-11-11", source: "planner", mpp: { status: "needs_check", message: "m" } }]]);
  const { writes, summary } = planHolidayImport({ holidays, rows: [row("11/11/2569", "h-1=")], beYear: BE, now: NOW });
  assert.deepEqual(writes, [
    { iso: "2026-11-11", data: { date: "2026-11-11", source: "planner", mpp: { status: "sent", message: "m", id: "h-1=", lastImportedAt: NOW } } },
  ]);
  assert.equal(summary.bound, 1);
});

test("import gives a legacy holiday source planner when it binds an id", () => {
  const { writes } = planHolidayImport({
    holidays: new Map([["2026-11-11", { date: "2026-11-11" }]]),
    rows: [row("11/11/2569", "h-1=")],
    beYear: BE,
    now: NOW,
  });
  assert.equal(writes[0].data.source, "planner");
});

test("import writes nothing for a holiday already bound to that id", () => {
  const holidays = new Map([["2026-11-11", { date: "2026-11-11", source: "mpp", mpp: { id: "h-1=", status: "sent" } }]]);
  const { writes, summary } = planHolidayImport({ holidays, rows: [row("11/11/2569", "h-1=")], beYear: BE, now: NOW });
  assert.deepEqual(writes, []);
  assert.deepEqual(summary, { found: 1, created: 0, bound: 0, deleted: 0 });
});

test("import drops rows outside the fiscal year and unreadable dates", () => {
  const { writes, summary } = planHolidayImport({
    holidays: new Map(),
    rows: [row("30/09/2569", "a="), row("01/10/2569", "b="), row("30/09/2570", "c="), row("01/10/2570", "d="), row("", "e=")],
    beYear: BE,
    now: NOW,
  });
  assert.deepEqual(writes.map((write) => write.iso), ["2026-10-01", "2027-09-30"]);
  assert.equal(summary.found, 2);
});

test("the status line says where a holiday stands with MPP", () => {
  assert.equal(holidayStatusText({ date: "d", mpp: { status: "sent", id: "h" } }), "อยู่ใน MPP แล้ว");
  assert.equal(holidayStatusText({ date: "d", mpp: { status: "needs_check", message: "ตรวจเอง" } }), "ตรวจเอง");
  assert.equal(holidayStatusText({ date: "d", mpp: { status: "error", message: "HTTP 500" } }), "ส่งเข้า MPP ไม่สำเร็จ: HTTP 500");
  assert.equal(holidayStatusText({ date: "d", source: "mpp", mpp: { status: "sent", id: "h" } }), "อยู่ใน MPP แล้ว · จาก MPP");
  assert.equal(holidayStatusText({ date: "d" }), "");
  assert.equal(holidayStatusText(undefined), "");
});

const bound = (iso, id, over = {}) => [iso, { date: iso, source: "mpp", mpp: { id, status: "sent" }, ...over }];

test("import deletes a bound holiday MPP no longer lists", () => {
  const holidays = new Map([bound("2026-11-11", "gone="), bound("2026-11-12", "h-2=")]);
  const { writes, deletes, summary } = planHolidayImport({ holidays, rows: [row("12/11/2569", "h-2=")], beYear: BE, now: NOW });
  assert.deepEqual(deletes, ["2026-11-11"]);
  assert.deepEqual(writes, []);
  assert.equal(summary.deleted, 1);
});

test("import keeps a holiday with no mpp id", () => {
  const holidays = new Map([
    ["2026-11-11", { date: "2026-11-11", source: "planner" }],
    ["2026-11-13", { date: "2026-11-13", source: "planner", mpp: { status: "needs_check", message: "m" } }],
  ]);
  const { deletes } = planHolidayImport({ holidays, rows: [row("12/11/2569", "h-2=")], beYear: BE, now: NOW });
  assert.deepEqual(deletes, []);
});

test("import keeps a bound holiday of another fiscal year", () => {
  const holidays = new Map([bound("2026-09-30", "old="), bound("2027-10-01", "next=")]);
  const { deletes } = planHolidayImport({ holidays, rows: [row("12/11/2569", "h-2=")], beYear: BE, now: NOW });
  assert.deepEqual(deletes, []);
});

test("import rebinds a holiday whose MPP row got a new id instead of deleting it", () => {
  const holidays = new Map([bound("2026-11-11", "old=")]);
  const { writes, deletes } = planHolidayImport({ holidays, rows: [row("11/11/2569", "new=")], beYear: BE, now: NOW });
  assert.deepEqual(deletes, []);
  assert.equal(writes[0].data.mpp.id, "new=");
});

test("import throws when MPP lists no holidays but bound ones exist", () => {
  const holidays = new Map([bound("2026-11-11", "h-1=")]);
  assert.throws(() => planHolidayImport({ holidays, rows: [], beYear: BE, now: NOW }), /MPP listed no holidays/);
  const unbound = new Map([["2026-11-11", { date: "2026-11-11", source: "planner" }]]);
  assert.deepEqual(planHolidayImport({ holidays: unbound, rows: [], beYear: BE, now: NOW }).deletes, []);
  assert.deepEqual(planHolidayImport({ holidays: new Map([bound("2026-09-30", "old=")]), rows: [], beYear: BE, now: NOW }).deletes, []);
});
