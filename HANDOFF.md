# Handoff: auto sync live; waiting on the light run, January weekends and a lease check after the reload fix

Written: 2026-12-17 17:37 (Bangkok) · Working directory: D:\mpp-planner (branch `main`, in step with `origin/main` at `8f57f25` before this file)

## Goal
The planner page keeps Firestore equal to MPP for the current fiscal year while it is open, adds this month's Saturdays and Sundays to MPP as holidays named "วันหยุด", and the old planner data was wiped once. Done = the 30-minute light run and the January weekend adds have been seen working live (neither seen yet).

## Where things stand
Auto sync is built, merged and live (plan `docs/superpowers/plans/2026-12-14-auto-sync.md`). Since the last handoff (2026-12-14) the owner asked for four things, all merged and pushed to `main`: split of `gotchas.md`, 24-hour time fields in the task form, a fix for the "มีอีกหน้าซิงก์อยู่" message on a single tab, and cleanup of leftover branches and folders. Not started: the open items under "Waiting on the user".

## Verified facts
- `git log --oneline -8` ends (newest first) with `8f57f25` merge of `fix/reload-lease`, `79f7e4a` merge of `feat/time-selects`, `eb888b9` merge of `feat/time-text-input`, `f92c0b0` merge of `chore/split-gotchas`. All pushed: `git push origin main` printed `79f7e4a..8f57f25`.
- Before each merge `sh scripts/check` printed "== all checks passed ==". Last run (the lease fix): unit 479, rules 10, e2e 111, lint clean. It was not re-run on `main` after the merge (code identical to the branch).
- Gotchas split: `gotchas.md` is now a 841-byte index; entries (36, unchanged text) live in `gotchas/dev-and-deploy.md`, `data-and-sync.md`, `mpp-api.md`, `mpp-courses.md`, `mpp-forms.md` (largest 17.6 KB). `README.md` line about gotchas updated.
- Task form times: `index.html` has `#task-time-start` and `#task-time-end` as `<span class="time-select">` each holding two selects `…-h` (00–23) and `…-m` (00–59); `js/app.js` `fillTimeSelects`, `writeTime`, `readTime` read and write the stored "HH:MM". The native `<input type="time">` (AM/PM by browser locale) is gone. A first attempt, a typed 24-hour text field, was merged first and replaced the same day because it lost the native dropdown. Mobile screenshot at 375 px looked right (hour/minute pairs side by side, no overflow); desktop and the opened dropdown list were not looked at.
- Lease bug reproduced by `tests/e2e/sync-panel.spec.js` test "reloading the page mid-run takes back the lease the old page left": red without the fix, green with it. Cause: `TAB_ID` in `js/app.js` was a new `crypto.randomUUID()` per page load, so a lease left by the previous load of the same tab (held up to `LEASE_MS` = 5 min) refused the new load, and the next try was 30 min later. Fix: `TAB_ID` is kept in `sessionStorage` key `syncTabId`.
- Deleted this session: remote branch `origin/feat/mpp-import` (was fully merged), folder `D:\mpp-planner-round2` (empty), untracked `.taste-skill\` and `shots\`. `git status --short` was empty after.
- E2E needed `npx playwright install chromium` once on this machine (Chromium headless shell 1248 was missing; 118 MiB). Worktrees get `node_modules` through a junction: `cmd //c "mklink /J node_modules D:\\mpp-planner\\node_modules"`; remove it with `cmd //c "rmdir <worktree>\\node_modules"` before `git worktree remove`, or the removal leaves the folder behind (Git Bash `rmdir` fails with "Not a directory" on the junction).
- Facts from the 2026-12-14 handoff still hold: MPP pull showed 48 holidays Aug–Dec 2569, none in Jan 2570; first full run "พบ 70 · อัปเดต 70 · สร้าง 0 · ลบ 0"; production rules were deployed by hand (`npx firebase deploy --only firestore:rules --project mpp-planner`); `sync/state` fields `leaseBy`, `leaseUntil`, `lastRunAt`, `lastMode`, `lastOk`, `lastSummary`, `wipedAt`.
- `node --test "tests/unit/**/*.test.js"` (directory form fails). `npm ci` fails: `npm install` then `git checkout package-lock.json`.

## Guesses, not yet proven
- The owner's "มีอีกหน้าซิงก์อยู่" on one tab came from a reload while a run held the lease. Why: that is the only single-tab path found, and the test reproduces it. Not proven: the owner did not say whether they had reloaded. Test: after Pages deploys `8f57f25`, reload the app twice within a minute; the bar must not show the message. If it still shows on a fresh tab opened within 5 min of closing one mid-run, that case is not fixed (a closed tab cannot release its lease); the next fix would retry the run when `leaseUntil` passes instead of waiting 30 min.
- A late renewal `takeLease()` (fire-and-forget in `onProgress`) could commit after `releaseLease` and leave a lease for 5 min. Not seen, no test. Test: a run whose last progress call starts a renewal just before release.
- `holiday_add` accepts BE `dd/mm/yyyy` and `holiday_del` answers sensibly for an unknown id. Test: the first real weekend add in January 2570; read "เพิ่มวันหยุด" in the sync summary and the MPP holiday list.
- The light run works live every 30 minutes (only e2e with a fake clock proved it). Test: keep the page open; "ซิงก์ล่าสุด" should move about 30 minutes with mode light.
- More than 500 writes in one run is untested live; the `fromCache` guard and lease renewal wiring have no test (the emulator cannot force a cache snapshot).

