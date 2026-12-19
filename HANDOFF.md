# Handoff: planner is live; type 2 and 3 form fields and the type 3 cooperation-type conditions are merged, nobody has sent them to MPP yet

Written: 2026-12-19 19:00 · Working directory: D:\mpp-planner (branch `main`, in step with `origin/main` at `54dffb6` before this file's commit)

## Goal
The planner keeps Firestore equal to MPP for the current fiscal year while the page is open, adds weekends as MPP holidays named "วันหยุด", has a redesigned page the owner approved, lets the owner save a task's MPP form as a template and start tasks from it, and (this session) shows MPP's own form fields for mission types 1-3, and for type 3 shows and requires the block of the cooperation type picked. Done = the owner has seen the light run, the January weekend adds and the lease message working live, has used a template, and has sent a type 2 and a type 3 mission from the real page.

## Where things stand
Everything is merged to `main` and pushed. Latest: `type_cprtn_id` conditions for type 3 (branch `feat/type3-cprtn-conditions`, merged as `54dffb6`, worktree and branch deleted). Earlier this session: the owner said the type 1-3 forms looked wrong; I compared `tests/fixtures/mpp/mission{1,2,3}-edit.html` with `MPP_FIELD_SCHEMA` and fixed type 3 (partner select and three conditional blocks, `feedback`) and type 2 (`media_link`), with show/require/send rules driven by `when` in the schema. Not started: `msn1_id`, type 1 `level_pblc_decs`, the deferred template minors, the review nits, the impeccable detector pass.

## Verified facts
- `git log --oneline -3` on `main`: `54dffb6` merge of `feat/type3-cprtn-conditions`, `21017d4` its gotchas note, `a65a819` its feature. `git push origin main` printed `27be483..54dffb6`; `git rev-parse HEAD origin/main` gave the same hash twice.
- Last full `sh scripts/check` (on `feat/type3-cprtn-conditions`, before merge): rules 11 pass, e2e 134 passed (12.0 min), log line "== all checks passed ==" (the unit count was not read; unit tests of `mpp-form` were 48 pass). The check before it (on `fix/type-2-3-form-fields`) had 130 passed and 1 failed: `mpp-import.spec.js:119`, `#app` hidden after sign-in; the spec passed 10 of 10 on rerun.
- Live add pages, read-only capture on 2026-12-19 (`MSYS_NO_PATHCONV=1 node scripts/mpp-capture.mjs /mission/mission3_add /js_script/mission/mission3_add.js /mission/mission2_add /js_script/mission/mission2_add.js`): type 3 `prtnr_id` is a `<select>` with PN-000001 ภาครัฐ, PN-000002 ภาคประชาสังคม, PN-000003 ผู้นำท้องถิ่น, PN-000004 อื่น ๆ. The validator (`partrChck`) requires `pulic_sector` for 01, `civil_society` for 02, `prtnr_othr` for 04, nothing more for 03. `tpcprntChck`: `type_cprtn_id` TC-000001 requires `obj_space`, `trgt_space`, `prtcpnt_space` (digits); TC-000002 requires `obj_cprtn`, `prtnr_id`, `trgt_cprtn`, `prtcpnt_cprtn`. The captured files are in `D:\mpp-planner\backups\mpp-fixtures\2026-12-19T09-53-07-534Z\` (gitignored, hold the real session's pages; do not commit).
- Type 3 cooperation blocks: `when: { field: "type_cprtn_id", value }` on seven fields (TC-000001 → `obj_space`, `trgt_space`, `prtcpnt_space`; TC-000002 → `obj_cprtn`, `prtnr_id`, `trgt_cprtn`, `prtcpnt_cprtn`), all required there; the partner blocks hang off `prtnr_id`, so they vanish with it. `syncConditionalFields` places a new field after the nearest schema field above it that has a control, and `newConditionalControl` builds `prtnr_id` as a select from `mppFormFields` (the loaded option lists, reset per render). Tests: `tests/unit/mpp-form.test.js` ("each cooperation type requires, and sends, only its own fields"), `tests/e2e/mpp-send.spec.js` ("type 3 shows the block of the cooperation type picked, in MPP's order"); `FORM_OPTIONS` in `tests/e2e/helpers.js` now lists `type_cprtn_id`.
- Type 3 partner blocks: `when: { field: "prtnr_id", value }` on the three fields in `js/domain/mpp-form.js`; `appliesTo` there; `syncConditionalFields` in `js/app.js`. Tests: `tests/unit/mpp-form.test.js` (appliesTo, required and sent only for the matching partner, edit), `tests/e2e/mpp-send.spec.js` ("type 3 shows the partner block…"), `tests/e2e/mpp-edit-delete.spec.js` ("a reopened type 3 task shows…", which goes red when `renderMppFields` stops passing `values` to `syncConditionalFields`; I checked that).
- The "หัวข้อ/กิจกรรมประสานความมือ" label on type 3 is MPP's own typo (fixture line 129), not ours.
- Earlier facts still hold: templates (`js/domain/templates.js`, `templates` rule deployed to production, button text "เก็บเป็นแม่แบบ" because 51 e2e sites click a button named "บันทึก" by substring), sidebar rail below 900 px, lease fix (`TAB_ID` in `sessionStorage` `syncTabId`), `node --test "tests/unit/**/*.test.js"` (directory form fails), `npm ci` fails (use `npm install` then `git checkout package-lock.json`), production rules are deployed by hand, `.superpowers/` is in `.gitignore`.

## Guesses, not yet proven
- Sending type 2 or 3 to real MPP works with the new fields. `prtnr_id` is now required under TC-000002 (from MPP's `tpcprntChck`, never sent live). Test: the owner sends one of each from the page (test title with a "ลบได้" note) and deletes it right after.
- Reopening a saved type 3 task on the real page shows the partner block. Covered only by a stubbed e2e.
- Flaky sign-in in e2e (`signInOnly` popup never opens, or `#app` stays hidden): seen again this session in `mpp-import.spec.js:119`; passes on rerun. `tests/e2e/helpers.js` notes the cause is unproven. Test: capture a network trace of a failing sign-in.
- Low memory can kill `scripts/check`, leaving a Firestore emulator (java, port 4180) behind. Test: before a check, `netstat -ano | grep LISTENING | grep -E ":(4180|4183|4184) "` should print nothing (TIME_WAIT lines are harmless).
- The light run works live every 30 minutes (only a fake-clock e2e proved it); the "มีอีกหน้าซิงก์อยู่" message after a reload is gone; `holiday_add` accepts BE `dd/mm/yyyy`. None confirmed live by the owner.
- `loadReferenceField` leaves a field empty when the saved district or sub-district is not in the relay list: tested against a stub only.
- I did not check that the GitHub Pages build of `27be483` succeeded or that the live page shows the new fields.

## Ruled out and wrong turns
- Worker cron with a service account: dropped; do not build it.
- Rejected designs `feat/light-theme` and `D:\mpp-planner-light` are deleted; do not rebuild them.
- The owner has no design vocabulary and reacts to mockups; asking "which style?" in words failed repeatedly. Friendly copy was rejected; keep texts plain.
- In Git Bash, `node scripts/mpp-capture.mjs /mission/…` fails ("refused C:/Program Files/Git/mission/…") because Git Bash rewrites a leading `/`. Prefix `MSYS_NO_PATHCONV=1`.
- `tests/unit/mpp-form.test.js` has mixed LF and CRLF endings; a multi-line `old_string` can fail to match, and a `sed -i` line range shifts after inserts. Use the Edit tool and `grep -n` before `sed`.
- A `sed` rename in `tests/unit/mpp-form.test.js` hit the existing `COOPERATION_FIELDS` constant (a clash made the file fail to load); the new test uses `SPACE_ONLY` and `COOPERATION_ONLY`. Grep a name before choosing it.
- Do not edit files or switch branches while `sh scripts/check` runs (11-15 min; run it in the background). A new worktree needs the `node_modules` junction (`gotchas/dev-and-deploy.md`); remove it with `cmd //c "rmdir <worktree>\\node_modules"` before `git worktree remove`.

## Next step
1. Ask the owner to try on https://jeffinz.github.io/mpp-planner/ : a type 3 task (pick a partner, fill its block, save, reopen), a type 2 task with a media link, and a template (save one from a filled task, start a new task from it, delete it). Also check that the GitHub Pages build of `54dffb6` succeeded and that switching the cooperation type clears the old block. If saving a template shows a failure toast, the production rules did not take; re-run `firebase deploy --only firestore:rules --project mpp-planner`.
2. Ask for the three earlier live reports: the light run ("ซิงก์ล่าสุด" about 30 min after the last run, mode light), the lease message after a reload, January 2570 weekends added once each. Append them to `journal/2026-12-19.md` (exists).
3. Ask whether the page looks right at 768-900 px (the day panel still floats over more than half the calendar at 768 px).
4. Then, if wanted, in this order: `msn1_id` for types 2 and 3 (needs a relay endpoint listing type 1 missions), type 1 `level_pblc_decs`, the deferred template minors, the flaky sign-in, the impeccable detector pass.

## Waiting on the user
- The live try-outs in steps 1-3 above.
- Plan 6 and plan 5 live acceptance click-throughs (test course title `ทดสอบหลักสูตร planner — ลบได้`; delete each right after).
- Whether to fix the deferred template minors: saving twice makes two templates with the same label (no rename or overwrite); picking a template replaces everything already typed in the form, files included, without asking.
- Deferred review minors from earlier: release-lease failure shows a successful run as failed; a light run misses edits that change neither title nor date; sign-out mid-run does not cancel it; the holiday plan has no stale-edit guard; `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`; the mobile `#list` is not dimmed by the filter; sidebar counts and the hero count use different task sets; date chips fire no `input` event.

## Files and places
- `D:\mpp-planner\js\domain\mpp-form.js` — schema (`MPP_FIELD_SCHEMA`), `appliesTo`, `assembleMission`, `assembleEdit`. `D:\mpp-planner\js\app.js` — `renderMppFields`, `syncConditionalFields`, `syncOutsideAgencyField`, `mppProgress`, template UI (search "task templates").
- `D:\mpp-planner\tests\fixtures\mpp\` — captured MPP pages (edit pages for types 1-6, add pages for 1 only). `D:\mpp-planner\scripts\mpp-capture.mjs` — read-only capture; needs `MPP_USER` and `MPP_PASS` in the environment (they are set on this machine).
- `D:\mpp-planner\tests\unit\mpp-form.test.js`, `D:\mpp-planner\tests\e2e\mpp-send.spec.js`, `D:\mpp-planner\tests\e2e\mpp-edit-delete.spec.js`, `D:\mpp-planner\tests\e2e\helpers.js` (`FORM_OPTIONS` now lists `prtnr_id`).
- `D:\mpp-planner\gotchas\mpp-forms.md` — 2026-12-19 entry on types 2 and 3 (19.5 KB, near the 20 KB limit: split it into `gotchas/<area>.md` before adding more). `D:\mpp-planner\journal\2026-12-19.md`. `D:\mpp-planner\docs\mpp-api.md` — API notes; its type 1 field table has no type 2 or 3 table.
- `D:\mpp-planner\scripts\check` (11-15 min, background), `scripts\test-e2e <spec>`, `scripts\test-rules`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev ; Firebase project `mpp-planner`.

## Changes made
- Committed and pushed to `main`: cooperation-type conditions (`a65a819`, `21017d4`, merge `54dffb6`); earlier: schema fix for types 2 and 3 (`6947692`), partner blocks with `when` (`61b51c4`), reopen test (`1880cfc`), three merge commits.
- Deleted: branches `fix/type-2-3-form-fields`, `feat/type3-partner-fields`, `test/type3-partner-reopen`, `feat/type3-cprtn-conditions` and their worktrees.
- Not yet committed: this `HANDOFF.md` and the new line in `journal/2026-12-19.md`.
- Not in git: `D:\mpp-planner\backups\mpp-fixtures\2026-12-19T09-53-07-534Z\` (gitignored raw captures).

Start the next session with: `Read D:\mpp-planner\HANDOFF.md and continue from "Next step".`
