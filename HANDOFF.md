# Handoff: MPP sync round 2 on the vanilla planner (plans 1–6 merged; plan 7 sync panel next)

Written: 2026-12-14 · Working directory: D:\mpp-planner (branch `main`, no other worktree)

## Goal
นายท่านชาโดว์ wants the planner (vanilla ES-module app + Cloudflare Worker relay `mpp-relay` + Firestore) to become the working place for MPP missions: edit, delete, attach files, Thai option labels, import by fiscal year, two-way holidays, self-development courses, and a sync panel replacing "จัดการข้อมูล". Binding design: `D:\mpp-planner\docs\superpowers\specs\2026-12-05-mpp-sync-and-redesign-design.md`. Plan index: `D:\mpp-planner\docs\superpowers\plans\2026-12-13-mpp-sync-round2-index.md`. Done = plan 7 merged and the owner has clicked through the live acceptance steps in the UI.

## Where things stand
Plans 1–6 are merged on `main` (`ffd2ad8`, pushed to `origin/main`). Worker `mpp-relay` is deployed at version `006a1ff9-4aff-4682-8d80-7e5f6e5265af` and matches `main`. Plan 6 (self-development courses: schema, relay routes, calendar bands, modal, import planning, docs) is complete and was checked live against MPP through the relay's client, not through the planner UI. Plan 7 (`D:\mpp-planner\docs\superpowers\plans\2026-12-13-07-sync-panel.md`) is not started and its premise is wrong; see Next step.

## Verified facts
- `git log --oneline -1` on `main` is `ffd2ad8 Merge branch 'feat/mpp-self-development'`; `node --test tests/unit/*.test.js` on `main`: 438 pass, 0 fail. The last full `sh scripts/check` (88 e2e pass, "all checks passed") ran on the branch before the journal/docs-only commit `cde3ae3`; it was not rerun after the merge.
- No import UI exists. `grep -n "runImport\|collectMppRecords\|planImport" js/app.js` finds nothing; `js/domain/mpp-import.js` (`collectMppRecords`, `planImport`, `taskFieldsFromRecord`, `collectMppHolidays`, `planHolidayImport`) is unit-tested but no UI calls it. `index.html:144` has `#settings-modal` (the old "จัดการข้อมูล" panel); `js/app.js:963` `clearAllTasks`, bound at `:1955` to `#btn-clear-all`; `js/app.js:2008` still fetches `mpp-data.json`.
- Plan 7 text (lines 1–10) says "Plan 4 already put the fiscal-year select, import button, progress and summary in `#settings-modal`". That is false on `main` (previous bullet).
- Live check 2026-12-14 against real MPP through `createMppClient` (script was a throwaway, now gone): `HH:mm` times accepted by add and edit; add with `file_cert` + `file_pic` succeeds, files under `/files/devslf_cert/DS-<n>.pdf` and `/files/devslf_pic/DS-<n>.png`; edit without files keeps both; edit adding `file_cert` to a course holding only a picture succeeds and keeps the picture; a 3-day course shows start and end as sent, `end_date` is editable; the id lookup after create found one-day and 3-day courses; delete gives `not_found` on the edit page; MPP reuses an id after a delete. Every test course was deleted; the FY2570 list (`yr: 2027`) held 1 course afterwards, not a test one. Results are recorded in `docs/mpp-api.md`, `gotchas.md`, `journal/2026-12-14.md`.
- Code review (medium) of the plan 6 branch: two real bugs found and fixed (`7b773ce` relay refuses a course file only when MPP holds a file of that kind; `e72ee80` import binds a sent course with no `mppId` by exact title and start date). Three nits not fixed: (a) `js/app.js` around line 674 runs `addBlockReason` only when there is no `endDate`, so a multi-day course may start on a rest day or holiday; (b) `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`; (c) two same-titled courses starting the same day leave `mppId` unset.
- `gotchas.md` is 26,653 bytes, over the ~20 KB rule.
- `MPP_USER`/`MPP_PASS` are set in the machine environment; never print them. Run the capture tool with `MSYS_NO_PATHCONV=1`. In Node, `fetch` with a stream body needs `duplex: "half"` (the Worker runtime does not).

## Guesses, not yet proven
- The click-through in the planner UI works against the deployed Worker as the e2e stubs say it does. Settle with the owner's live acceptance 10–11 (plan 6 lines 177–183) in a browser signed in with the owner's Google account.
- Plan 5 guesses still open: `holiday_add` takes BE `dd/mm/yyyy`; the answer of `holiday_del` for an unknown id; whether MPP rate-limits a full-year import.
- A file near the size limits (PDF near 60 MB, picture near 10 MB) uploads through the Worker. Untested.

