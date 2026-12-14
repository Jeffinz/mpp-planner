// ABOUTME: Unit tests for the fiscal-year import: slots from MPP times, matching, deletes, collection.
// ABOUTME: Records and tasks are synthetic or read from de-identified fixtures; no live MPP call.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  collectMppHolidays, collectMppRecords, hhmm, lastImportedAt, listMppRows, planImport, readMppRecords, rowsToRead, slotForTimes,
  taskFieldsFromRecord,
} from "../../js/domain/mpp-import.js";
import { parseEditForm } from "../../cloudflare/mpp-relay/src/edit-page.js";

const NOW = "2026-12-13T03:00:00.000Z";
const LATER = "2026-12-14T03:00:00.000Z";
const MAYBE_AT_MPP = "อาจมีอยู่ใน MPP ให้ตรวจ";

// Every value a type 4 mission needs besides its schedule and title.
const FULL_TYPE4 = {
  province_id: "94",
  district_id: "9401",
  tambon_id: "940101",
  mcode: "94010101",
  spvr_name: "ผู้รับรอง ทดสอบ",
  spvr_pstn: "ตำแหน่งทดสอบ",
  type_org_id: "1",
  obj_prjct: "วัตถุประสงค์",
  msn_vlntr: "ภารกิจ",
  rslt_act: "ผล",
  num_prtcpnt: "10",
  yr_bg: "2027",
};

const rec = (over = {}) => ({
  kind: "mission",
  type: 4,
  mppId: "m1",
  title: "ประชุม",
  dateText: "5 พ.ย. 2569",
  values: { prjct_name: "ประชุม", date_work: "05/11/2569", time_b: "13:00:00", time_e: "16:30:00", ...FULL_TYPE4 },
  attachments: [],
  ...over,
});

const task = (over = {}) => ({
  id: "t1",
  date: "2026-11-05",
  slot: "AFTERNOON",
  timeStart: "13:00",
  timeEnd: "16:30",
  project: "ประชุม",
  ...over,
});

// A saved course as MPP's edit page reads it: every required field, dates in BE dd/mm/yyyy.
const COURSE_VALUES = {
  yr_bg: "2027",
  dev_name: "อบรมทดสอบ",
  time_b: "08:30:00",
  time_e: "16:30:00",
  agncy: "หน่วยงานทดสอบ",
  dev_type_id: "1",
  start_date: "03/11/2569",
  end_date: "05/11/2569",
  location: "สถานที่ทดสอบ",
  benefit: "ประโยชน์",
  spvr_name: "ผู้รับรอง ทดสอบ",
  spvr_pstn: "ตำแหน่งทดสอบ",
};

const course = (over = {}) => ({
  kind: "development",
  mppId: "c1",
  title: "อบรมทดสอบ",
  dateText: "3 พ.ย. 2569",
  values: COURSE_VALUES,
  attachments: [],
  ...over,
});

const courseTask = (over = {}) => ({
  id: "k1",
  date: "2026-11-03",
  endDate: "2026-11-05",
  slot: "FULL_DAY",
  timeStart: "08:30",
  timeEnd: "16:30",
  project: "อบรมทดสอบ",
  mpp: { kind: "development", mppId: "c1", status: "sent", values: COURSE_VALUES },
  ...over,
});

const pick = (object, keys) => Object.fromEntries(keys.map((key) => [key, object[key]]));

test("slotForTimes follows the standard ranges, then noon", () => {
  assert.equal(slotForTimes("08:30", "12:00"), "MORNING");
  assert.equal(slotForTimes("13:00", "16:30"), "AFTERNOON");
  assert.equal(slotForTimes("08:30", "16:30"), "FULL_DAY");
  assert.equal(slotForTimes("10:00", "14:00"), "FULL_DAY");
  assert.equal(slotForTimes("07:00", "11:00"), "MORNING");
  assert.equal(slotForTimes("12:30", "15:00"), "AFTERNOON");
});

test("hhmm keeps hours and minutes of MPP's HH:mm:ss, and refuses anything else", () => {
  assert.equal(hhmm("13:00:00"), "13:00");
  assert.equal(hhmm("08:30"), "08:30");
  assert.equal(hhmm(""), "");
  assert.equal(hhmm(undefined), "");
  assert.equal(hhmm("8.30"), "");
});

test("task fields come from the edit page's date and times, else the list date", () => {
  assert.deepEqual(taskFieldsFromRecord(rec()), {
    date: "2026-11-05", timeStart: "13:00", timeEnd: "16:30", slot: "AFTERNOON", project: "ประชุม",
  });
  const listDate = rec({ values: { ...rec().values, date_work: "" } });
  assert.equal(taskFieldsFromRecord(listDate).date, "2026-11-05");
  assert.equal(taskFieldsFromRecord(rec({ dateText: "", values: { ...rec().values, date_work: "?" } })), null);
  assert.equal(taskFieldsFromRecord(rec({ values: { ...rec().values, time_e: "" } })), null);
});

