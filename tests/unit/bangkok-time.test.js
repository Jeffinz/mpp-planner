// ABOUTME: Unit tests for Asia/Bangkok "today", fiscal years and zone-proof calendar math.
// ABOUTME: Each test runs under several machine zones, switched at run time through process.env.TZ.
import test from "node:test";
import assert from "node:assert/strict";
import {
  bangkokToday,
  bangkokYearMonth,
  fiscalYearBE,
  fiscalYearRange,
  thaiStamp,
} from "../../js/domain/bangkok-time.js";
import { isWeekend, monthCells, parseThaiDate } from "../../js/domain/calendar.js";
import { parseMppDate } from "../../js/domain/mpp.js";
import { fiscalYear, formatMppDate } from "../../js/domain/mpp-form.js";

const ZONES = ["UTC", "America/Los_Angeles"];

// Node drops its cached zone whenever process.env.TZ is assigned.
function inZone(tz, fn) {
  const old = process.env.TZ;
  process.env.TZ = tz;
  try {
    fn();
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
}

test("the zone switch takes effect", () => {
  const offsets = ZONES.map((tz) => {
    let offset;
    inZone(tz, () => {
      offset = new Date(2026, 0, 1).getTimezoneOffset();
    });
    return offset;
  });
  assert.deepEqual(offsets, [0, 480]);
});

for (const tz of ZONES) {
  test(`Bangkok today at 00:30 is the new day (${tz})`, () =>
    inZone(tz, () => {
      assert.equal(bangkokToday(new Date("2026-11-09T17:30:00Z")), "2026-11-10");
      assert.equal(bangkokToday(new Date("2026-11-10T16:59:59Z")), "2026-11-10");
      assert.equal(bangkokToday(new Date("2026-11-10T17:00:00Z")), "2026-11-11");
      assert.deepEqual(bangkokYearMonth(new Date("2026-09-30T17:00:00Z")), { year: 2026, month: 9 });
    }));

  test(`calendar math ignores the machine zone (${tz})`, () =>
    inZone(tz, () => {
      assert.equal(parseThaiDate("10/03/2569"), "2026-03-10"); // US DST starts 8 Mar 2026
      assert.equal(isWeekend("2026-11-01"), true); // Sunday
      assert.equal(monthCells(2026, 10)[0], "2026-11-01"); // a Sunday opens the grid
      assert.deepEqual(monthCells(2026, 11).slice(0, 3), [null, null, "2026-12-01"]); // a Tuesday
      assert.equal(monthCells(2026, 10).filter(Boolean).length, 30);
      assert.equal(parseMppDate("27/12/2569"), "2026-12-27");
      assert.equal(formatMppDate("2026-11-10"), "10/11/2569");
      assert.equal(fiscalYear("2026-10-01"), 2027);
    }));

  test(`a Thai stamp shows Bangkok's wall clock (${tz})`, () =>
    inZone(tz, () => {
      const stamp = thaiStamp("2026-11-09T17:30:00.000Z");
      assert.match(stamp, /10/);
      assert.match(stamp, /00:30/);
    }));
}

// Samoa skipped 30 Dec 2011 entirely, so a local-zone Date for that day rolls into the 31st.
test("calendar math keeps a day the machine zone skipped (Pacific/Apia)", () =>
  inZone("Pacific/Apia", () => {
    assert.equal(parseThaiDate("30/12/2554"), "2011-12-30");
    assert.equal(parseMppDate("30/12/2554"), "2011-12-30");
    assert.equal(isWeekend("2011-12-30"), false); // Friday
    assert.equal(monthCells(2011, 11).filter(Boolean).length, 31);
  }));

test("fiscal years run October to September", () => {
  assert.equal(fiscalYearBE("2026-10-01"), 2570);
  assert.equal(fiscalYearBE("2026-09-30"), 2569);
  assert.deepEqual(fiscalYearRange(2570), { start: "2026-10-01", end: "2027-09-30" });
});
