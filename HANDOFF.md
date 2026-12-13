# Handoff: MPP sync round 2 on the vanilla planner (plans 1–5 done, plan 6 next)

Written: 2026-12-14 02:15 · Working directory: D:\mpp-planner

## Goal
นายท่านชาโดว์ wants the planner (vanilla ES-module app + Cloudflare Worker relay `mpp-relay` + Firestore) to become the working place for MPP missions: edit, delete, attach files, Thai option labels, import by fiscal year, two-way holidays, self-development form, and a sync panel replacing "จัดการข้อมูล". The React rewrite was cancelled (2026-12-13). Binding design: `D:\mpp-planner\docs\superpowers\specs\2026-12-05-mpp-sync-and-redesign-design.md`. Plan index: `D:\mpp-planner\docs\superpowers\plans\2026-12-13-mpp-sync-round2-index.md`. Done = the seven plans merged and the owner has passed the live-acceptance steps.

## Where things stand
Plans 1 (edit/delete), 2 (attachments), 3 (Thai labels, type 1 stakeholders), 4 (fiscal-year import logic + Asia/Bangkok time) and 5 (two-way holidays) are merged into `main`, pushed (`origin/main` = `643be66`), and the Worker is deployed (version `807dab4b-3d24-4d50-97f9-ae3291823313`). Plans 6 (self-development form) and 7 (sync panel) are not started. Plan 4 and 5 ship domain code and Worker routes; the import button itself does not exist yet, it belongs to plan 7.

## Verified facts
- `git rev-parse HEAD origin/main` both give `643be66cf41cea174a3fd091d11c39b38e7a7dd7`; one worktree only (`D:/mpp-planner`); no local `feat/*` branch. `origin/feat/mpp-import` still exists on GitHub (merged, not deleted).
- `sh scripts/check` passed on the plan 5 branch before the last small fix commit: 75 e2e passed, "all checks passed". The last commit `eaa8fd2` (empty holiday list) was verified by `node --test tests/unit/mpp-worker-client.test.js` only (59 pass).
- `js/app.js` has no `runImport`; `collectMppRecords`, `planImport`, `collectMppHolidays`, `planHolidayImport` exist in `js/domain/` and are unit-tested but called by nothing in the UI. Check: `grep -rn runImport js scripts` returns nothing.
- MPP holiday add (read-only capture 2026-12-14, `tests\fixtures\mpp\holiday-js.txt`): `POST /api/mission/holiday_add` multipart, fields `holiday_date` and `holiday_dt` (detail, required), no token, answers JSON `success` / `time_out` / `duplc` / other, never an id. `holiday_list` rows carry `href-val="<id>"` and BE `dd/mm/yyyy`; `holiday_dt` in the list is a detail filter. `holiday_del` takes `id`, no token.
- MPP unknown edit id gives HTTP 200, no `<form>`, swal "ไม่พบข้อมูลที่ต้องการดำเนินการ !". Only that text counts as not-found.
- Type 3 mission pages have no `type_vlntr_id`; stakeholder row index is 0-based (`stkhldr[n][col]`).
- `MPP_USER`/`MPP_PASS` are set in the machine environment; never print them. `scripts\mpp-capture.mjs` is read-only (run with `MSYS_NO_PATHCONV=1`).
- `gotchas.md` is 24,629 bytes, over the ~20 KB rule.

## Guesses, not yet proven
- `holiday_add` accepts `holiday_date` as BE `dd/mm/yyyy` (the datepicker format was not in the captured page; the list shows that format). Settle with the live acceptance below.
- MPP's empty holiday list has no "จำนวน N รายการ" label and shows the same "ไม่พบข้อมูล" row as an empty mission list. The unit test uses `tests\fixtures\mpp\mission4-list-empty.html` as a stand-in. Settle by capturing `holiday_list` for a year with no holidays.
- `holiday_del` of an id MPP no longer has answers something other than `success`; the app then keeps the holiday, so a holiday deleted by hand in MPP cannot be cancelled in the planner. Settle by a live delete of an unknown id.
- Each relay list/detail call signs in to MPP again; a full-year import may make hundreds of logins. Unknown whether MPP rate-limits. Settle with a first import of a small year.
- Type 1 edit through `stkhldr[n][col]` is accepted by real MPP; a ~60 MB upload passes Cloudflare and MPP; edit-with-file works for types 1 and 6 (refused with 400 via `EDIT_FILE_TYPES` in `js/domain/mpp-files.js`); MPP accepts a type 1 mission with zero stakeholder rows; `devslf_add` needs no `token` and was never write-tested.