test("a new MPP record becomes a sent task", () => {
  const { writes, summary } = planImport({ tasks: [], records: [rec()], beYear: 2570, now: NOW });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, null);
  assert.deepEqual(pick(writes[0].data, ["date", "timeStart", "timeEnd", "slot", "project"]),
    { date: "2026-11-05", timeStart: "13:00", timeEnd: "16:30", slot: "AFTERNOON", project: "ประชุม" });
  assert.deepEqual(writes[0].data.mpp, {
    kind: "mission", type: 4, mppId: "m1", values: rec().values, attachments: [], status: "sent", lastImportedAt: NOW,
  });
  assert.deepEqual(summary, { found: 1, updated: 0, created: 1, deleted: 0, needsCheck: 0, skipped: 0 });
});

test("a record's file URLs become the task's attachments", () => {
  const url = "https://mpp.example.test/files/mission4/a.jpg";
  const { writes } = planImport({ tasks: [], records: [rec({ attachments: [url] })], beYear: 2570, now: NOW });
  assert.deepEqual(writes[0].data.mpp.attachments, [{ kind: "image", name: "a.jpg", url }]);
});

test("MPP wins for a task bound by id and legacy fields survive", () => {
  const bound = task({
    id: "t9",
    date: "2026-11-04",
    project: "ชื่อเก่า",
    images: ["legacy.jpg"],
    approverName: "เดิม",
    mpp: { kind: "mission", type: 4, mppId: "m1", status: "needs_check", message: "เก่า", values: { prjct_name: "ชื่อเก่า", latitude: "1" }, sentAt: "2026-11-01T00:00:00.000Z" },
  });
  const { writes, summary } = planImport({ tasks: [bound], records: [rec()], beYear: 2570, now: NOW });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, "t9");
  const data = writes[0].data;
  assert.equal(data.id, "t9");
  assert.deepEqual(data.images, ["legacy.jpg"]);
  assert.equal(data.approverName, "เดิม");
  assert.equal(data.date, "2026-11-05");
  assert.equal(data.project, "ประชุม");
  assert.deepEqual(data.mpp.values, rec().values);
  assert.equal(data.mpp.status, "sent");
  assert.equal(Object.hasOwn(data.mpp, "message"), false);
  assert.equal(data.mpp.sentAt, "2026-11-01T00:00:00.000Z");
  assert.equal(data.mpp.lastImportedAt, NOW);
  assert.deepEqual(summary, { found: 1, updated: 1, created: 0, deleted: 0, needsCheck: 0, skipped: 0 });
});

test("a round-1 task is bound by exact title, date and type", () => {
  const roundOne = task({ mpp: { type: 4, status: "sent", values: {} } });
  const { writes, summary } = planImport({ tasks: [roundOne], records: [rec()], beYear: 2570, now: NOW });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, "t1");
  assert.equal(writes[0].data.mpp.mppId, "m1");
  assert.equal(writes[0].data.mpp.status, "sent");
  assert.equal(summary.updated, 1);
  assert.equal(summary.created, 0);
});

test("a round-1 needs_check or stale sending task is a candidate too", () => {
  for (const status of ["needs_check", "sending"]) {
    const roundOne = task({ mpp: { type: 4, status, values: {} } });
    const { writes } = planImport({ tasks: [roundOne], records: [rec()], beYear: 2570, now: NOW });
    assert.equal(writes.length, 1, status);
    assert.equal(writes[0].data.mpp.mppId, "m1", status);
  }
});

test("a near match binds nothing: another title, date or type creates the record and flags the task", () => {
  for (const over of [{ project: "ประชุม " }, { date: "2026-11-06" }, { mpp: { type: 2, status: "sent", values: {} } }]) {
    const roundOne = task({ mpp: { type: 4, status: "sent", values: {} }, ...over });
    const { writes, summary } = planImport({ tasks: [roundOne], records: [rec()], beYear: 2570, now: NOW });
    const flagged = writes.find((write) => write.id === "t1");
    assert.equal(flagged.data.mpp.status, "needs_check", JSON.stringify(over));
    assert.equal(flagged.data.mpp.message, MAYBE_AT_MPP);
    assert.equal(flagged.data.mpp.mppId, undefined);
    assert.equal(summary.created, 1);
  }
});

