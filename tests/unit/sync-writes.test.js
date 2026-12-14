// ABOUTME: Unit tests for the Firestore operations a sync run produces from its two plans.
// ABOUTME: Pure data in, pure data out; the app applies the operations in batches of 500.
import test from "node:test";
import assert from "node:assert/strict";
import { buildOperations } from "../../js/domain/sync-writes.js";
import { chunk } from "../../js/domain/chunk.js";

const plan = {
  writes: [{ id: "t1", data: { project: "เก่า" } }, { id: null, data: { project: "ใหม่" } }],
  deletes: ["t9"],
};
const holidayPlan = { writes: [{ iso: "2026-12-12", data: { date: "2026-12-12" } }], deletes: ["2026-12-13"] };

test("buildOperations orders task writes, task deletes, holiday writes, holiday deletes", () => {
  const operations = buildOperations({ plan, holidayPlan, newTaskId: () => "fresh" });
  assert.deepEqual(operations, [
    { kind: "set", collection: "tasks", id: "t1", data: { project: "เก่า", id: "t1" } },
    { kind: "set", collection: "tasks", id: "fresh", data: { project: "ใหม่", id: "fresh" } },
    { kind: "delete", collection: "tasks", id: "t9" },
    { kind: "set", collection: "holidays", id: "2026-12-12", data: { date: "2026-12-12" } },
    { kind: "delete", collection: "holidays", id: "2026-12-13" },
  ]);
});

test("501 operations split into batches of 500 and 1", () => {
  const many = { writes: Array.from({ length: 501 }, (_, i) => ({ id: `t${i}`, data: {} })), deletes: [] };
  const operations = buildOperations({ plan: many, holidayPlan: { writes: [], deletes: [] }, newTaskId: () => "x" });
  assert.deepEqual(chunk(operations, 500).map((group) => group.length), [500, 1]);
  assert.equal(new Set(operations.map((operation) => operation.id)).size, 501);
});
