// ABOUTME: Unit tests for the JSON backup the planner offers before its one-time wipe.
// ABOUTME: Pure data in, pure data out; the app turns the result into a download.
import test from "node:test";
import assert from "node:assert/strict";
import { backupFileName, buildBackup } from "../../js/domain/sync-backup.js";

const NOW = new Date("2026-12-14T03:00:00.000Z");

test("buildBackup sorts holidays and workdays and keeps every task field", () => {
  const tasks = [{ id: "t1", project: "งาน", images: ["a.jpg"], mpp: { status: "sent", values: { a: "1" } } }];
  const holidays = new Map([
    ["2026-12-31", { date: "2026-12-31", source: "planner" }],
    ["2026-11-11", { source: "mpp", mpp: { id: "h1=" } }],
  ]);
  const workdays = new Set(["2026-12-13", "2026-11-08"]);
  assert.deepEqual(buildBackup({ tasks, holidays, workdays, now: NOW }), {
    savedAt: "2026-12-14T03:00:00.000Z",
    tasks,
    holidays: [
      { date: "2026-11-11", source: "mpp", mpp: { id: "h1=" } },
      { date: "2026-12-31", source: "planner" },
    ],
    workdays: ["2026-11-08", "2026-12-13"],
  });
});

test("backupFileName uses Bangkok time", () => {
  assert.equal(backupFileName(NOW), "mpp-planner-backup-2026-12-14-1000.json");
  assert.equal(backupFileName(new Date("2026-12-14T17:30:00.000Z")), "mpp-planner-backup-2026-12-15-0030.json");
});
