# Handoff: MPP sync round 2, plan 7 (import UI + sync panel) tasks 0–3 done, task 4 (docs) left

Written: 2026-12-14 05:02 · Working directory: D:\mpp-planner-plan7 (git worktree, branch `feat/mpp-import-ui`; the main checkout is D:\mpp-planner on `main`)

## Goal
นายท่านชาโดว์ wants the vanilla planner (ES modules + Cloudflare Worker relay `mpp-relay` + Firestore) to be the working place for MPP missions. Plan 7 turns the old "จัดการข้อมูล" panel into a sync panel: fiscal-year import of missions, self-development courses and holidays, last import time, no clear-all, no read-only rows from `mpp-data.json`. Binding design: `D:\mpp-planner\docs\superpowers\specs\2026-12-05-mpp-sync-and-redesign-design.md`. Plan: `D:\mpp-planner-plan7\docs\superpowers\plans\2026-12-13-07-sync-panel.md`. Done = plan 7 merged and the owner has run the first real import in the UI.

## Where things stand
Plan 7 Tasks 0, 1, 2 and 3 are committed on `feat/mpp-import-ui` (4 commits ahead of `main` `22cb40e`, not pushed, not merged). Task 4 (README, `docs/mpp-api.md`, `gotchas.md`) has not started. After Task 4: one code review, merge, then the first real import into production Firestore with the owner. Plans 1–6 are merged on `main`; Worker `mpp-relay` version `006a1ff9-4aff-4682-8d80-7e5f6e5265af` is deployed. Plan 7 needs no Worker change and no deploy.

## Verified facts
- Branch history (`git log --oneline main..HEAD` in the worktree): `0f36be7` drop read-only MPP rows, `4ee3f7d` sync panel + clear-all removed, `b22c81f` `lastImportedAt`, `724bb24` import UI.
- Full `sh scripts/check` ran after each of Tasks 0, 2 and 3 and ended "== all checks passed ==" (logs: `D:\check-task0.log`, `D:\check-task2.log`, `D:\check-task3.log`; Task 3 log: 99 e2e passed). Unit tests: 436 pass, 0 fail (`node --test tests/unit/*.test.js`); the drop from 440 is the four deleted `mppDayMap` tests. eslint clean on `js tests scripts`.
- Import UI lives in `js/app.js` (`fillSyncYears`, `renderSyncLast`, `openSettings`, `runImport`, `writeImport`, `conflictReason`). Every MPP read (missions, courses, holidays) finishes before the first Firestore write; a read failure writes nothing. A later batch failing after an earlier one committed reports `บันทึกไปแล้ว X จาก Y รายการ นำเข้าอีกครั้งเพื่อทำต่อ` instead of "ยังไม่ได้บันทึกอะไร".
- A task that the day rules would refuse (e.g. imported onto a holiday) gets class `conflict` and a `title` with the reason (badge and list row); a multi-day course gets none.
- `lastImportedAt(tasks)` is in `js/domain/mpp-import.js`; the panel shows `นำเข้าล่าสุด <thaiStamp>` or `ยังไม่เคยนำเข้า`.
- `clearAllTasks`, `#btn-clear-all`, the `getDocs` import, `state.mpp`, `loadMppData`, `mppDayMap`, `.mpp-item`/`.row.mpp` CSS and `tests/e2e/mpp.spec.js` are gone. The planner no longer requests `mpp-data.json` (test `the planner never asks for mpp-data.json`). `scripts/mpp-sync.mjs` writes only `backups/mpp/<timestamp>.json`.
- The import stubs (`importRoutes`, `openSyncPanel`, `runImport`, `MISSION_ROW`, `COURSE_ROW`) are in `tests/e2e/helpers.js`; `stubRelay` routes `missionList`, `missionDetail`, `developmentList` were added.
- Still true from before: `MPP_USER`/`MPP_PASS` are in the machine environment (never print them); run the capture tool with `MSYS_NO_PATHCONV=1`; `node --test tests/unit/` fails, use `tests/unit/*.test.js`.

## Guesses, not yet proven
- Import against real MPP works end to end in the UI. Settle: owner's first real import (Next step 4). Only stubs were used so far.
- Plan 5 guesses still open: `holiday_add` takes BE `dd/mm/yyyy`; the answer of `holiday_del` for an unknown id; whether MPP rate-limits a full-year import (the import makes one detail request per mission, in series).
- A year with over 500 writes splits into several Firestore batches; no test covers two batches (only the message path is reasoned).
- A file near the size limits (PDF ~60 MB, picture ~10 MB) uploads through the Worker. Untested.

