# Handoff: auto sync built and merged to main — live rollout (Task 10) is next, with the owner

Written: 2026-12-14 · Working directory: D:\mpp-planner (branch `main`)

## Goal
The planner page keeps Firestore equal to MPP for the current fiscal year while it is open, adds this month's Saturdays and Sundays to MPP as holidays "วันหยุด", and the old planner data is wiped once. Done = the owner has run the guarded wipe and the first full sync live, read the summary, and seen the 30-minute light run work.

## Where things stand
Plan `docs/superpowers/plans/2026-12-14-auto-sync.md` Tasks 0–9 are done and merged into `main` (merge commit after `cf7b8bf`). `sh scripts/check` passed on the branch: unit 477, rules 10, e2e 107, lint clean. One `/code-review medium` ran as a skill by the author, not a fresh subagent reviewer; five findings fixed, one declined (below). Worker `mpp-relay` untouched. Not deployed live yet beyond whatever GitHub Pages does on push; nothing was written to production Firestore or MPP.

## Verified facts
- Spec `docs/superpowers/specs/2026-12-14-auto-sync-design.md`; sync code in `js/domain/mpp-autosync.js`, `mpp-weekends.js`, `sync-lease.js`, `sync-writes.js`, `sync-backup.js`; wiring in `js/app.js` (`runSync`, `startAutoSync`, `downloadBackup`, `wipeAndSync`).
- `sync/state` Firestore doc holds the lease (`leaseBy`, `leaseUntil`, 5 min, renewed during a run), last run (`lastRunAt`, `lastMode`, `lastOk`, `lastSummary`) and `wipedAt`.
- The first run starts only when tasks, holidays and sync/state all answered from the server (not cache).
- `node --test "tests/unit/**/*.test.js"` (directory form fails). `npm ci` fails: `npm install` then `git checkout package-lock.json`.

## Guesses, not yet proven (settle in Task 10)
- `holiday_add` takes BE `dd/mm/yyyy`; `holiday_del` for an unknown id. Read the relay's `/holidays` answer before the first write.
- MPP rate limits on serial detail reads: watch the progress line in the first full run.
- A full year may need over 500 writes; batching is unit-tested only.
- No tests for the `fromCache` guard and lease renewal wiring (emulator cannot force a cache snapshot).

## Rulings made while executing (ledger, now deleted)
1. Skip `sending` tasks by stored `task.mpp.status` (`effectiveMpp` maps sending to needs_check).
2. Store `mpp.listRow` only when `listTitle` exists (Firestore rejects undefined).
3. Delete a planner holiday only when no MPP row holds its id or its date; same date with a new id rebinds.
4. Progress step adds `doneAll`/`totalAll`.
5. First run starts only when all three collections answered without error.
6. A failed run still writes `lastRunAt`, so the panel shows "ซิงก์ล้มเหลว".
7. Wipe uses the existing `confirmDialog`.
8. Declined: "delete on partial list". `listAll` throws on a short count, an empty list throws, MPP wins by owner decision, a backup exists.

## Deferred minors
- A release-lease failure turns a successful run into a displayed failure.
- A light run misses edits that change neither title nor date (owner accepted).
- Sign-out mid-run does not cancel it.
- The holiday plan has no stale-edit guard (tasks have one).

## Next step
Task 10, live rollout, production writes, confirm each step with the owner:
1. Push is done or not? Check `git status -sb`; the deployed app updates from `main` via GitHub Pages.
2. Owner opens the app, downloads the JSON backup, reads the wipe counts, approves the wipe.
3. Read the first full-run summary; watch the first 30-minute light run.
4. Check January 2027 weekends are absent until January and December weekends are not duplicated.
5. Record results in `journal/` and `gotchas.md`.

## Waiting on the user
- Go-ahead for the live wipe and first full sync.
- Decide: keep or delete untracked `.taste-skill\` and `shots\`; delete remote branch `origin/feat/mpp-import`; delete the empty folder `D:\mpp-planner-round2`.
- Plan 6 nits not fixed: (a) `js/app.js` skips `addBlockReason` for a multi-day course; (b) `mppTypeOf` NaN for an `mpp` with neither `kind` nor `type`; (c) two same-titled courses starting the same day leave `mppId` unset.
- `gotchas.md` is over 20 KB; split into `gotchas/<area>.md` still open.

## Files and places
- `D:\mpp-planner\scripts\check` (10–11 min, run in background, do not edit files meanwhile); `scripts\test-e2e <spec>`, `scripts\test-rules`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev.
- `MPP_USER`/`MPP_PASS` are in the machine environment; never print them.

Start the next session with: `Read D:\mpp-planner\HANDOFF.md and continue from "Next step".`
