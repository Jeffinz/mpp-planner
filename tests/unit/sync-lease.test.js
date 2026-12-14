// ABOUTME: Unit tests for the sync lease that keeps two open pages from syncing at once.
// ABOUTME: Pure functions over the sync/state record; times are epoch milliseconds.
import test from "node:test";
import assert from "node:assert/strict";
import { claimLease, finishRecord, LEASE_MS, SYNC_INTERVAL_MS } from "../../js/domain/sync-lease.js";

const NOW = Date.parse("2026-12-14T03:00:00.000Z");

test("the intervals are 30 minutes and 5 minutes", () => {
  assert.equal(SYNC_INTERVAL_MS, 30 * 60 * 1000);
  assert.equal(LEASE_MS, 5 * 60 * 1000);
});

test("claimLease grants a free lease", () => {
  const { ok, next } = claimLease({ record: undefined, now: NOW, tabId: "a" });
  assert.equal(ok, true);
  assert.deepEqual(next, { leaseBy: "a", leaseUntil: NOW + LEASE_MS });
});

test("claimLease refuses while another tab holds it", () => {
  const record = { leaseBy: "a", leaseUntil: NOW + 1000, wipedAt: "w" };
  const { ok } = claimLease({ record, now: NOW, tabId: "b" });
  assert.equal(ok, false);
});

test("claimLease grants again after it expires and keeps the record's other fields", () => {
  const record = { leaseBy: "a", leaseUntil: NOW - 1, wipedAt: "w" };
  const { ok, next } = claimLease({ record, now: NOW, tabId: "b" });
  assert.equal(ok, true);
  assert.deepEqual(next, { wipedAt: "w", leaseBy: "b", leaseUntil: NOW + LEASE_MS });
});

test("claimLease lets the same tab renew", () => {
  const record = { leaseBy: "a", leaseUntil: NOW + 1000 };
  assert.equal(claimLease({ record, now: NOW, tabId: "a" }).ok, true);
});

test("finishRecord keeps wipedAt and clears the lease", () => {
  const record = { leaseBy: "a", leaseUntil: NOW + 1000, wipedAt: "w" };
  const done = finishRecord({ record, now: NOW, mode: "light", ok: true, summary: "พบ 3" });
  assert.deepEqual(done, { wipedAt: "w", lastRunAt: "2026-12-14T03:00:00.000Z", lastMode: "light", lastOk: true, lastSummary: "พบ 3" });
});
