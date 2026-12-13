// ABOUTME: Unit tests for the self-development course bands: which courses a month shows and how a range reads.
// ABOUTME: Pure domain checks for node --test; no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { courseBandsIn, courseRangeText, listedCourseDate } from "../../js/domain/development.js";

const course = (id, date, endDate) => ({
  id, date, ...(endDate ? { endDate } : {}), slot: "FULL_DAY", timeStart: "08:30", timeEnd: "16:30",
  project: `course ${id}`, mpp: { kind: "development" },
});

test("a course from 30 Nov to 2 Dec shows in both the November and the December view", () => {
  const tasks = [course("a", "2026-11-30", "2026-12-02")];
  assert.deepEqual(courseBandsIn(tasks, 2026, 10).map((t) => t.id), ["a"]);
  assert.deepEqual(courseBandsIn(tasks, 2026, 11).map((t) => t.id), ["a"]);
  assert.deepEqual(courseBandsIn(tasks, 2026, 9), []);
  assert.deepEqual(courseBandsIn(tasks, 2027, 0), []);
});

test("courseBandsIn skips one-day courses and missions, and sorts by start date", () => {
  const tasks = [
    course("late", "2026-11-20", "2026-11-22"),
    course("early", "2026-11-03", "2026-11-05"),
    course("one", "2026-11-10"),
    { id: "m", date: "2026-11-10", endDate: "2026-11-12", mpp: { type: 4 } },
  ];
  assert.deepEqual(courseBandsIn(tasks, 2026, 10).map((t) => t.id), ["early", "late"]);
});

test("courseRangeText names one month once, two months twice, two years in full", () => {
  assert.equal(courseRangeText("2026-11-03", "2026-11-05"), "3–5 พ.ย. 2569");
  assert.equal(courseRangeText("2026-11-30", "2026-12-02"), "30 พ.ย. – 2 ธ.ค. 2569");
  assert.equal(courseRangeText("2026-12-30", "2027-01-02"), "30 ธ.ค. 2569 – 2 ม.ค. 2570");
  assert.equal(courseRangeText("2026-11-10", "2026-11-10"), "10 พ.ย. 2569");
});

test("listedCourseDate matches the date MPP's list prints for a course's start", () => {
  const listed = listedCourseDate("24/11/2569");
  assert.equal(listed("24 พ.ย. 2569"), true);
  assert.equal(listed("25 พ.ย. 2569"), false);
  assert.equal(listed("4 พ.ย. 2569"), false);
  assert.equal(listed("24 พ.ย. 2569 - 26 พ.ย. 2569"), true);
  // A one-digit day may print with or without its zero.
  assert.equal(listedCourseDate("05/11/2569")("5 พ.ย. 2569"), true);
  assert.equal(listedCourseDate("05/11/2569")("05 พ.ย. 2569"), true);
  assert.equal(listedCourseDate("5/11/2569")("15 พ.ย. 2569"), false);
});

test("listedCourseDate has nothing to match for an unreadable date", () => {
  assert.equal(listedCourseDate(""), null);
  assert.equal(listedCourseDate(undefined), null);
  assert.equal(listedCourseDate("2026-11-24"), null);
});