## Ruled out and wrong turns
- React rewrite: cancelled; its branch, plan and memory were deleted.
- "Has image" from `#preview-img`: unusable (empty pages hold `/imgs/no-img.png`). Use URLs under `/files/mission<N>/`.
- Treating any page without an `id` as "not found": wrong.
- `npm ci` fails (`package-lock.json` out of sync, missing `picomatch@4.0.7`). In a worktree run `npm install` then `git checkout package-lock.json`.
- A first `/code-review high` call wasted ~52k tokens because the user's Thai question landed in the review-target slot. Pass a real branch or commit.
- `git branch -d` refuses a merged branch when an `origin/<branch>` exists that is behind; `git branch --merged main` proves it is merged, then `-D` is safe.

## Next step
Start plan 6: `D:\mpp-planner\docs\superpowers\plans\2026-12-13-06-self-development.md` (plan says Opus/high; user's quota rule suggests Opus 5.5 medium for planning-heavy work, Sonnet 5.5 medium for code from a clear plan). Method: `git worktree add ../mpp-planner-plan6 -b feat/mpp-self-development main`, `npm install`, `git checkout package-lock.json`, implement task by task with TDD, review each commit by reading its diff in the main session (no subagent), run `sh scripts/check` (about 8 minutes), one full `/code-review medium feat/...` before merging, merge `--no-ff`, push, `cd cloudflare/mpp-relay && npx wrangler deploy` when the Worker changed, remove worktree and branch. Then plan 7 (`...-07-sync-panel.md`, Sonnet/low), which also wires the import button and holiday import.

## Waiting on the user
- Live acceptance for plan 5 (writes to real MPP): on `http://localhost:4173`, signed in, set a future weekday with no tasks as a holiday; MPP's list must show it with detail `วันหยุด` and the planner row must read `อยู่ใน MPP แล้ว`; cancel it and it must vanish from MPP. If the add post needed other fields, journal it and fix `gotchas.md`.
- Other live tests only the owner may approve (create then delete at once): type 1 create/edit/delete; type 4 with 1 image; add image on edit; edit-only keeps image; PDF near 60 MB (type 1); video (type 6); type 3 create. Steps are in the plan 2 report list and the spec's "Live acceptance".
- Live import and any other write to production Firestore.
- Decide: delete or keep untracked `.taste-skill\` and `shots\` (leftovers of the cancelled React work); delete `origin/feat/mpp-import`; empty folder `D:\mpp-planner-round2` still needs manual deletion (Permission denied).
- Split `gotchas.md` into `gotchas\<area>.md` (over 20 KB).

## Files and places
- `D:\mpp-planner\js\app.js` — UI + Firestore wiring; `state.holidays` is a `Map` of holiday docs; `setWeekdayHoliday`, `sendHolidayToMpp`, `writeHolidayMpp`, `removeHoliday`.
- `D:\mpp-planner\js\domain\` — pure logic: `mpp-form.js` (schema), `mpp-sync.js`, `mpp-files.js`, `stakeholders.js`, `bangkok-time.js`, `mpp-import.js`, `mpp-holidays.js`, `mpp-relay-client.js`.
- `D:\mpp-planner\cloudflare\mpp-relay\src\` — Worker: `index.js` (routes incl. `/missions/list`, `/missions/detail`, `/holidays`, `/holidays/delete`), `mpp.js` (MPP client), `edit-page.js`, `multipart.js`, `auth.js`.
- `D:\mpp-planner\tests\unit\`, `tests\e2e\` (`mpp-holidays.spec.js`, `helpers.js` with `stubRelay`), `tests\rules\`, `tests\fixtures\mpp\` (de-identified MPP pages; raw captures only in gitignored `backups\mpp-fixtures\`).
- `D:\mpp-planner\docs\mpp-api.md` — API notes; `gotchas.md` — traps (read first); `journal\2026-12-13.md`.
- Global rules added this session in `C:\Users\PC\.claude\CLAUDE.md`: review cadence (light per-commit read, one full review before merge) and the Pro-quota model/effort defaults.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev.

## Changes made
- Committed and pushed to `main`: plan 4 (Bangkok time, list/detail endpoints, fiscal-year import planning), plan 5 (holiday rules, Worker holiday routes, relay client, Map of holiday docs, set/cancel/status UI, `collectMppHolidays`, docs/README/gotchas entry, fixtures), the rules-test shape pin, and the empty-holiday-list fix.
- Worker deployed twice this session: `b346693a-d0c5-44e5-8178-2045070c7660` (plan 4), then `807dab4b-3d24-4d50-97f9-ae3291823313` (plan 5).
- Deleted: worktrees `D:\mpp-planner-plan4`, `D:\mpp-planner-plan5` and their local branches.
- Uncommitted: this `HANDOFF.md` (rewritten); untracked `.taste-skill\` and `shots\` in `D:\mpp-planner`.
- Not done: no journal entry written for 2026-12-14.