test("two MPP twins and one round-1 task bind nothing and create nothing", () => {
  const roundOne = task({ mpp: { type: 4, status: "sent", values: {} } });
  const twins = [rec({ mppId: "m1" }), rec({ mppId: "m2" })];
  const { writes, summary } = planImport({ tasks: [roundOne], records: twins, beYear: 2570, now: NOW });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, "t1");
  assert.equal(writes[0].data.mpp.status, "needs_check");
  assert.equal(writes[0].data.mpp.message, MAYBE_AT_MPP);
  assert.equal(writes[0].data.mpp.mppId, undefined);
  assert.equal(summary.created, 0);
  assert.equal(summary.needsCheck, 1);
});

test("one MPP record and two round-1 twins bind nothing and create nothing", () => {
  const twins = [
    task({ id: "a", mpp: { type: 4, status: "sent", values: {} } }),
    task({ id: "b", mpp: { type: 4, status: "needs_check", values: {} } }),
  ];
  const { writes, summary } = planImport({ tasks: twins, records: [rec()], beYear: 2570, now: NOW });
  assert.deepEqual(writes.map((write) => write.id).sort(), ["a", "b"]);
  assert.ok(writes.every((write) => write.data.mpp.status === "needs_check" && !write.data.mpp.mppId));
  assert.equal(summary.created, 0);
});

test("planner-only tasks and failed sends are never touched, even with the same title and date", () => {
  const plannerOnly = task({ id: "p" });
  const failed = task({ id: "f", mpp: { type: 4, status: "error", message: "ล่ม", values: {} } });
  const { writes, summary } = planImport({ tasks: [plannerOnly, failed], records: [rec()], beYear: 2570, now: NOW });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, null);
  assert.equal(summary.created, 1);
});

test("a round-1 task of another fiscal year is not flagged", () => {
  const older = task({ date: "2026-09-20", mpp: { type: 4, status: "sent", values: {} } });
  const { writes } = planImport({ tasks: [older], records: [], beYear: 2570, now: NOW });
  assert.deepEqual(writes, []);
});

const boundTask = (over = {}) =>
  task({ id: "t1", mpp: { kind: "mission", type: 4, mppId: "m1", status: "sent", values: {} }, ...over });

test("planImport deletes a bound task of the year that MPP no longer lists", () => {
  const lost = boundTask({ id: "t1", date: "2026-11-20", mpp: { kind: "mission", type: 4, mppId: "gone", status: "sent", values: {} } });
  const kept = boundTask({ id: "t2" });
  const { writes, deletes, summary } = planImport({ tasks: [lost, kept], records: [rec()], beYear: 2570, now: NOW });
  assert.deepEqual(deletes, ["t1"]);
  assert.deepEqual(writes.map((write) => write.id), ["t2"]);
  assert.equal(summary.deleted, 1);
  assert.equal(Object.hasOwn(summary, "missing"), false);
});

test("planImport keeps a bound task of another fiscal year", () => {
  const older = boundTask({ id: "older", date: "2026-09-20", mpp: { kind: "mission", type: 4, mppId: "old", status: "sent", values: {} } });
  const { writes, deletes } = planImport({ tasks: [older], records: [rec()], beYear: 2570, now: NOW });
  assert.deepEqual(deletes, []);
  assert.equal(writes.some((write) => write.id === "older"), false);
});

test("planImport deletes a bound course that MPP no longer lists", () => {
  const { writes, deletes, summary } = planImport({ tasks: [courseTask()], records: [rec()], beYear: 2570, now: NOW });
  assert.deepEqual(deletes, ["k1"]);
  assert.equal(summary.deleted, 1);
  assert.equal(writes.some((write) => write.id === "k1"), false);
});

test("planImport leaves a sending task alone", () => {
  const sending = boundTask({ id: "s", mpp: { kind: "mission", type: 4, mppId: "m1", status: "sending", values: {} } });
  const gone = boundTask({ id: "g", mpp: { kind: "mission", type: 4, mppId: "gone", status: "sending", values: {} } });
  const absent = planImport({ tasks: [gone, boundTask({ id: "other", mpp: { kind: "mission", type: 4, mppId: "m2", status: "sent", values: {} } })], records: [rec({ mppId: "m2" })], beYear: 2570, now: NOW });
  assert.deepEqual(absent.deletes, []);
  assert.equal(absent.writes.some((write) => write.id === "g"), false);
  const present = planImport({ tasks: [sending], records: [rec()], beYear: 2570, now: NOW });
  assert.deepEqual(present.writes, []);
  assert.deepEqual(present.deletes, []);
});

test("planImport throws when MPP lists nothing and bound tasks exist", () => {
  assert.throws(() => planImport({ tasks: [boundTask()], records: [], beYear: 2570, now: NOW }), /MPP listed no rows/);
  assert.throws(() => planImport({ tasks: [boundTask()], records: [], listed: [], beYear: 2570, now: NOW }), /MPP listed no rows/);
});

