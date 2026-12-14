// ABOUTME: Unit tests for one auto sync run: list, weekend step, detail reads, then the two plans.
// ABOUTME: Uses a fake relay that keeps its holiday rows, so a re-read after an add sees the add.
import test from "node:test";
import assert from "node:assert/strict";
import { prepareSync } from "../../js/domain/mpp-autosync.js";

const NOW = "2026-12-14T03:00:00.000Z";
const TODAY = "2026-12-14";
const DEC_WEEKENDS = ["2026-12-05", "2026-12-06", "2026-12-12", "2026-12-13", "2026-12-19", "2026-12-20", "2026-12-26", "2026-12-27"];

const toBe = (iso) => `${iso.slice(8)}/${iso.slice(5, 7)}/${Number(iso.slice(0, 4)) + 543}`;
const holidayRow = (iso, id) => ({ id, holidayDate: toBe(iso), detail: "วันหยุด" });
const listRow = (id) => ({ id, title: `แถว ${id}`, dateText: "5 พ.ย. 2569" });

function fakeRelay({ missions = [], courses = [], holidays = [], failList = false, failAdd = new Set() } = {}) {
  const log = [];
  const held = [...holidays];
  return {
    log,
    async listMissions({ type, page }) {
      if (failList) throw new Error("relay request failed with status 502");
      const rows = type === 4 && page === 1 ? missions : [];
      return { count: type === 4 ? missions.length : 0, rows };
    },
    async missionDetail({ id }) {
      log.push(["detail", id]);
      return { status: "success", title: `ชื่อ ${id}`, values: { date_work: "05/11/2569", time_b: "08:30:00", time_e: "12:00:00" }, attachments: [] };
    },
    async listDevelopment({ page }) {
      return { count: courses.length, rows: page === 1 ? courses : [] };
    },
    async developmentForm({ id }) {
      log.push(["form", id]);
      return { status: "not_found" };
    },
    async listHolidays({ yr }) {
      log.push(["listHolidays", yr]);
      return { rows: held.filter((row) => row.holidayDate.endsWith(String(Number(yr) + 543))) };
    },
    async addHoliday({ date, detail }) {
      log.push(["add", date, detail]);
      if (failAdd.has(date)) throw new Error("relay request failed with status 500");
      held.push(holidayRow(date, `new-${date}`));
      return { status: "success", id: `new-${date}` };
    },
    async deleteHoliday({ id }) {
      log.push(["delete", id]);
      const index = held.findIndex((row) => row.id === id);
      if (index >= 0) held.splice(index, 1);
      return { status: "success" };
    },
  };
}

const boundTask = (id, listSignature) => ({
  id: `t-${id}`, date: "2026-11-05", slot: "MORNING", timeStart: "08:30", timeEnd: "12:00", project: `แถว ${id}`,
  mpp: { kind: "mission", type: 4, mppId: id, status: "sent", values: {}, ...(listSignature ? { listRow: listSignature } : {}) },
});
const sync = (over) =>
  prepareSync({ relay: fakeRelay(), tasks: [], holidays: new Map(), workdays: new Set(), mode: "full", today: TODAY, now: NOW, ...over });
const calls = (relay, name) => relay.log.filter(([call]) => call === name);

test("light run reads details only for changed rows", async () => {
  const relay = fakeRelay({ missions: [listRow("a"), listRow("b")], holidays: DEC_WEEKENDS.map((iso) => holidayRow(iso, `h-${iso}`)) });
  const signature = { title: "แถว a", dateText: "5 พ.ย. 2569" };
  const tasks = [boundTask("a", signature), boundTask("b", { ...signature, title: "ชื่อเก่า" })];
  const { plan } = await sync({ relay, tasks, mode: "light" });
  assert.deepEqual(calls(relay, "detail"), [["detail", "b"]]);
  assert.deepEqual(plan.deletes, []);
  assert.deepEqual(plan.writes.map((write) => write.id), ["t-b"]);
});

test("full run reads every detail", async () => {
  const relay = fakeRelay({ missions: [listRow("a"), listRow("b")], holidays: DEC_WEEKENDS.map((iso) => holidayRow(iso, `h-${iso}`)) });
  const signature = { title: "แถว a", dateText: "5 พ.ย. 2569" };
  await sync({ relay, tasks: [boundTask("a", signature)], mode: "full" });
  assert.deepEqual(calls(relay, "detail"), [["detail", "a"], ["detail", "b"]]);
});

test("adds missing weekends through the relay and re-reads holidays before planning", async () => {
  const relay = fakeRelay({ holidays: [holidayRow("2026-12-05", "h5"), holidayRow("2026-12-06", "h6")] });
  const { holidayPlan, weekend } = await sync({ relay });
  assert.deepEqual(calls(relay, "add").map(([, date, detail]) => [date, detail]), DEC_WEEKENDS.slice(2).map((iso) => [iso, "วันหยุด"]));
  assert.deepEqual(holidayPlan.writes.map((write) => write.iso).sort(), DEC_WEEKENDS);
  assert.deepEqual(weekend, { added: 6, removed: 0, failed: [] });
  const lastAdd = relay.log.map(([call]) => call).lastIndexOf("add");
  assert.equal(relay.log.slice(lastAdd).some(([call]) => call === "listHolidays"), true);
});

test("removes a workday weekend holiday from MPP", async () => {
  const relay = fakeRelay({ holidays: DEC_WEEKENDS.map((iso) => holidayRow(iso, `h-${iso}`)) });
  const { holidayPlan, weekend } = await sync({ relay, workdays: new Set(["2026-12-12"]) });
  assert.deepEqual(calls(relay, "delete"), [["delete", "h-2026-12-12"]]);
  assert.equal(weekend.removed, 1);
  assert.equal(holidayPlan.writes.some((write) => write.iso === "2026-12-12"), false);
});

test("a failed addHoliday is recorded and the run continues", async () => {
  const relay = fakeRelay({ failAdd: new Set(["2026-12-12"]) });
  const { weekend } = await sync({ relay });
  assert.deepEqual(weekend.failed, ["2026-12-12"]);
  assert.equal(weekend.added, 7);
  assert.equal(calls(relay, "add").length, 8);
});

test("a failed list read rejects before any addHoliday call", async () => {
  const relay = fakeRelay({ failList: true });
  await assert.rejects(sync({ relay }), /502/);
  assert.deepEqual(calls(relay, "add"), []);
  assert.deepEqual(calls(relay, "delete"), []);
});