## Ruled out and wrong turns
- Worker cron with a service account: dropped; do not build it.
- A `<datalist>` of times every 15 minutes: I proposed it and the owner rejected it as arbitrary; they wanted number selects. Typed 24-hour text was also rejected in effect (it removed the dropdown the native field had). When a change removes a control the user had, say so before asking which option.
- An e2e that checks `#sync-bar` text with `toHaveText(/^กำลังซิงก์/)` passes before the lease decision (the bar says "กำลังซิงก์" first), so it proved nothing. The test now polls the relay list-call count instead.
- A `maxlength` on a text input cuts a filled value ("9:00 AM" became "9:00"); relevant only if a typed time field returns.
- A December 2569 course belongs to FY2570 = `yr_bg` 2027; check any cleanup against that year.
- Do not edit files while `sh scripts/check` runs (10–11 min); read its log for "all checks passed". CRLF files (`gotchas*`, `HANDOFF.md`): use the Edit tool or a newline-aware script.
- Declined review finding "delete on partial list": `listAll` throws on a short count, an empty list throws, MPP wins by the owner's decision, and a backup button exists.

## Next step
1. Ask the owner for the light-run report: the "ซิงก์ล่าสุด" line about 30 minutes after the last run (should say mode light, not "ซิงก์ล้มเหลว"), and whether the "มีอีกหน้าซิงก์อยู่" message is gone after the deploy of `8f57f25`. Record both in a new `journal/2026-12-17.md`.
2. In January 2570 check that the app added every Saturday and Sunday of January to MPP exactly once ("เพิ่มวันหยุด", MPP list shows "วันหยุด" rows, no duplicates) and none were added in December. If the date format or delete behaves differently, fix `js/domain/mpp.js` / the relay client and update `docs/mpp-api.md`.
3. Then close the open items below.

## Waiting on the user
- Report of the first light run, of January weekends, and of the lease message after the deploy.
- Click-through of plan 6 live acceptance 10–11 and plan 5 holiday acceptance (title `ทดสอบหลักสูตร planner — ลบได้`; delete each right after).
- Not fixed, from the final review (deferred minors): a release-lease failure shows a successful run as failed; a light run misses edits that change neither title nor date (owner accepted); sign-out mid-run does not cancel the run; the holiday plan has no stale-edit guard (tasks have one).
- Not fixed, plan 6 nits: `js/app.js` skips `addBlockReason` for a multi-day course; `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`; two same-titled courses starting the same day leave `mppId` unset.
- Not done by me: a screenshot of the new time selects on desktop width and with a dropdown open.

## Files and places
- `D:\mpp-planner\docs\superpowers\specs\2026-12-14-auto-sync-design.md` — design; `D:\mpp-planner\docs\superpowers\plans\2026-12-14-auto-sync.md` — plan.
- `D:\mpp-planner\js\app.js` — sync wiring (`TAB_ID`, `takeLease`, `runSync`, `startAutoSync`), time selects (`fillTimeSelects`, `writeTime`, `readTime`); `D:\mpp-planner\js\domain\` — `sync-lease.js` (`claimLease`, `LEASE_MS` 5 min, `SYNC_INTERVAL_MS` 30 min) and the other sync modules; `D:\mpp-planner\firestore.rules`.
- `D:\mpp-planner\scripts\check` (10–11 min, run in background), `scripts\test-e2e <spec>`, `scripts\test-rules`, `scripts\mpp-sync.mjs` (read-only MPP pull; needs `MPP_USER`/`MPP_PASS` in the environment, never print them).
- `D:\mpp-planner\tests\e2e\sync-panel.spec.js` (lease tests), `tests\e2e\time-input.spec.js`, `tests\e2e\bangkok-time.spec.js` (time selects).
- `D:\mpp-planner\gotchas.md` (index) and `D:\mpp-planner\gotchas\*.md`; `D:\mpp-planner\journal\2026-12-14.md` (latest journal); `D:\mpp-planner\docs\mpp-api.md`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker (untouched): https://mpp-relay.k-khemkhao.workers.dev ; Firebase project `mpp-planner`.
- The scratchpad mobile screenshot is temporary and not needed.

## Changes made
- Committed and pushed to `main` this session: gotchas split (`68302fa`, merge `f92c0b0`), time fields (`4d152ae` then `f307639`, merges `eb888b9`, `79f7e4a`), lease fix (`0712191`, merge `8f57f25`). Production: none (no rules or Worker change; the page redeploys from `main` through GitHub Pages).
- Deleted: `origin/feat/mpp-import`, `D:\mpp-planner-round2`, `.taste-skill\`, `shots\` (all with the owner's OK). Local branches and worktrees from this session are gone.
- Uncommitted: this `HANDOFF.md` rewrite (committed next, not pushed). No gotchas entry or journal file was written this session; the lease cause and the worktree junction note above are candidates for `gotchas/data-and-sync.md` and `gotchas/dev-and-deploy.md`.

Start the next session with: `Read D:\mpp-planner\HANDOFF.md and continue from "Next step".`