test("planImport does not throw for an empty planner, or when the only bound task is of another year", () => {
  const empty = planImport({ tasks: [], records: [], beYear: 2570, now: NOW });
  assert.deepEqual(empty.deletes, []);
  const older = boundTask({ date: "2026-09-20" });
  assert.deepEqual(planImport({ tasks: [older], records: [], beYear: 2570, now: NOW }).deletes, []);
});

test("planImport with listed keeps a bound task that is listed but not in records", () => {
  const { writes, deletes } = planImport({
    tasks: [boundTask()], records: [], listed: [{ kind: "mission", mppId: "m1" }], beYear: 2570, now: NOW,
  });
  assert.deepEqual(writes, []);
  assert.deepEqual(deletes, []);
});

test("planImport with listed deletes a bound task that the full list lacks", () => {
  const { deletes } = planImport({
    tasks: [boundTask()], records: [], listed: [{ kind: "mission", mppId: "other" }], beYear: 2570, now: NOW,
  });
  assert.deepEqual(deletes, ["t1"]);
});

test("planImport stores the list signature", () => {
  const record = rec({ listTitle: "ชื่อในรายการ", dateText: "24 พ.ย. 2569" });
  const { writes } = planImport({ tasks: [], records: [record], beYear: 2570, now: NOW });
  assert.deepEqual(writes[0].data.mpp.listRow, { title: "ชื่อในรายการ", dateText: "24 พ.ย. 2569" });
});

test("a task MPP holds again after an old missing mark is sent", () => {
  const back = task({ id: "b", mpp: { kind: "mission", type: 4, mppId: "m1", status: "missing", values: {} } });
  const { writes } = planImport({ tasks: [back], records: [rec()], beYear: 2570, now: NOW });
  assert.deepEqual(writes.map((write) => write.id), ["b"]);
  assert.equal(writes[0].data.mpp.status, "sent");
});

test("a skipped record still proves its mission exists, so its bound task is not missing", () => {
  const bound = task({ mpp: { kind: "mission", type: 4, mppId: "m1", status: "sent", values: {} } });
  const unreadable = rec({ dateText: "", values: { ...rec().values, date_work: "" } });
  const { writes, summary } = planImport({ tasks: [bound], records: [unreadable], beYear: 2570, now: NOW });
  assert.deepEqual(writes, []);
  assert.deepEqual(summary, { found: 1, updated: 0, created: 0, deleted: 0, needsCheck: 0, skipped: 1 });
});

test("an incomplete MPP record is imported as needs_check", () => {
  const values = { ...rec().values };
  delete values.obj_prjct;
  delete values.spvr_name;
  const { writes, summary } = planImport({ tasks: [], records: [rec({ values })], beYear: 2570, now: NOW });
  assert.equal(writes[0].data.mpp.status, "needs_check");
  assert.equal(writes[0].data.mpp.message, "ข้อมูลจาก MPP ไม่ครบ: ชื่อผู้รับรอง, วัตถุประสงค์");
  assert.equal(summary.created, 1);
  assert.equal(summary.needsCheck, 1);
});

test("a real type 4 edit page imports complete, as a sent task", () => {
  const html = readFileSync(new URL("../fixtures/mpp/mission4-edit.html", import.meta.url), "utf8");
  const { values } = parseEditForm(html);
  const record = { kind: "mission", type: 4, mppId: "TEST-4=", title: values.prjct_name, dateText: "", values, attachments: [] };
  const { writes } = planImport({ tasks: [], records: [record], beYear: 2570, now: NOW });
  assert.equal(writes[0].data.mpp.message, undefined);
  assert.equal(writes[0].data.mpp.status, "sent");
  assert.deepEqual(pick(writes[0].data, ["date", "timeStart", "timeEnd", "slot"]),
    { date: "2026-11-23", timeStart: "13:00", timeEnd: "16:30", slot: "AFTERNOON" });
});

test("an unreadable date is skipped and counted", () => {
  const unreadable = rec({ dateText: "ไม่ระบุ", values: { ...rec().values, date_work: "" } });
  const { writes, summary } = planImport({ tasks: [], records: [unreadable, rec({ mppId: "m2" })], beYear: 2570, now: NOW });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data.mpp.mppId, "m2");
  assert.equal(summary.skipped, 1);
  assert.equal(summary.found, 2);
});

