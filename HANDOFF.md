# Handoff: planner is live; type 2 and 3 form fields were fixed this session, nobody has sent them to MPP yet

Written: 2026-12-19 18:00 · Working directory: D:\mpp-planner (branch `main`, in step with `origin/main` at `27be483` before this file's commit)

## Goal
The planner keeps Firestore equal to MPP for the current fiscal year while the page is open, adds weekends as MPP holidays named "วันหยุด", has a redesigned page the owner approved, lets the owner save a task's MPP form as a template and start tasks from it, and (this session) shows MPP's own form fields for mission types 1-3. Done = the owner has seen the light run, the January weekend adds and the lease message working live, has used a template, and has sent a type 2 and a type 3 mission from the real page.

## Where things stand
Everything is merged to `main` and pushed. This session: the owner said the type 1-3 forms looked wrong; I compared `tests/fixtures/mpp/mission{1,2,3}-edit.html` with `MPP_FIELD_SCHEMA` and fixed type 3 (partner select and three conditional blocks, `feedback`) and type 2 (`media_link`), with show/require/send rules driven by `when` in the schema. Not started: `msn1_id`, type 1 `level_pblc_decs`, the type 3 `type_cprtn_id` conditions, the deferred template minors, the review nits, the impeccable detector pass.

## Verified facts
- `git log --oneline -4` on `main`: `27be483` merge of `test/type3-partner-reopen`, `1880cfc` its test, `7910d87` merge of `feat/type3-partner-fields`, `61b51c4` its feature. `git push origin main` printed `7910d87..27be483`.
- Last full `sh scripts/check` (on `feat/type3-partner-fields`, before merge): unit 498 pass, rules 11 pass, e2e 132 passed, log line "== all checks passed ==". The check before it (on `fix/type-2-3-form-fields`) had 130 passed and 1 failed: `mpp-import.spec.js:119`, `#app` hidden after sign-in; the spec passed 10 of 10 on rerun. The last merge (`27be483`) added one e2e test and was verified with `scripts/test-e2e tests/e2e/mpp-edit-delete.spec.js` (15 passed), not a full check.
- Live add pages, read-only capture on 2026-12-19 (`MSYS_NO_PATHCONV=1 node scripts/mpp-capture.mjs /mission/mission3_add /js_script/mission/mission3_add.js /mission/mission2_add /js_script/mission/mission2_add.js`): type 3 `prtnr_id` is a `<select>` with PN-000001 ภาครัฐ, PN-000002 ภาคประชาสังคม, PN-000003 ผู้นำท้องถิ่น, PN-000004 อื่น ๆ. The validator (`partrChck`) requires `pulic_sector` for 01, `civil_society` for 02, `prtnr_othr` for 04, nothing more for 03. `tpcprntChck`: `type_cprtn_id` TC-000001 requires `obj_space`, `trgt_space`, `prtcpnt_space` (digits); TC-000002 requires `obj_cprtn`, `prtnr_id`, `trgt_cprtn`, `prtcpnt_cprtn`. The captured files are in `D:\mpp-planner\backups\mpp-fixtures\2026-12-19T09-53-07-534Z\` (gitignored, hold the real session's pages; do not commit).
- Type 3 partner blocks: `when: { field: "prtnr_id", value }` on the three fields in `js/domain/mpp-form.js`; `appliesTo` there; `syncConditionalFields` in `js/app.js`. Tests: `tests/unit/mpp-form.test.js` (appliesTo, required and sent only for the matching partner, edit), `tests/e2e/mpp-send.spec.js` ("type 3 shows the partner block…"), `tests/e2e/mpp-edit-delete.spec.js` ("a reopened type 3 task shows…", which goes red when `renderMppFields` stops passing `values` to `syncConditionalFields`; I checked that).
- The "หัวข้อ/กิจกรรมประสานความมือ" label on type 3 is MPP's own typo (fixture line 129), not ours.
- Earlier facts still hold: templates (`js/domain/templates.js`, `templates` rule deployed to production, button text "เก็บเป็นแม่แบบ" because 51 e2e sites click a button named "บันทึก" by substring), sidebar rail below 900 px, lease fix (`TAB_ID` in `sessionStorage` `syncTabId`), `node --test "tests/unit/**/*.test.js"` (directory form fails), `npm ci` fails (use `npm install` then `git checkout package-lock.json`), production rules are deployed by hand, `.superpowers/` is in `.gitignore`.

## Guesses, not yet proven
- Sending type 2 or 3 to real MPP works with the new fields. Test: the owner sends one of each from the page (test title with a "ลบได้" note) and deletes it right after.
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
- The type 3 e2e stub gives `type_cprtn_id` no options, so it stays a text box: fill it as text (as the reopen test does) or `selectOption` times out.
- Do not edit files or switch branches while `sh scripts/check` runs (11-15 min; run it in the background). A new worktree needs the `node_modules` junction (`gotchas/dev-and-deploy.md`); remove it with `cmd //c "rmdir <worktree>\\node_modules"` before `git worktree remove`.
- Not built, on purpose: `type_cprtn_id` show/require rules (the owner chose the partner blocks first).

## Next step
1. Ask the owner to try on https://jeffinz.github.io/mpp-planner/ : a type 3 task (pick a partner, fill its block, save, reopen), a type 2 task with a media link, and a template (save one from a filled task, start a new task from it, delete it). If saving a template shows a failure toast, the production rules did not take; re-run `firebase deploy --only firestore:rules --project mpp-planner`.
2. Ask for the three earlier live reports: the light run ("ซิงก์ล่าสุด" about 30 min after the last run, mode light), the lease message after a reload, January 2570 weekends added once each. Append them to `journal/2026-12-19.md` (exists).
3. Ask whether the page looks right at 768-900 px (the day panel still floats over more than half the calendar at 768 px).
4. Then, if wanted, in this order: `type_cprtn_id` conditions for type 3 (reuse `when`; the rules are in the facts above), `msn1_id` for types 2 and 3 (needs a relay endpoint listing type 1 missions), type 1 `level_pblc_decs`, the deferred template minors, the flaky sign-in, the impeccable detector pass.

## Waiting on the user
- The live try-outs in steps 1-3 above.
- Plan 6 and plan 5 live acceptance click-throughs (test course title `ทดสอบหลักสูตร planner — ลบได้`; delete each right after).
- Whether to fix the deferred template minors: saving twice makes two templates with the same label (no rename or overwrite); picking a template replaces everything already typed in the form, files included, without asking.
- Deferred review minors from earlier: release-lease failure shows a successful run as failed; a light run misses edits that change neither title nor date; sign-out mid-run does not cancel it; the holiday plan has no stale-edit guard; `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`; the mobile `#list` is not dimmed by the filter; sidebar counts and the hero count use different task sets; date chips fire no `input` event.

## Files and places
- `D:\mpp-planner\js\domain\mpp-form.js` — schema (`MPP_FIELD_SCHEMA`), `appliesTo`, `assembleMission`, `assembleEdit`. `D:\mpp-planner\js\app.js` — `renderMppFields`, `syncConditionalFields`, `syncOutsideAgencyField`, `mppProgress`, template UI (search "task templates").
- `D:\mpp-planner\tests\fixtures\mpp\` — captured MPP pages (edit pages for types 1-6, add pages for 1 only). `D:\mpp-planner\scripts\mpp-capture.mjs` — read-only capture; needs `MPP_USER` and `MPP_PASS` in the environment (they are set on this machine).
- `D:\mpp-planner\tests\unit\mpp-form.test.js`, `D:\mpp-planner\tests\e2e\mpp-send.spec.js`, `D:\mpp-planner\tests\e2e\mpp-edit-delete.spec.js`, `D:\mpp-planner\tests\e2e\helpers.js` (`FORM_OPTIONS` now lists `prtnr_id`).
- `D:\mpp-planner\gotchas\mpp-forms.md` — new 2026-12-19 entry on types 2 and 3 (17.6 KB before, under the 20 KB limit but close). `D:\mpp-planner\journal\2026-12-19.md`. `D:\mpp-planner\docs\mpp-api.md` — API notes; its type 1 field table has no type 2 or 3 table.
- `D:\mpp-planner\scripts\check` (11-15 min, background), `scripts\test-e2e <spec>`, `scripts\test-rules`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev ; Firebase project `mpp-planner`.

## Changes made
- Committed and pushed to `main`: schema fix for types 2 and 3 (`6947692`), partner blocks with `when` (`61b51c4`), reopen test (`1880cfc`), three merge commits.
- Deleted: branches `fix/type-2-3-form-fields`, `feat/type3-partner-fields`, `test/type3-partner-reopen` and their worktrees.
- Committed but not pushed: this `HANDOFF.md`, the `gotchas/mpp-forms.md` entry and `journal/2026-12-19.md`.
- Not in git: `D:\mpp-planner\backups\mpp-fixtures\2026-12-19T09-53-07-534Z\` (gitignored raw captures); scratchpad logs of the two checks (disposable).

Start the next session with: `Read D:\mpp-planner\HANDOFF.md and continue from "Next step".`
