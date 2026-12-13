# Handoff: MPP sync round 2 on the vanilla planner (plans 1–3 done, plan 4 paused)

Written: 2026-12-14 · Working directory: D:\mpp-planner

## Goal
นายท่านชาโดว์ wants the planner (vanilla ES-module app + Cloudflare Worker relay `mpp-relay` + Firestore) to become the working place for MPP missions: edit, delete, attach files, Thai option labels, import by fiscal year, two-way holidays, self-development form, and a sync panel replacing "จัดการข้อมูล". The React rewrite was **cancelled** (2026-12-13). Binding design: `D:\mpp-planner\docs\superpowers\specs\2026-12-05-mpp-sync-and-redesign-design.md`. Plan index: `D:\mpp-planner\docs\superpowers\plans\2026-12-13-mpp-sync-round2-index.md`. Done = the seven plans merged, live-acceptance steps passed by the owner.

## Where things stand
Plans 1 (edit/delete), 3 (Thai labels + type 1 stakeholder table) and 2 (attachments) are merged into `main`, pushed to `origin/main` (`5a7954d`), and the Worker is deployed (version `176114e0-f6d9-4d53-8f0b-d151599c6140`). A type 3 schema bug was fixed too. Plan 4 (import + Asia/Bangkok time) was stopped by the owner midway: 6 commits plus one uncommitted file sit on branch `feat/mpp-import`, unreviewed, `sh scripts/check` not run. Plans 5, 6, 7 not started. Owner said "พักไว้ก่อน" (pause).

## Verified facts
- `main` = `origin/main` = `5a7954d` (`git log`, `git rev-parse origin/main`). Unit tests at last merge: 281 pass (`node --test "tests/unit/**/*.test.js"`); e2e 66 and rules 7 passed on the plan 2 branch via `sh scripts/check`.
- Live type 4 acceptance passed 2026-12-13 (create, edit title, delete with confirmation); written in `D:\mpp-planner\journal\2026-12-13.md` and `gotchas.md`.
- MPP unknown edit id → HTTP 200, no `<form>`, swal "ไม่พบข้อมูลที่ต้องการดำเนินการ !". Only that text counts as not-found; login/error pages must not (would delete live tasks).
- Type 3 mission pages have no `type_vlntr_id` (only type 5); removed from the type 3 schema.
- Stakeholder row index is 0-based (`stkhldr[n][col]`), from MPP's `mission1_add.js`.
- `MPP_USER`/`MPP_PASS` are set in the machine environment; never print them. `scripts/mpp-capture.mjs` is a read-only capture tool (run with `MSYS_NO_PATHCONV=1`).
- Branch `feat/mpp-import` (worktree `D:\mpp-planner-plan4`): commits `64ce74e` Bangkok dates, `f244896` capture list fragments, `619c099` list/read missions via relay, `cf96319` plan fiscal-year imports, `09717b1` Bangkok today in app + sync script, `5871f05` read a fiscal year before importing. Uncommitted: `tests/rules/firestore-rules.test.js`.
- `gotchas.md` is 23,963 bytes, over the ~20 KB rule.

## Guesses, not yet proven
- Type 1 edit through `stkhldr[n][col]` names is accepted by real MPP. Settle by one live create → edit → delete of a type 1 mission, checking stakeholder rows survive.
- Cloudflare passes a ~60 MB upload and MPP's PHP accepts the spliced streaming body. Settle with a live upload near 60 MB, delete right after.
- Edit-with-file works for types 1 and 6 (currently refused with 400 via `EDIT_FILE_TYPES` in `js/domain/mpp-files.js`). Settle with live checks 5 and 6.
- MPP accepts a type 1 mission with zero stakeholder rows (page JS says no; server unverified).
- `devslf_add` (self-development) needs no `token`; never write-tested.

## Ruled out and wrong turns
- React rewrite: cancelled, branch `worktree-feat-web-redesign` and its memory/plan deleted.
- Plan's "has image" signal from `#preview-img`: unusable, empty pages still hold `/imgs/no-img.png`. Use URLs under `/files/mission<N>/`.
- Treating any page without an `id` as "not found": wrong (see above).
- A reviewer's claim that label-wrapped text inputs steal neighbour text in the option parser was false (non-radio/checkbox inputs are skipped).
- `npm ci` fails: `package-lock.json` is out of sync with `package.json` (missing `picomatch@4.0.7`). Use `npm install` in a worktree then `git checkout package-lock.json`.

## Next step
Owner paused work; ask which to do. Recommended order if resuming:
1. Resume plan 4: `cd D:\mpp-planner-plan4`, run `sh scripts/check` (needs ~5 min, JAVA_HOME already set), then `/code-review high feat/mpp-import`, fix findings, merge, `git push origin main`, `cd cloudflare/mpp-relay && npx wrangler deploy` (the Worker changed: list/read endpoints). Do NOT run the import against production Firestore; that is the owner's manual step.
2. Plan 5 (`2026-12-13-05-holidays-two-way.md`), plan 6 (`...-06-self-development.md`, Opus/high), plan 7 (`...-07-sync-panel.md`, Sonnet/low).
Method used so far: one worktree per plan from `main` (`git worktree add ../mpp-planner-planN -b feat/... main`, `npm install`, restore lockfile), implementation by a subagent with TDD, then code review, fix agent, merge `--no-ff`, push, deploy Worker, delete worktree/branch.

## Waiting on the user
- Whether to resume plan 4 and then 5–7.
- Live tests only the owner may approve (they write to real MPP, create then delete at once): type 1 create/edit/delete; type 4 with 1 image; add image on edit; edit-only keeps image; PDF near 60 MB (type 1); video (type 6); type 3 create. Exact steps are in the plan 2 report list and spec "Live acceptance".
- Live import and the other writes to production Firestore.
- Manual cleanup: empty folder `D:\mpp-planner-round2` (Permission denied on delete).

## Files and places
- `D:\mpp-planner\js\app.js` — UI + Firestore wiring; `js\domain\` — pure logic (`mpp-form.js` schema, `mpp-sync.js`, `mpp-files.js`, `stakeholders.js`).
- `D:\mpp-planner\cloudflare\mpp-relay\src\` — Worker (`index.js` routes, `mpp.js` MPP client, `edit-page.js`, `multipart.js`, `auth.js`).
- `D:\mpp-planner\tests\fixtures\mpp\` — de-identified real MPP pages. Raw captures only in gitignored `backups\mpp-fixtures\`.
- `D:\mpp-planner\docs\mpp-api.md` — API notes; `gotchas.md` — traps (read first); `journal\2026-12-13.md`.
- `D:\mpp-planner-plan4` — worktree of `feat/mpp-import`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev.

## Changes made
- Committed and pushed to `main`: README/docs rewrite, spec + 7 plans, plans 1–3 code, type 3 fix, live-acceptance notes, plan 2 attachments.
- Committed on `feat/mpp-import` only (not merged): the 6 commits above.
- Uncommitted: `D:\mpp-planner-plan4\tests\rules\firestore-rules.test.js`; in `D:\mpp-planner`: untracked `.taste-skill\`, `shots\` (leftovers from the cancelled React work; deleted-or-keep is the owner's call).
- Deleted: React branch, old plan file `2026-12-05-web-redesign-phase-1.md`, merged branches and worktrees, memory `web-redesign-cutover.md`.
- Not yet done: this `HANDOFF.md` is uncommitted.