test("planning twice gives the same writes apart from lastImportedAt", () => {
  const tasks = [
    task({ id: "r1", mpp: { type: 4, status: "sent", values: {} } }),
    task({ id: "lost", date: "2026-11-20", mpp: { kind: "mission", type: 4, mppId: "gone", status: "sent", values: {} } }),
    task({ id: "tie", project: "แฝด", mpp: { type: 4, status: "sent", values: {} } }),
  ];
  const records = [rec(), rec({ mppId: "m2", title: "ใหม่", values: { ...rec().values, prjct_name: "ใหม่" } }),
    rec({ mppId: "t1", title: "แฝด" }), rec({ mppId: "t2", title: "แฝด" })];
  const first = planImport({ tasks, records, beYear: 2570, now: NOW });
  // Apply the first run as the app would: creates get ids, every write replaces its doc.
  const stored = new Map(tasks.map((t) => [t.id, t]));
  first.writes.forEach((write, index) => {
    const id = write.id ?? `new-${index}`;
    stored.set(id, { ...write.data, id });
  });
  for (const id of first.deletes) stored.delete(id);
  const second = planImport({ tasks: [...stored.values()], records, beYear: 2570, now: LATER });
  assert.equal(second.summary.created, 0);
  assert.equal(second.summary.deleted, 0);
  for (const write of second.writes) {
    const before = stored.get(write.id);
    const strip = (data) => ({ ...data, mpp: { ...data.mpp, lastImportedAt: undefined } });
    assert.deepEqual(strip(write.data), strip(before), write.id);
  }
});

// A relay whose lists answer `lists[type]` (an array of pages of rows, `count` = all rows) and
// whose details answer from `details`; `failOn` makes the nth detail call throw.
function fakeRelay({ lists = {}, details = {}, failOn = 0, counts = {}, courses = [], courseDetails = {} } = {}) {
  const calls = { list: [], detail: [], courseList: [], courseForm: [] };
  return {
    calls,
    async listDevelopment({ yr, page }) {
      calls.courseList.push({ yr, page });
      return { count: courses.flat().length, rows: courses[page - 1] ?? [] };
    },
    async developmentForm({ id }) {
      calls.courseForm.push({ id });
      return courseDetails[id] ?? { status: "success", values: COURSE_VALUES, attachments: [] };
    },
    async listMissions({ type, yr, page }) {
      calls.list.push({ type, yr, page });
      const pages = lists[type] ?? [];
      const count = Object.hasOwn(counts, type) ? counts[type] : pages.flat().length;
      return { count, rows: pages[page - 1] ?? [] };
    },
    async missionDetail({ type, id }) {
      calls.detail.push({ type, id });
      if (calls.detail.length === failOn) throw new Error("relay request failed with status 502");
      return details[id] ?? { status: "success", title: `ชื่อ ${id}`, values: { date_work: "05/11/2569" }, attachments: [] };
    },
  };
}

const row = (id) => ({ id, title: `แถว ${id}`, dateText: "5 พ.ย. 2569" });

test("collect reads every page until the count, for each type, with the CE year", async () => {
  const relay = fakeRelay({ lists: { 4: [[row("a"), row("b")], [row("c")]], 6: [[row("d")]] } });
  const records = await collectMppRecords({ relay, beYear: 2570 });
  assert.deepEqual(records.map((record) => [record.type, record.mppId]), [[4, "a"], [4, "b"], [4, "c"], [6, "d"]]);
  assert.ok(relay.calls.list.every((call) => call.yr === 2027));
  assert.deepEqual(relay.calls.list.filter((call) => call.type === 4).map((call) => call.page), [1, 2]);
  assert.deepEqual(relay.calls.list.map((call) => call.type), [1, 2, 3, 4, 4, 5, 6]);
  assert.deepEqual(records[0], {
    kind: "mission", type: 4, mppId: "a", title: "ชื่อ a", listTitle: "แถว a", dateText: "5 พ.ย. 2569",
    values: { date_work: "05/11/2569" }, attachments: [],
  });
});

test("collect stops at an empty page", async () => {
  const relay = fakeRelay({ lists: { 2: [[row("a")]] }, counts: { 2: null } });
  const records = await collectMppRecords({ relay, beYear: 2570 });
  assert.equal(records.length, 1);
  assert.deepEqual(relay.calls.list.filter((call) => call.type === 2).map((call) => call.page), [1, 2]);
});

test("collect fails when MPP lists fewer rows than its count, so nothing is marked missing", async () => {
  const relay = fakeRelay({ lists: { 4: [[row("a")]] }, counts: { 4: 3 } });
  await assert.rejects(() => collectMppRecords({ relay, beYear: 2570 }), /1 of 3/);
});

test("collect fails on a list row without an id", async () => {
  const relay = fakeRelay({ lists: { 4: [[row(null)]] } });
  await assert.rejects(() => collectMppRecords({ relay, beYear: 2570 }), /without an id/);
});

