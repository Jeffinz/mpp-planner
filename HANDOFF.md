# Handoff: MPP sync round 2 — plan 7 merged and pushed; first real import left

Written: 2026-12-14 18:10 · Working directory: D:\mpp-planner (branch `main`, equal to `origin/main` at `e413a0f`; no other worktree)

## Goal
นายท่านชาโดว์ wants the vanilla planner (ES modules + Cloudflare Worker relay `mpp-relay` + Firestore) to be the working place for MPP missions. Plan 7 turned "จัดการข้อมูล" into the sync panel (button **ซิงก์ MPP**): fiscal-year import of missions, self-development courses and holidays, last import time, no clear-all, no read-only rows from `mpp-data.json`. Binding design: `D:\mpp-planner\docs\superpowers\specs\2026-12-05-mpp-sync-and-redesign-design.md`. Done = the owner has run the first real import in the live UI and read the summary.

## Where things stand
Plans 1–7 are merged on `main` and pushed; GitHub Pages serves them. Worker `mpp-relay` version `006a1ff9-4aff-4682-8d80-7e5f6e5265af` is deployed (plan 7 needed no Worker change). Plan 7 worktree and branch are removed. A `/code-review medium` found six nits: three fixed (README button name, import year kept when the panel reopens, holidays count in the last import time), two recorded in `gotchas.md` (whole-doc `set` on import; no next-year option), one kept on purpose (`mpp-data.json` line in `.gitignore`). Not started: the first real import into production Firestore.

## Verified facts
- `git status -sb` shows `main...origin/main` with no ahead/behind; `git worktree list` shows only `D:/mpp-planner`; `git branch` shows only `main` locally.
- Last full `sh scripts/check` ran on the branch before the merge: log `D:\check-review-fixes.log` ends "== all checks passed ==" and "EXIT 0"; unit tests 437 pass, eslint clean. The merge commit `8f28edd` on `main` was not checked again.
- Import UI is in `js/app.js` (`fillSyncYears`, `renderSyncLast`, `openSettings`, `runImport`, `writeImport`, `conflictReason`). Every MPP read finishes before the first Firestore write; a failed read writes nothing. A later batch failing after an earlier one committed reports `บันทึกไปแล้ว X จาก Y รายการ นำเข้าอีกครั้งเพื่อทำต่อ`.
- Only relay stubs (`tests/e2e/helpers.js`: `importRoutes`, `stubRelay`) have exercised the import; live MPP has not.
- `MPP_USER`/`MPP_PASS` are in the machine environment (never print them). Run the capture tool with `MSYS_NO_PATHCONV=1`. `node --test tests/unit/` fails; use `tests/unit/*.test.js`.

## Guesses, not yet proven
- Import against real MPP works end to end. Settle: the first real import (Next step 1).
- `holiday_add` takes BE `dd/mm/yyyy`, and `holiday_del` has some answer for an unknown id (plan 5). Settle: the plan 5 holiday acceptance click-through.
- MPP may rate-limit a full-year import (one detail request per mission, in series). Settle: watch the progress line in the first real import.
- A year with over 500 writes splits into several Firestore batches; no test covers two batches. Settle: a unit test on `writeImport` with 501 writes, or the real import if it is that big.
- A file near the size limits (PDF ~60 MB, picture ~10 MB) uploads through the Worker. Settle: upload one in the live app.

## Ruled out and wrong turns
- React rewrite: cancelled (2026-12-13).
- A December 2569 course belongs to FY2570 = `yr_bg` 2027; check any cleanup against that year (an earlier check used the wrong year and said "0 left").
- `npm ci` fails: use `npm install`, then `git checkout package-lock.json`.
- Thai text in Python or Bash heredocs can be mangled (a Python heredoc with Thai worked this session for tests, but verify the result). CRLF files (`gotchas.md`, `scripts/mpp-sync.mjs`, `js/app.js`): use the Edit tool for text replaces.
- Editing files while `sh scripts/check` runs corrupts the run; wait and read the log for "all checks passed".
- My e2e tests for the review fixes were written after the code, so I never saw them fail; only the holiday unit tests went red first.

## Next step
1. With นายท่านชาโดว์: get a recent Firestore export (`npm run backup` fails under the owner-only rules, so export another way and ask which), then run one real import for the current fiscal year in the live app (https://jeffinz.github.io/mpp-planner/ , button **ซิงก์ MPP**) and read the summary together. This writes production Firestore: confirm before running.
2. Then, in any order: split `gotchas.md` (27 KB, over the 20 KB rule) into `gotchas/<area>.md` with `gotchas.md` as an index; fix the three plan 6 nits below.

## Waiting on the user
- Go-ahead and a Firestore export for the first real import.
- Click through live acceptance 10–11 of plan 6 and the plan 5 holiday acceptance in the planner UI (titles `ทดสอบหลักสูตร planner — ลบได้`; delete each right after).
- Decide: keep or delete the untracked `D:\mpp-planner\.taste-skill\` and `D:\mpp-planner\shots\`; delete the remote branch `origin/feat/mpp-import`; delete the empty folder `D:\mpp-planner-round2` by hand.
- Plan 6 nits, not fixed: (a) `js/app.js` skips `addBlockReason` for a multi-day course, so it may start on a rest day or holiday; (b) `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`; (c) two same-titled courses starting the same day leave `mppId` unset.

## Files and places
- `D:\mpp-planner\js\app.js` — UI and Firestore wiring; `js\domain\mpp-import.js` (`collectMppRecords`, `planImport`, `collectMppHolidays`, `lastImportedAt`), `js\domain\mpp-holidays.js` (`planHolidayImport`), `js\domain\mpp.js`.
- `D:\mpp-planner\tests\e2e\mpp-import.spec.js`, `sync-panel.spec.js` (7 tests), `helpers.js`; `tests\unit\mpp-import.test.js`, `mpp-holidays.test.js`.
- `D:\mpp-planner\scripts\check` — canonical check (10–11 minutes; run with `run_in_background`); `scripts\test-e2e <spec>` — one spec against the emulators.
- `D:\mpp-planner\cloudflare\mpp-relay\` — Worker; `docs\mpp-api.md`; `gotchas.md` (read first); `journal\2026-12-14.md`.
- `D:\check-task4.log`, `D:\check-review-fixes.log` — check logs outside the repo.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev.

## Changes made
- Merged and pushed to `origin/main` this session: Task 4 docs (`497ff2e`), review fixes (`9935c26`), merge `8f28edd`, handoff and two gotchas (`e413a0f`).
- Created in this handoff, committed only if the next line says so: this `HANDOFF.md` rewrite and a `journal/2026-12-14.md` section.
- Deleted: worktree `D:\mpp-planner-plan7` and local branch `feat/mpp-import-ui`.
- Not changed: the Worker, Firestore data, MPP. Untracked and left alone: `.taste-skill\`, `shots\`.

Start the next session with: `Read D:\mpp-planner\HANDOFF.md and continue from "Next step".`
