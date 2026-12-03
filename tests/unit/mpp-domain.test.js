// ABOUTME: Unit tests for turning the MPP sync dump into per-day calendar entries.
// ABOUTME: Fixtures are synthetic; no real names or live MPP calls.
import test from "node:test";
import assert from "node:assert/strict";
import { mppDayMap, parseMppDate } from "../../js/domain/mpp.js";

const DUMP = {
  generatedAt: "2026-12-03T16:39:11.475Z",
  year: 2570,
  apiYear: 2027,
  holidays: [
    { seq: 1, holidayDate: "27/12/2569", detail: "วันหยุด", id: "h1" },
    { seq: 2, holidayDate: "31/02/2569", detail: "วันผิด", id: "h2" },
  ],
  development: [
    { seq: 1, year: 2570, title: "อบรมทดสอบ", category: "อบรม", date: "24 พ.ย. 2569", id: "dv1" },
  ],
  missions: {
    mission1: [
      {
        seq: 1,
        year: 2570,
        workDate: "5 พ.ย. 2569",
        topic: "ทดสอบหัวข้อ",
        conflictType: "ประเภทความขัดแย้ง",
        status: "อยู่ระหว่างดำเนินการ",
        id: "m1",
      },
    ],
    mission5: [
      {
        seq: 1,
        year: 2570,
        workDate: "5 พ.ย. 2569",
        topic: "ทดสอบจิตอาสา",
        conflictType: "",
        status: "จบภารกิจ",
        id: "m5",
      },
    ],
  },
};

test("parseMppDate reads the mission list date", () => {
  assert.equal(parseMppDate("5 พ.ย. 2569"), "2026-11-05");
  assert.equal(parseMppDate("24 พ.ย. 2569 10:05:53"), "2026-11-24");
});

test("parseMppDate reads the holiday list date", () => {
  assert.equal(parseMppDate("27/12/2569"), "2026-12-27");
  assert.equal(parseMppDate("7/01/2570"), "2027-01-07");
});

test("parseMppDate rejects impossible or unknown dates", () => {
  assert.equal(parseMppDate("31/02/2569"), null);
  assert.equal(parseMppDate("5 ธ.ค. 69"), null);
  assert.equal(parseMppDate(""), null);
});

test("mppDayMap groups missions by day with their type", () => {
  const { missions } = mppDayMap(DUMP);
  const day = missions.get("2026-11-05");
  assert.equal(day.length, 2);
  assert.deepEqual(
    day.map((entry) => [entry.type, entry.topic, entry.status]),
    [
      [1, "ทดสอบหัวข้อ", "อยู่ระหว่างดำเนินการ"],
      [5, "ทดสอบจิตอาสา", "จบภารกิจ"],
    ],
  );
});

test("mppDayMap groups holidays and drops unparseable dates", () => {
  const { holidays } = mppDayMap(DUMP);
  assert.deepEqual(holidays.get("2026-12-27").map((entry) => entry.detail), ["วันหยุด"]);
  assert.equal(holidays.has("2026-02-31"), false);
});

test("mppDayMap groups self-development records by day", () => {
  const { development } = mppDayMap(DUMP);
  assert.deepEqual(development.get("2026-11-24"), [
    { title: "อบรมทดสอบ", category: "อบรม", id: "dv1" },
  ]);
});

test("mppDayMap tolerates a dump with no missions or holidays", () => {
  const empty = mppDayMap({});
  assert.equal(empty.missions.size, 0);
  assert.equal(empty.holidays.size, 0);
  assert.equal(empty.development.size, 0);
});