test("collect skips a mission deleted between the list and its detail", async () => {
  const relay = fakeRelay({ lists: { 4: [[row("a"), row("gone")]] }, details: { gone: { status: "not_found" } } });
  const records = await collectMppRecords({ relay, beYear: 2570 });
  assert.deepEqual(records.map((record) => record.mppId), ["a"]);
});

test("a relay failure on the third detail rejects the whole collection", async () => {
  const relay = fakeRelay({ lists: { 4: [[row("a"), row("b"), row("c"), row("d")]] }, failOn: 3 });
  await assert.rejects(() => collectMppRecords({ relay, beYear: 2570 }), /502/);
  assert.equal(relay.calls.detail.length, 3);
});

test("collect reports progress after every detail", async () => {
  const relay = fakeRelay({ lists: { 1: [[row("a")]], 4: [[row("b"), row("c")]] } });
  const progress = [];
  await collectMppRecords({ relay, beYear: 2570, onProgress: (step) => progress.push(step) });
  assert.deepEqual(progress, [
    { type: 1, done: 1, total: 1 },
    { type: 4, done: 1, total: 2 },
    { type: 4, done: 2, total: 2 },
  ]);
});

test("collectMppHolidays reads both CE years of the fiscal year and each row once", async () => {
  const asked = [];
  const relay = {
    async listHolidays({ yr }) {
      asked.push(yr);
      return { rows: [{ id: `${yr}-a`, holidayDate: "01/01/2570" }, { id: "shared", holidayDate: "05/12/2569" }] };
    },
  };
  const rows = await collectMppHolidays({ relay, beYear: 2570 });
  assert.deepEqual(asked, ["2026", "2027"]);
  assert.deepEqual(rows.map((row) => row.id), ["2026-a", "shared", "2027-a"]);
});

test("collectMppHolidays rejects when the relay fails, so nothing is planned", async () => {
  const relay = { async listHolidays() { throw new Error("relay request failed with status 502"); } };
  await assert.rejects(() => collectMppHolidays({ relay, beYear: 2570 }), /502/);
});

test("course task fields read MPP's start and end dates, times and name; an end date only when after the start", () => {
  assert.deepEqual(taskFieldsFromRecord(course()), {
    date: "2026-11-03", endDate: "2026-11-05", timeStart: "08:30", timeEnd: "16:30", slot: "FULL_DAY", project: "อบรมทดสอบ",
  });
  const oneDay = course({ values: { ...COURSE_VALUES, end_date: "03/11/2569" } });
  assert.equal(Object.hasOwn(taskFieldsFromRecord(oneDay), "endDate"), false);
  assert.equal(taskFieldsFromRecord(course({ values: { ...COURSE_VALUES, start_date: "" }, dateText: "" })), null);
});

test("a new MPP course becomes a sent band with an end date and no type", () => {
  const { writes, summary } = planImport({ tasks: [], records: [course()], beYear: 2570, now: NOW });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, null);
  assert.equal(writes[0].data.endDate, "2026-11-05");
  assert.deepEqual(writes[0].data.mpp, {
    kind: "development", mppId: "c1", values: COURSE_VALUES, attachments: [], status: "sent", lastImportedAt: NOW,
  });
  assert.deepEqual(summary, { found: 1, updated: 0, created: 1, deleted: 0, needsCheck: 0, skipped: 0 });
});

test("a course's files become cert and image attachments", () => {
  const urls = ["https://mpp.example.test/files/devslf_cert/a.pdf", "https://mpp.example.test/files/devslf_pic/b.jpg"];
  const { writes } = planImport({ tasks: [], records: [course({ attachments: urls })], beYear: 2570, now: NOW });
  assert.deepEqual(writes[0].data.mpp.attachments.map((file) => file.kind), ["cert", "image"]);
});

test("an incomplete course is imported as needs_check", () => {
  const values = { ...COURSE_VALUES, benefit: "" };
  const { writes, summary } = planImport({ tasks: [], records: [course({ values })], beYear: 2570, now: NOW });
  assert.equal(writes[0].data.mpp.status, "needs_check");
  assert.equal(writes[0].data.mpp.message, "ข้อมูลจาก MPP ไม่ครบ: ประโยชน์ที่ได้รับ");
  assert.equal(summary.needsCheck, 1);
});

test("a bound course's dates follow MPP, and a course MPP now holds for one day loses its end date", () => {
  const moved = course({ values: { ...COURSE_VALUES, start_date: "10/11/2569", end_date: "10/11/2569" } });
  const { writes, summary } = planImport({ tasks: [courseTask()], records: [moved], beYear: 2570, now: NOW });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, "k1");
  assert.equal(writes[0].data.date, "2026-11-10");
  assert.equal(Object.hasOwn(writes[0].data, "endDate"), false);
  assert.equal(summary.updated, 1);
});

