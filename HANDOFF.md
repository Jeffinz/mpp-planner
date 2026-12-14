# Handoff: auto sync live; waiting to see the 30-minute light run and January weekends

Written: 2026-12-14 (late evening, Bangkok) · Working directory: D:\mpp-planner (branch `main`, in step with `origin/main` at `4a06927` before this file)

## Goal
The planner page keeps Firestore equal to MPP for the current fiscal year while it is open, adds this month's Saturdays and Sundays to MPP as holidays named "วันหยุด", and the old planner data is wiped once. Done = owner ran the wipe and first full sync live and read the summary (DONE), and the 30-minute light run has been seen working (NOT YET).

## Where things stand
Plan `docs/superpowers/plans/2026-12-14-auto-sync.md` (Tasks 0–9) is built, reviewed, merged and pushed. Task 10 live rollout: rules deployed, first full run, wipe and a later run done; the owner checked the calendar and December holidays and said they are correct and complete. Not seen yet: a light run, and any real MPP holiday write (December weekends were already all in MPP).

## Verified facts
- Merged and pushed: `git log --oneline -6` ends with `4a06927 docs: record live rollout of auto sync`; worktree and branch `feat/auto-sync` are gone.
- Before merge `sh scripts/check` printed "== all checks passed ==": unit 477, rules 10, e2e 107, lint clean. Not re-run on `main` after the merge (code identical to the branch).
- MPP read-only pull (2026-12-14): 48 holidays Aug–Dec 2569 (9 in Dec: 5, 6, 10, 12, 13, 19, 20, 26, 27), none in Jan 2570, no duplicate dates, ids like `e5d1aGpgg39mYWqL`. Dates come back as BE `dd/mm/yyyy`.
- Live full run after rules deploy (owner's screen): "พบ 70 · อัปเดต 70 · สร้าง 0 · ลบ 0 · ต้องตรวจ 0 · … วันหยุดใหม่ 0 · เพิ่มวันหยุด 0 · ลบวันหยุด 0".
- The wipe ran: the "ล้างงานเก่าทั้งหมดแล้วซิงก์ใหม่" button is gone. `wipeAndSync` in `js/app.js` writes `wipedAt` only after all deletes committed, then runs a full run. The owner's later line (23:18) still read "สร้าง 0, อัปเดต 70", which fits a run after the wipe's own full run; I never saw the wipe run's own line.
- Production rules were stale: first open failed with "Missing or insufficient permissions" / "ยังไม่ได้บันทึกอะไร". Fixed by `npx firebase deploy --only firestore:rules --project mpp-planner` (output: "released rules firestore.rules to cloud.firestore"). Firebase CLI is logged in as the owner's Google account on this machine. Gotcha recorded in `gotchas.md` (commit `98d0894`).
- Code: `js/domain/mpp-autosync.js`, `mpp-weekends.js`, `sync-lease.js`, `sync-writes.js`, `sync-backup.js`, `mpp-import.js`, `mpp-holidays.js`; wiring in `js/app.js` (`runSync`, `startAutoSync`, `downloadBackup`, `wipeAndSync`, `renderSyncLast`). `sync/state` doc: `leaseBy`, `leaseUntil` (5 min, renewed in a run), `lastRunAt`, `lastMode`, `lastOk`, `lastSummary`, `wipedAt`.
- `node --test "tests/unit/**/*.test.js"` (directory form fails). `npm ci` fails: `npm install` then `git checkout package-lock.json`.

## Guesses, not yet proven
- `holiday_add` accepts BE `dd/mm/yyyy`, and `holiday_del` answers sensibly for an unknown id. Test: first real weekend add in January 2570 (or a throwaway test date with the owner's OK); read the sync summary "เพิ่มวันหยุด" and the MPP holiday list.
- The light run works live every 30 minutes. Test: keep the page open; "ซิงก์ล่าสุด" should move ~30 minutes with mode light (only e2e with a fake clock proved it).
- MPP does not rate-limit serial detail reads: the full run read 70 rows without error, so this is probably fine.
- More than 500 writes in one run is untested live (batching is unit-tested; the first run wrote only 70).
- Untested in any test: the `fromCache` guard and lease renewal wiring (emulator cannot force a cache snapshot).

## Ruled out and wrong turns
- Worker cron with a service account: dropped; nothing runs with the page closed. Do not build it.
- My plan had no step to deploy `firestore.rules`; a push to `main` only publishes the page. Any change to rules (or the Worker) needs its own manual deploy before the live check.
- Declined review finding "delete on partial list": `listAll` throws on a short count, an empty list throws, MPP wins by the owner's decision, and a backup button exists.
- A December 2569 course belongs to FY2570 = `yr_bg` 2027; check any cleanup against that year.
- Do not edit files while `sh scripts/check` runs; read its log for "all checks passed". CRLF files (`gotchas.md`, `HANDOFF.md`): use the Edit tool or a newline-aware script.

## Next step
1. Owner keeps the app open (https://jeffinz.github.io/mpp-planner/) and reports the "ซิงก์ล่าสุด" line about 30 minutes after the last run; it should say mode light, "ซิงก์ล่าสุด" not "ซิงก์ล้มเหลว". Record it in `journal/2026-12-14.md`.
2. In January 2570 check that the app added every Saturday and Sunday of January to MPP exactly once ("เพิ่มวันหยุด" in the summary, MPP list shows "วันหยุด" rows, no duplicates), and that no January weekends were added in December. Record the result and, if the date format or delete behaves differently, fix `js/domain/mpp.js` / the relay client and update `docs/mpp-api.md`.
3. Then close the open items below.

## Waiting on the user
- Report of the first light run and of January weekends.
- Decide: keep or delete untracked `D:\mpp-planner\.taste-skill\` and `D:\mpp-planner\shots\`; delete remote branch `origin/feat/mpp-import`; delete the empty folder `D:\mpp-planner-round2`.
- Click-through of plan 6 live acceptance 10–11 and plan 5 holiday acceptance (title `ทดสอบหลักสูตร planner — ลบได้`; delete each right after).
- Not fixed, from the final review (deferred minors): a release-lease failure shows a successful run as failed; a light run misses edits that change neither title nor date (owner accepted); sign-out mid-run does not cancel the run; the holiday plan has no stale-edit guard (tasks have one).
- Not fixed, plan 6 nits: `js/app.js` skips `addBlockReason` for a multi-day course; `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`; two same-titled courses starting the same day leave `mppId` unset.
- `gotchas.md` is over the 20 KB rule (about 28 KB): split into `gotchas/<area>.md`, still open.

## Files and places
- `D:\mpp-planner\docs\superpowers\specs\2026-12-14-auto-sync-design.md` — design; `D:\mpp-planner\docs\superpowers\plans\2026-12-14-auto-sync.md` — plan (Task 10 is the live rollout).
- `D:\mpp-planner\js\app.js`, `D:\mpp-planner\js\domain\` — sync code listed above; `D:\mpp-planner\firestore.rules` — owner-uid rules incl. `sync`.
- `D:\mpp-planner\scripts\check` (10–11 min, run in background), `scripts\test-e2e <spec>`, `scripts\test-rules`, `scripts\mpp-sync.mjs` (read-only MPP pull; writes only an archive file, prints counts; needs `MPP_USER`/`MPP_PASS` in the machine environment, never print them).
- `D:\mpp-planner\gotchas.md`, `D:\mpp-planner\journal\2026-12-14.md`, `D:\mpp-planner\docs\mpp-api.md`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker (untouched): https://mpp-relay.k-khemkhao.workers.dev ; Firebase project `mpp-planner`.
- The scratchpad MPP dump used this session is temporary and not needed; re-run `node scripts/mpp-sync.mjs` for a fresh one.

## Changes made
- Committed and pushed to `main` this session: the auto-sync merge (`3c4d2de`), handoff/journal (`3eab8c9`), gotcha on rules deploy (`98d0894`), rollout notes (`4a06927`).
- Production: Firestore rules deployed; Firestore `tasks`/`holidays` wiped by the owner and rebuilt from MPP by the app; `sync/state` written. MPP was not written to by me. The Worker is unchanged.
- Uncommitted: this `HANDOFF.md` rewrite (committed next). Untracked and left alone: `.taste-skill\`, `shots\`.

Start the next session with: `Read D:\mpp-planner\HANDOFF.md and continue from "Next step".`
