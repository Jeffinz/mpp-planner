# Handoff: planner redesign, narrow-screen rail and task templates are live; waiting on the owner's live checks

Written: 2026-12-18 17:35 · Working directory: D:\mpp-planner (branch `main`, in step with `origin/main` at `86e7382` before this file's commit)

## Goal
The planner keeps Firestore equal to MPP for the current fiscal year while the page is open, adds weekends as MPP holidays named "วันหยุด", has a redesigned page the owner approved, and (new this session) lets the owner save a task's MPP form as a template and start new tasks from it. Done = the owner has seen the light run, the January weekend adds and the lease message working live, and has used a template on the real page.

## Where things stand
Everything is merged to `main` and pushed. The `templates` Firestore rule is deployed to production (`firebase deploy --only firestore:rules --project mpp-planner` printed "Deploy complete!"). Not started: impeccable detector pass, the two deferred template minors, the review nits listed below. Nobody has used templates on the live page yet.

## Verified facts
- `git log --oneline -3` on `main`: `86e7382` merge of `feat/task-templates`, `2192b2f` review fixes, `6dfd856` button rename. `git push origin main` printed `5559c38..86e7382`.
- Last full `sh scripts/check` (on the branch, before merge) printed unit 493 pass, rules 11 pass, e2e 130 passed and 1 failed. The failure was `mpp-edit-delete.spec.js:287` timing out in `beforeEach` at `waitForEvent("popup")` (helpers.js:61, the sign-in popup); the spec passed on rerun. The check before that printed "== all checks passed ==" (129 e2e).
- Narrow screens: below 900 px the sidebar starts as a rail unless the owner chose (`js/shell.js`, `NARROW`; `localStorage` key `sidebarRail` is written only by the owner's click or `[`). At 768 px the calendar went from about 496 to 692 px wide. Commit `1f34b4f`.
- Templates: Firestore collection `templates` (`{name, project, slot, timeStart, timeEnd, mpp: {type | kind, values}}`); pure code in `js/domain/templates.js` (`buildTemplate`, `seedFromTemplate`, `templateName`); UI in `js/app.js` section "task templates" (`#task-template`, `#btn-template-delete`, `#btn-save-template`, `setupMppSection(task, seed)`); e2e in `tests/e2e/task-templates.spec.js` (10 tests). A template keeps no date, end date, `mppId`, status or files.
- `templates` is deliberately not in `COLLECTIONS` in `js/app.js` (that list gates the first render and auto sync). Written in `gotchas/data-and-sync.md`.
- The button text is "เก็บเป็นแม่แบบ", not "บันทึก…": 51 e2e call sites click `getByRole("button", { name: "บันทึก" })`, a substring match, and a second button containing "บันทึก" made 66 tests fail.
- Latest `gh run list` entry: "pages build and deployment" `success`, 2026-12-18T10:21:13Z, branch `main`. I did not match it to the `86e7382` sha, and I did not open the live page.
- Earlier facts still hold: lease fix (`TAB_ID` in `sessionStorage` `syncTabId`), `node --test "tests/unit/**/*.test.js"` (directory form fails), `npm ci` fails (use `npm install` then `git checkout package-lock.json`), production rules are deployed by hand, `.superpowers/` is in `.gitignore`.

## Guesses, not yet proven
- Flaky sign-in in e2e (`signInOnly` popup never opens): now seen in `sync-panel.spec.js` (lease test), `mpp-edit-delete.spec.js` (twice, different tests) and once more in `task-templates.spec.js` (a 26 s `toBeVisible`, not reproduced in 3 repeats). Each passed on rerun. `helpers.js` already notes the cause is unproven. Test: capture a network trace of a failing sign-in.
- Low memory can kill `scripts/check`: free RAM was 1.4 GB of 15.9 GB during this session and the harness killed one run. A killed run leaves a Firestore emulator (java, port 4180) behind; I stopped the stray one (PID 18256). Test: before a check, `netstat -ano | grep -E ":(4180|4183|4184) "` should print nothing.
- The light run works live every 30 minutes (only a fake-clock e2e proved it). Test: "ซิงก์ล่าสุด" moves about 30 min with mode light.
- The "มีอีกหน้าซิงก์อยู่" message after a reload is gone (lease fix `8f57f25`). Not confirmed by the owner. Test: reload twice within a minute.
- `holiday_add` accepts BE `dd/mm/yyyy` and `holiday_del` answers sensibly for an unknown id. Test: the first real weekend add in January 2570.
- `loadReferenceField` leaves a field empty when the saved district or sub-district is not in the relay list: the e2e "a saved sub-district the relay no longer lists" passes against a stub, but I did not read the function and never tried it against real MPP.

## Ruled out and wrong turns
- Worker cron with a service account: dropped; do not build it.
- Rejected designs `feat/light-theme` and `D:\mpp-planner-light` are deleted; do not rebuild them.
- The owner has no design vocabulary and reacts to mockups; asking "which style?" in words failed repeatedly. Show side-by-side previews.
- Friendly copy was rejected ("ถ้อยคำเป็นมิตรไม่จำเป็น"); keep texts plain.
- Do not edit files or switch branches while `sh scripts/check` runs (it takes 11-15 min; run it in the background and wait for the notification). A new worktree needs the `node_modules` junction (see `gotchas/dev-and-deploy.md`).
- I built the template e2e tests after the code, so RED was never watched for those eight (a ledgered ruling). The two later tests (end time, unnamed doc) were RED first.
- The final template review was read by me alone, plus one `/code-review medium` run that found only nits. No independent fresh-context reviewer saw the whole branch beyond that.

## Next step
1. Ask the owner to try templates on https://jeffinz.github.io/mpp-planner/ : save one from a filled task, start a new task from it, delete it. If saving shows a failure toast, the production rules did not take; re-run the deploy and read the output.
2. Ask the owner for the three earlier live reports: the light run ("ซิงก์ล่าสุด" about 30 min after the last run, mode light), the lease message after a reload, and January 2570 weekends added once each. Record them in `journal/2026-12-18.md` (exists; append).
3. Ask whether the page looks right at 768-900 px now that the sidebar starts as a rail. The day panel still floats over more than half the calendar at 768 px; left as is.
4. Then, if wanted: the deferred template minors, the review nits, the flaky sign-in, and the impeccable detector pass (all below).

## Waiting on the user
- The template try-out and the three live reports above.
- Plan 6 and plan 5 live acceptance click-throughs (test course title `ทดสอบหลักสูตร planner — ลบได้`; delete each right after).
- Whether to fix the deferred template minors: saving twice makes two templates with the same label (no rename or overwrite); picking a template replaces everything already typed in the form, files included, without asking.
- Deferred review minors from earlier: release-lease failure shows a successful run as failed; a light run misses edits that change neither title nor date; sign-out mid-run does not cancel it; the holiday plan has no stale-edit guard; `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`; the mobile `#list` is not dimmed by the filter; sidebar counts and the hero count use different task sets; date chips fire no `input` event.

## Files and places
- `D:\mpp-planner\js\domain\templates.js` — template build and seed functions. `D:\mpp-planner\js\app.js` — template UI (search "task templates"), `setupMppSection`, `openTaskModal`, the `templates` snapshot in the listener block. `D:\mpp-planner\js\shell.js` — rail, now with the `NARROW` default.
- `D:\mpp-planner\tests\e2e\task-templates.spec.js`, `D:\mpp-planner\tests\unit\templates.test.js`, `D:\mpp-planner\tests\rules\firestore-rules.test.js`, `D:\mpp-planner\tests\e2e\planner-shell.spec.js` (new narrow-screen test).
- `D:\mpp-planner\docs\superpowers\plans\2026-12-18-task-templates.md` — the plan. `D:\mpp-planner\DESIGN.md` — look and ids. `D:\mpp-planner\gotchas.md` and `gotchas\*.md`; `D:\mpp-planner\journal\2026-12-18.md`.
- `D:\mpp-planner\scripts\check` (11-15 min, background), `scripts\test-e2e <spec>`, `scripts\test-rules`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev ; Firebase project `mpp-planner`.
- Screenshots from the 768-900 px look are in the scratchpad (`C:\Users\PC\AppData\Local\Temp\claude\s\417709375896\scratchpad\`) and may disappear; they are not needed.

## Changes made
- Committed and pushed to `main`: `.gitignore` entry, handoff cleanup, `fix: sidebar starts as a rail below 900 px`, the templates feature (4 commits plus merge `86e7382`), the templates docs.
- Production: `firestore.rules` released to `mpp-planner` with `"templates"` added to the allowed collections.
- Deleted: branches `fix/narrow-screen-rail` and `feat/task-templates` (merged), the plan's `.superpowers/sdd` workspace.
- Committed but not pushed: this `HANDOFF.md` and the last `journal/2026-12-18.md` line.

Start the next session with: `Read D:\mpp-planner\HANDOFF.md and continue from "Next step".`