test("importing a course the planner already holds keeps it a band", () => {
  const { writes } = planImport({ tasks: [courseTask()], records: [course()], beYear: 2570, now: NOW });
  assert.equal(writes[0].data.endDate, "2026-11-05");
  assert.equal(writes[0].data.mpp.kind, "development");
});

test("a mission and a course with the same MPP id are different records", () => {
  const sameId = course({ mppId: "m1" });
  const { writes, summary } = planImport({ tasks: [task({ mpp: { kind: "mission", type: 4, mppId: "m1", status: "sent", values: {} } })], records: [rec(), sameId], beYear: 2570, now: NOW });
  assert.equal(summary.updated, 1);
  assert.equal(summary.created, 1);
  assert.equal(writes.find((write) => write.id === null).data.mpp.kind, "development");
});

test("a course that looks like a round-1 task binds nothing", () => {
  const roundOne = task({ project: "อบรมทดสอบ", date: "2026-11-03", mpp: { type: 4, status: "sent", values: {} } });
  const { writes, summary } = planImport({ tasks: [roundOne], records: [course()], beYear: 2570, now: NOW });
  assert.equal(summary.created, 1);
  assert.equal(writes.find((write) => write.id === "t1").data.mpp.status, "needs_check");
});

test("collect reads the course list with the CE year and each course's form", async () => {
  const relay = fakeRelay({ courses: [[row("c1"), row("c2")], [row("c3")]] });
  const records = await collectMppRecords({ relay, beYear: 2570 });
  assert.deepEqual(records.map((record) => [record.kind, record.mppId]), [["development", "c1"], ["development", "c2"], ["development", "c3"]]);
  assert.deepEqual(relay.calls.courseList, [{ yr: 2027, page: 1 }, { yr: 2027, page: 2 }]);
  assert.deepEqual(records[0], {
    kind: "development", mppId: "c1", title: "แถว c1", listTitle: "แถว c1", dateText: "5 พ.ย. 2569", values: COURSE_VALUES, attachments: [],
  });
});

test("collect skips a course deleted between the list and its form", async () => {
  const relay = fakeRelay({ courses: [[row("c1"), row("gone")]], courseDetails: { gone: { status: "not_found" } } });
  const records = await collectMppRecords({ relay, beYear: 2570 });
  assert.deepEqual(records.map((record) => record.mppId), ["c1"]);
});

test("collect fails when MPP lists fewer courses than its count, so no course is marked missing", async () => {
  const relay = fakeRelay({ courses: [[row("c1")]] });
  relay.listDevelopment = async ({ page }) => ({ count: 3, rows: page === 1 ? [row("c1")] : [] });
  await assert.rejects(() => collectMppRecords({ relay, beYear: 2570 }), /1 of 3/);
});

test("collect reports a course's progress under the type 'development'", async () => {
  const relay = fakeRelay({ courses: [[row("c1")]] });
  const progress = [];
  await collectMppRecords({ relay, beYear: 2570, onProgress: (step) => progress.push(step) });
  assert.deepEqual(progress, [{ type: "development", done: 1, total: 1 }]);
});

test("a sent course without an MPP id is bound by exact title and start date, not created twice", () => {
  const unbound = courseTask({ id: "u1", mpp: { kind: "development", status: "sent", values: {} } });
  const { writes, summary } = planImport({ tasks: [unbound], records: [course()], beYear: 2570, now: NOW });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, "u1");
  assert.equal(writes[0].data.mpp.mppId, "c1");
  assert.equal(writes[0].data.mpp.status, "sent");
  assert.equal(writes[0].data.endDate, "2026-11-05");
  assert.deepEqual(summary, { found: 1, updated: 1, created: 0, deleted: 0, needsCheck: 0, skipped: 0 });
});

test("two look-alike MPP courses and one unbound course bind nothing and create nothing", () => {
  const unbound = courseTask({ id: "u1", mpp: { kind: "development", status: "sent", values: {} } });
  const { writes, summary } = planImport({
    tasks: [unbound], records: [course(), course({ mppId: "c2" })], beYear: 2570, now: NOW,
  });
  assert.deepEqual(writes.map((write) => [write.id, write.data.mpp.status]), [["u1", "needs_check"]]);
  assert.equal(summary.created, 0);
});

