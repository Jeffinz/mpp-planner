// ABOUTME: The lease that lets one open page sync at a time, and the sync/state record a run leaves.
// ABOUTME: Pure functions over the stored record; times are epoch milliseconds.

export const SYNC_INTERVAL_MS = 30 * 60 * 1000;
export const LEASE_MS = 5 * 60 * 1000;

/**
 * Tries to take the lease. `record` is the sync/state data or undefined. A lease another tab
 * holds and that has not expired refuses; otherwise `next` is the record to store.
 */
export function claimLease({ record, now, tabId }) {
  const held = record?.leaseUntil > now && record.leaseBy !== tabId;
  if (held) return { ok: false, next: record };
  return { ok: true, next: { ...record, leaseBy: tabId, leaseUntil: now + LEASE_MS } };
}

/** The record after a run: lease cleared, outcome set, `wipedAt` kept. `summary` is display text. */
export function finishRecord({ record, now, mode, ok, summary }) {
  const next = { ...record };
  delete next.leaseBy;
  delete next.leaseUntil;
  return { ...next, lastRunAt: new Date(now).toISOString(), lastMode: mode, lastOk: ok, lastSummary: summary };
}