## Ruled out and wrong turns
- React rewrite: cancelled.
- Plan 6 text said `spvr_pstn` optional and `file_pic` 10 MB `image/*`: both wrong against MPP's validator; code follows MPP (`spvr_pstn` required, jpeg/jpg/png only), plan text not edited.
- My first "left over" check after the live test listed the wrong fiscal year (`yr: 2026`) and reported 0. A December 2569 course belongs to FY2570 = `yr_bg` 2027. Check cleanup against the year the data belongs to.
- Python/Bash heredocs with Thai text were mangled earlier on this machine: write Thai-bearing files with the Write or Edit tool, run Python with `PYTHONUTF8=1`. A short Thai heredoc appended to a test file survived this session, but do not rely on it.
- `node --test tests/unit/` (a directory) fails; use `tests/unit/*.test.js`.
- `npm ci` fails; in a worktree run `npm install` then `git checkout package-lock.json`.
- A background `sh scripts/check > file; tail file` reports exit 0 from `tail`, not from the check; read the log for "failed" or "== all checks passed ==" (the full run takes about 9–11 minutes).
- An e2e test that waits for `#task-mpp-status` to read "ส่งเข้า MPP แล้ว" after re-saving a sent task passes at once (old status); poll the stub's call list first.

## Next step
Plan 7 must first absorb the missing import UI. Do this, in order:
1. Read plan 7 and the index, then tell นายท่านชาโดว์ that the plan's premise is false (no import button, `runImport`, progress or summary exists) and that the plan therefore needs a task that builds them: a fiscal-year select, an import button disabled while it runs, progress from `collectMppRecords({ onProgress })`, a summary from `planImport`, the Firestore writes (a read-then-write that creates new tasks and replaces bound ones), and the holiday import (`collectMppHolidays`, `planHolidayImport`). Ask whether to put that into plan 7 as a new first task or into its own plan (recommend: a new first task in plan 7, since the panel is where it lives).
2. Ask the plan's open question before its Task 3 Step 3: should `npm run mpp:sync` still write `mpp-data.json` at the project root? And the band question: should each day under a multi-day course carry a marker (plan 6 spec line 29; today day cells show nothing)?
3. Work in a worktree on a task branch (`git worktree add`), test first, `sh scripts/check` with `run_in_background`, read each diff, one `/code-review medium <branch>` before the merge. No subagents unless the diff grows large.
4. Optional cleanups once plan 7 lands: the three plan 6 nits above, the `gotchas.md` split.

## Waiting on the user
- Click through live acceptance 10–11 of plan 6 in the planner UI (titles `ทดสอบหลักสูตร planner — ลบได้`; delete each right after its check).
- Live acceptance for plan 5 (holiday add/cancel on `http://localhost:4173`) and the other live write tests: type 1 create/edit/delete; type 4 with 1 image; PDF near 60 MB; video type 6; type 3 create; live import and any write to production Firestore.
- Decide: delete or keep the untracked `D:\mpp-planner\.taste-skill\` and `D:\mpp-planner\shots\`; delete the remote branch `origin/feat/mpp-import` (still on GitHub); the empty folder `D:\mpp-planner-round2` needs manual deletion.
- Split `gotchas.md` into `gotchas\<area>.md` (over the size rule).
- Answers to the two questions in Next step, step 2.

## Files and places
- `D:\mpp-planner\js\app.js` — UI and Firestore wiring; `js\domain\` pure logic (`mpp-form.js`, `mpp-files.js`, `mpp-sync.js`, `development.js`, `calendar.js`, `mpp-import.js`, `mpp-relay-client.js`).
- `D:\mpp-planner\cloudflare\mpp-relay\` — Worker (`src\index.js` routes, `src\mpp.js` MPP client); deploy with `npx wrangler deploy` from there (owner go-ahead).
- `D:\mpp-planner\tests\unit\`, `tests\e2e\` (`helpers.js` has `stubRelay`), `tests\fixtures\mpp\` — de-identified MPP pages.
- `D:\mpp-planner\backups\mpp-fixtures\devslf\` — raw self-development captures (gitignored; copied here from the removed plan 6 worktree).
- `D:\mpp-planner\docs\mpp-api.md`, `D:\mpp-planner\gotchas.md` (read first), `D:\mpp-planner\journal\2026-12-14.md`.
- `D:\mpp-planner\docs\superpowers\plans\2026-12-13-07-sync-panel.md` — the next plan.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev.

## Changes made
- Merged to `main` and pushed: all of plan 6 (eight feature, fix and docs commits, merge `ffd2ad8`), including `journal/2026-12-14.md` and the live results in `docs/mpp-api.md` and `gotchas.md`.
- Deployed: Worker version `006a1ff9-4aff-4682-8d80-7e5f6e5265af`.
- Removed: worktree `D:\mpp-planner-plan6` and local branch `feat/mpp-self-development` (merged).
- Uncommitted in `D:\mpp-planner`: this `HANDOFF.md` (replaces the tracked one); untracked `.taste-skill\` and `shots\`.
- Throwaway scripts used for the live check were in the session scratchpad and are gone; the results are in the docs listed above.