test("a failed course create is never bound to an MPP course", () => {
  const failed = courseTask({ id: "f1", mpp: { kind: "development", status: "error", values: {} } });
  const { writes, summary } = planImport({ tasks: [failed], records: [course()], beYear: 2570, now: NOW });
  assert.deepEqual(writes.map((write) => write.id), [null]);
  assert.equal(summary.created, 1);
});

test("lastImportedAt is null for no tasks and for tasks never imported", () => {
  assert.equal(lastImportedAt([]), null);
  assert.equal(lastImportedAt([task(), task({ mpp: { status: "sent" } })]), null);
});

test("lastImportedAt is the newest import instant among tasks", () => {
  const tasks = [
    task({ mpp: { lastImportedAt: NOW } }),
    task({ mpp: { lastImportedAt: LATER } }),
    task(),
    task({ mpp: { lastImportedAt: "2026-12-01T03:00:00.000Z" } }),
  ];
  assert.equal(lastImportedAt(tasks), LATER);
});

test("lastImportedAt reads any docs, so imported holidays count too", () => {
  const docs = [task({ mpp: { lastImportedAt: NOW } }), { date: "2026-11-11", mpp: { lastImportedAt: LATER } }];
  assert.equal(lastImportedAt(docs), LATER);
});

const rowOf = (kind, id, over = {}) => ({ kind, ...(kind === "mission" ? { type: 4 } : {}), id, title: `แถว ${id}`, dateText: "5 พ.ย. 2569", ...over });
const boundTo = (kind, id, listRow) =>
  task({ id: `t-${id}`, mpp: { kind, type: 4, mppId: id, status: "sent", values: {}, ...(listRow ? { listRow } : {}) } });

test("rowsToRead skips a row whose list signature is unchanged", () => {
  const tasks = [boundTo("mission", "a", { title: "แถว a", dateText: "5 พ.ย. 2569" })];
  assert.deepEqual(rowsToRead({ rows: [rowOf("mission", "a")], tasks }), []);
});

test("rowsToRead reads a new row", () => {
  assert.deepEqual(rowsToRead({ rows: [rowOf("mission", "a")], tasks: [] }).map((r) => r.id), ["a"]);
});

test("rowsToRead reads a row whose title or date changed", () => {
  const signature = { title: "แถว a", dateText: "5 พ.ย. 2569" };
  const tasks = [boundTo("mission", "a", { ...signature, title: "ชื่อเก่า" }), boundTo("mission", "b", { ...signature, dateText: "6 พ.ย. 2569" })];
  const rows = [rowOf("mission", "a"), rowOf("mission", "b", { title: "แถว b" })];
  assert.deepEqual(rowsToRead({ rows, tasks }).map((r) => r.id), ["a", "b"]);
});

test("rowsToRead reads a bound task without listRow", () => {
  assert.deepEqual(rowsToRead({ rows: [rowOf("mission", "a")], tasks: [boundTo("mission", "a")] }).map((r) => r.id), ["a"]);
});

test("rowsToRead keeps a mission and a course with the same id apart", () => {
  const tasks = [boundTo("mission", "x", { title: "แถว x", dateText: "5 พ.ย. 2569" })];
  const rows = [rowOf("mission", "x"), rowOf("development", "x")];
  assert.deepEqual(rowsToRead({ rows, tasks }).map((r) => r.kind), ["development"]);
});

test("listMppRows makes no detail call", async () => {
  const relay = fakeRelay({ lists: { 1: [[row("a")]], 4: [[row("b")]] }, courses: [[row("c1")]] });
  const rows = await listMppRows({ relay, beYear: 2570 });
  assert.deepEqual(rows.map((r) => [r.kind, r.type, r.id, r.title]), [
    ["mission", 1, "a", "แถว a"], ["mission", 4, "b", "แถว b"], ["development", undefined, "c1", "แถว c1"],
  ]);
  assert.equal(rows[0].dateText, "5 พ.ย. 2569");
  assert.deepEqual([relay.calls.detail.length, relay.calls.courseForm.length], [0, 0]);
});

test("readMppRecords makes one detail call per given row only", async () => {
  const relay = fakeRelay();
  const progress = [];
  const rows = [rowOf("mission", "b"), rowOf("development", "c1")];
  const records = await readMppRecords({ relay, rows, onProgress: (step) => progress.push(step) });
  assert.deepEqual(relay.calls.detail, [{ type: 4, id: "b" }]);
  assert.deepEqual(relay.calls.courseForm, [{ id: "c1" }]);
  assert.deepEqual(records.map((r) => [r.kind, r.mppId, r.listTitle]), [["mission", "b", "แถว b"], ["development", "c1", "แถว c1"]]);
  assert.deepEqual(progress, [{ type: 4, done: 1, total: 1 }, { type: "development", done: 1, total: 1 }]);
});
