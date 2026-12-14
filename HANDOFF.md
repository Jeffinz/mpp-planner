# Handoff: MPP sync round 2, plan 7 merged and pushed; first real import left

Written: 2026-12-14 · Working directory: D:\mpp-planner (branch `main`, in step with `origin/main` at the plan 7 merge `8f28edd`)

## Goal
นายท่านชาโดว์ wants the vanilla planner (ES modules + Cloudflare Worker relay `mpp-relay` + Firestore) to be the working place for MPP missions. Plan 7 turned "จัดการข้อมูล" into the sync panel (button **ซิงก์ MPP**): fiscal-year import of missions, self-development courses and holidays, last import time, no clear-all, no read-only rows from `mpp-data.json`. Binding design: `docs/superpowers/specs/2026-12-05-mpp-sync-and-redesign-design.md`. Done = the owner has run the first real import in the live UI.

## Where things stand
Plans 1–7 are merged on `main` and pushed; GitHub Pages serves them. Worker `mpp-relay` version `006a1ff9-4aff-4682-8d80-7e5f6e5265af` is deployed; plan 7 needed no Worker change. The plan 7 worktree and branch were removed. A `/code-review medium` found six nits: three fixed (README button name, import year kept when the panel reopens, holidays count in the last import time), two recorded in `gotchas.md` (whole-doc `set` on import; no next-year option), one kept on purpose (`mpp-data.json` line in `.gitignore`).

## Verified facts
- Last full `sh scripts/check` (before the merge, on the branch): "== all checks passed ==" with 437 unit tests, eslint clean, e2e green. The merge itself was not re-checked on `main`.
- Import UI is in `js/app.js` (`fillSyncYears`, `renderSyncLast`, `openSettings`, `runImport`, `writeImport`, `conflictReason`). Every MPP read finishes before the first Firestore write; a failed read writes nothing. A later batch failing after an earlier one committed reports `บันทึกไปแล้ว X จาก Y รายการ นำเข้าอีกครั้งเพื่อทำต่อ`.
- Only stubs have exercised the import so far; the live MPP has not.
- `MPP_USER`/`MPP_PASS` are in the machine environment (never print them); run the capture tool with `MSYS_NO_PATHCONV=1`; `node --test tests/unit/` fails, use `tests/unit/*.test.js`.

## Guesses, not yet proven
- Import against real MPP works end to end. Settle: the first real import (Next step 1).
- Plan 5 guesses still open: `holiday_add` takes BE `dd/mm/yyyy`; the answer of `holiday_del` for an unknown id; whether MPP rate-limits a full-year import (one detail request per mission, in series).
- A year with over 500 writes splits into several Firestore batches; no test covers two batches.
- A file near the size limits (PDF ~60 MB, picture ~10 MB) uploads through the Worker. Untested.

## Ruled out and wrong turns
- React rewrite: cancelled. A December 2569 course belongs to FY2570 = `yr_bg` 2027.
- `npm ci` fails: use `npm install` then `git checkout package-lock.json`. Thai text in Python or Bash heredocs can be mangled: write Thai with the Write or Edit tool. CRLF files (`scripts/mpp-sync.mjs`, `gotchas.md`): use the Edit tool.
- Do not edit files while `sh scripts/check` runs; read its log for "all checks passed".

## Next step
1. With นายท่านชาโดว์: get a recent Firestore export first (`npm run backup` fails under the owner-only rules), then run one real import for the current fiscal year in the live app and read the summary together. This writes production Firestore: confirm before running.
2. Optional: the three plan 6 nits below; split `gotchas.md` (27 KB, over the 20 KB rule) into `gotchas/<area>.md`.

## Waiting on the user
- Go-ahead and a Firestore export for the first real import.
- Click through live acceptance 10–11 of plan 6 and the plan 5 holiday acceptance in the planner UI (titles `ทดสอบหลักสูตร planner — ลบได้`; delete each right after).
- Decide: keep or delete the untracked `.taste-skill/` and `shots/`; delete remote branch `origin/feat/mpp-import`; delete the empty folder `D:\mpp-planner-round2` by hand.
- Plan 6 nits not fixed: (a) `js/app.js` skips `addBlockReason` for a multi-day course, so it may start on a rest day or holiday; (b) `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`; (c) two same-titled courses starting the same day leave `mppId` unset.

## Files and places
- `js/app.js` (UI and Firestore wiring); `js/domain/mpp-import.js`, `mpp-holidays.js`, `mpp.js`.
- `tests/e2e/mpp-import.spec.js`, `sync-panel.spec.js`, `helpers.js`; `tests/unit/mpp-import.test.js`, `mpp-holidays.test.js`.
- `scripts/check` — canonical check (10–11 minutes; run with `run_in_background`); `scripts/test-e2e <spec>` — one spec against the emulators.
- `cloudflare/mpp-relay/` — Worker; `docs/mpp-api.md`; `gotchas.md` (read first); `journal/2026-12-14.md`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev.

Start the next session with: `Read D:\mpp-planner\HANDOFF.md and continue from "Next step".`
