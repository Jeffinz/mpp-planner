// ABOUTME: Unit tests for the weekend holiday plan: which Saturdays and Sundays MPP gets or loses.
// ABOUTME: Pure data in, pure data out; no relay, Firestore or DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { planWeekendHolidays, weekendDatesOfMonth } from "../../js/domain/mpp-weekends.js";

const row = (holidayDate, id, detail = "วันหยุด") => ({ id, holidayDate, detail });
const DEC_2026 = ["2026-12-05", "2026-12-06", "2026-12-12", "2026-12-13", "2026-12-19", "2026-12-20", "2026-12-26", "2026-12-27"];

test("weekendDatesOfMonth lists December 2026", () => {
  assert.deepEqual(weekendDatesOfMonth("2026-12-14"), DEC_2026);
});

test("planWeekendHolidays adds only missing weekends", () => {
  const rows = [row("05/12/2569", "h5"), row("06/12/2569", "h6")];
  const { add, remove } = planWeekendHolidays({ today: "2026-12-14", rows, workdays: new Set() });
  assert.deepEqual(add, DEC_2026.slice(2));
  assert.deepEqual(remove, []);
});

test("a workday weekend is not added", () => {
  const { add } = planWeekendHolidays({ today: "2026-12-14", rows: [], workdays: new Set(["2026-12-12"]) });
  assert.equal(add.includes("2026-12-12"), false);
  assert.equal(add.length, 7);
});

test("a workday weekend that MPP holds once is removed", () => {
  const rows = [row("12/12/2569", "h12")];
  const { add, remove } = planWeekendHolidays({ today: "2026-12-14", rows, workdays: new Set(["2026-12-12"]) });
  assert.deepEqual(remove, [{ iso: "2026-12-12", id: "h12" }]);
  assert.equal(add.includes("2026-12-12"), false);
});

test("a workday weekend that MPP holds twice is left alone", () => {
  const rows = [row("12/12/2569", "h12"), row("12/12/2569", "h12b")];
  const { remove } = planWeekendHolidays({ today: "2026-12-14", rows, workdays: new Set(["2026-12-12"]) });
  assert.deepEqual(remove, []);
});

test("dedupes by date, not by name", () => {
  const rows = [row("12/12/2569", "h12", "อะไรก็ได้")];
  const { add } = planWeekendHolidays({ today: "2026-12-14", rows, workdays: new Set() });
  assert.equal(add.includes("2026-12-12"), false);
});

test("a workday on a weekday is ignored and a weekday holiday row is not removed", () => {
  const rows = [row("14/12/2569", "mon")];
  const { add, remove } = planWeekendHolidays({ today: "2026-12-14", rows, workdays: new Set(["2026-12-14"]) });
  assert.deepEqual(remove, []);
  assert.equal(add.length, 8);
});

test("month boundary: Bangkok's last day of December plans December, the next day January", () => {
  assert.deepEqual(weekendDatesOfMonth("2026-12-31"), DEC_2026);
  const january = weekendDatesOfMonth("2027-01-01");
  assert.equal(january[0], "2027-01-02");
  assert.equal(january.at(-1), "2027-01-31");
  assert.equal(january.length, 10);
});

test("a workday weekend row with another name is never removed", () => {
  const rows = [row("12/12/2569", "h12", "วันหยุดราชการจริง")];
  const { remove } = planWeekendHolidays({ today: "2026-12-14", rows, workdays: new Set(["2026-12-12"]) });
  assert.deepEqual(remove, []);
});