## Ruled out and wrong turns
- My first progress test failed because progress shows after a detail finishes and the stub gate held the first detail; the app was right, the test was wrong. Fixed by gating from the second detail.
- `node -e` string replace on a CRLF file (`scripts/mpp-sync.mjs`) failed on `\n` patterns; use the Edit tool for CRLF files.
- A background run written as `sh scripts/check > log; echo "EXIT $?" >> log` reports the exit of the command; still read the log for "all checks passed". Editing files in the worktree while `sh scripts/check` runs corrupts the run: wait for it.
- React rewrite: cancelled. Plan 6 text: `spvr_pstn` required and course picture jpeg/jpg/png only (code follows MPP, plan text not edited). Python or Bash heredocs with Thai text can be mangled here: write Thai with the Write or Edit tool. `npm ci` fails: use `npm install` then `git checkout package-lock.json`.
- A December 2569 course belongs to FY2570 = `yr_bg` 2027; check cleanup against that year.

## Next step
1. Task 4 in `D:\mpp-planner-plan7\docs\superpowers\plans\2026-12-13-07-sync-panel.md` (docs only): `README.md` — replace the clear-all line with the sync panel, delete the MPP-read-only-rows line, say `mpp:sync` is a backup only, update the status section and the `js/domain/` tree; `docs/mpp-api.md` — "สคริปต์ที่มีในโปรเจ็ค": the planner no longer reads `mpp-data.json`; `gotchas.md` — edit the 2026-12-04 `mpp-data.json` entry (now false) instead of adding one. Line numbers in the plan are old: search for the text. Then `npm run check`, commit `docs: describe the sync panel and the end of mpp-data.json rows`.
2. One `/code-review medium feat/mpp-import-ui` over the branch; fix real findings.
3. Merge to `main` (PR or explicit merge, after owner OK), push.
4. With นายท่านชาโดว์: get a recent Firestore export first (`npm run backup` fails under the owner-only rules), then run one real import for the current fiscal year in the live app and read the summary together. This writes production Firestore: confirm before running.
5. Optional: the three plan 6 nits (see Waiting), the `gotchas.md` split.

## Waiting on the user
- Go-ahead to merge the branch and, later, the first real import (writes production Firestore); a Firestore export before it.
- Click through live acceptance 10–11 of plan 6 and the plan 5 holiday acceptance in the planner UI (titles `ทดสอบหลักสูตร planner — ลบได้`; delete each right after).
- Decide: keep or delete the untracked `D:\mpp-planner\.taste-skill\` and `D:\mpp-planner\shots\`; delete remote branch `origin/feat/mpp-import`; delete the empty folder `D:\mpp-planner-round2` by hand; keep or drop the `mpp-data.json` line in `.gitignore` (kept for now).
- `gotchas.md` is over the 20 KB rule; split into `gotchas\<area>.md`.
- Plan 6 nits not fixed: (a) `js/app.js` skips `addBlockReason` for a multi-day course, so it may start on a rest day or holiday; (b) `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`; (c) two same-titled courses starting the same day leave `mppId` unset.

## Files and places
- `D:\mpp-planner-plan7\` — worktree for this work; `D:\mpp-planner\` — main checkout, its `HANDOFF.md` is stale until the branch merges.
- `D:\mpp-planner-plan7\js\app.js` — UI and Firestore wiring; `js\domain\mpp-import.js` (`collectMppRecords`, `planImport`, `collectMppHolidays`, `lastImportedAt`), `js\domain\mpp-holidays.js` (`planHolidayImport`), `js\domain\mpp.js` (`MPP_TYPES`, `parseMppDate`).
- `D:\mpp-planner-plan7\tests\e2e\mpp-import.spec.js` (8 tests), `sync-panel.spec.js` (5 tests), `helpers.js`; `tests\unit\mpp-import.test.js`, `mpp-domain.test.js`.
- `D:\mpp-planner-plan7\scripts\check` — canonical check (10–11 minutes; run with `run_in_background`); `scripts\test-e2e <spec>` — one spec against the emulators.
- `D:\check-task0.log`, `D:\check-task2.log`, `D:\check-task3.log` — check logs outside the repo.
- `D:\mpp-planner-plan7\cloudflare\mpp-relay\` — Worker; `docs\mpp-api.md`; `gotchas.md` (read first); `journal\2026-12-14.md`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev.

## Changes made
- Committed on `feat/mpp-import-ui` (local only): the four commits above, including `tests/e2e/sync-panel.spec.js` (new), `tests/e2e/mpp-import.spec.js` (new), deletion of `tests/e2e/mpp.spec.js`.
- Committed after this handoff is written: `HANDOFF.md`, a `gotchas.md` entry, a `journal/2026-12-14.md` section.
- Not changed: `main`, the Worker, Firestore, MPP. Untracked in `D:\mpp-planner`: `.taste-skill\`, `shots\`.

Start the next session with: `Read D:\mpp-planner-plan7\HANDOFF.md and continue from "Next step".`
