# Handoff: planner redesign merged and pushed; waiting on the owner's live checks

Written: 2026-12-17 (after the redesign push) · Working directory: D:\mpp-planner (branch `main`, in step with `origin/main` at `e616286`)

## Goal
The planner keeps Firestore equal to MPP for the current fiscal year while the page is open, adds weekends as MPP holidays named "วันหยุด", and (new this session) has a redesigned page the owner approved. Done = the owner has seen the light run, the January weekend adds and the lease message working live, and is happy with the new page in daily use.

## Where things stand
The redesign is merged to `main` (`e616286`), pushed, and GitHub Pages built it (`gh run list` showed `success` for run 50082822274). The owner looked at it locally and said "merge เลย". Auto sync (from the 2026-12-14 handoff) is unchanged and still waiting on its live checks. Not started: impeccable detector pass, a look at widths 768-900 px, and the small review nits below.

## Verified facts
- `git log --oneline -3` on `main`: `e616286` merge of `feat/planner-redesign`, `db4254b` panel floats below 1280 px, `cc7f0e2` DESIGN.md. `git push origin main` printed `8f57f25..e616286`.
- `sh scripts/check` on the branch before merge printed "== all checks passed ==": lint clean, unit 488, e2e 120 (about 10.6 min). After the merge I ran only `npx eslint .` (clean) and the unit tests (488 pass).
- New files: `js/shell.js` (sidebar rail in `localStorage` key `sidebarRail`, `[` key, festive backdrop switch), `DESIGN.md`, `tests/e2e/planner-shell.spec.js`, `docs/superpowers/plans/2026-12-17-planner-redesign.md` (has a "Deviations" list), `docs/design/planner-redesign-mockup.html` (throwaway approved mockup, reference only).
- New pure functions in `js/domain/calendar.js` with unit tests in `tests/unit/calendar.test.js`: `isFestiveMonth`, `dayLoad`, `monthLoad`, `addDays`, `taskType`, `isSentToMpp`, `matchesFilter`, `filterCounts`.
- Rest-day toggle moved from the day number (`.daynum` now selects the day) to the day panel button `#day-toggle-rest`; e2e helper `toggleRestDay(page, day)` in `tests/e2e/helpers.js` does it. Holiday docs may carry an optional `name` (planner only; MPP still gets "วันหยุด"); `firestore.rules` accepts any field.
- Below 1280 px the day panel floats over the calendar; from 1280 px it is a third column. Screenshot at 1024 px was readable. Below 768 px the old `#list` rows replace the calendar and panel (not redesigned).
- Facts from the 2026-12-17 17:37 handoff still hold: lease fix (`TAB_ID` in `sessionStorage` `syncTabId`), 24-hour time selects, gotchas split into `gotchas/*.md`, production rules deployed by hand, `node --test "tests/unit/**/*.test.js"` (directory form fails), `npm ci` fails (use `npm install` then `git checkout package-lock.json`), MPP had 48 holidays Aug-Dec 2569 and none in Jan 2570, first full run "พบ 70 · อัปเดต 70 · สร้าง 0 · ลบ 0".

## Guesses, not yet proven
- Flaky e2e `sync-panel.spec.js` "a second page skips while the lease is held": failed once in a full check, passed 3 reruns. Guess: the test writes the lease after `page.reload()`, so the page starts its own run first. Test: seed the lease before the reload; run the spec 5 times.
- The "มีอีกหน้าซิงก์อยู่" message after a reload is gone (lease fix `8f57f25`). Not confirmed by the owner. Test: reload twice within a minute.
- The light run works live every 30 minutes (only a fake-clock e2e proved it). Test: "ซิงก์ล่าสุด" moves about 30 min with mode light.
- `holiday_add` accepts BE `dd/mm/yyyy` and `holiday_del` answers sensibly for an unknown id. Test: the first real weekend add in January 2570.
- The live deployed page looks like the local one. I checked only the Pages workflow status, not the page.

## Ruled out and wrong turns
- Worker cron with a service account: dropped; do not build it.
- Two earlier designs were rejected: `feat/light-theme` (css only) and the "ระวางแผนที่" build in `D:\mpp-planner-light` (uncommitted). Do not merge or reuse them.
- The owner has no design vocabulary and reacts to mockups; asking "which style?" in words failed repeatedly. Show side-by-side previews.
- Friendly copy was rejected ("ถ้อยคำเป็นมิตรไม่จำเป็น"); keep texts plain.
- Holiday names in early mockups were invented; the data had none. The owner chose a planner-only optional name.
- A rename with `setDoc(..., {merge:true})` can recreate a deleted holiday; it uses `updateDoc` now.
- Do not edit files while `sh scripts/check` runs. A new worktree needs the `node_modules` junction (see `gotchas/dev-and-deploy.md`).

## Next step
1. Ask the owner for the three live reports: the light run ("ซิงก์ล่าสุด" about 30 min after the last run, mode light), the lease message after a reload, and January 2570 weekends added once each. Record them in `journal/2026-12-17.md` (already written for the redesign; append).
2. Ask whether the live page looks right on the owner's screen sizes; if they use 768-900 px, look at it and fix.
3. Then, if wanted: the review nits (dim the mobile `#list` by filter and make the sidebar counts and hero count use the same task set; date chips fire an `input` event) and the impeccable detector pass.

## Waiting on the user
- The three live reports above.
- Whether to delete the rejected worktree `D:\mpp-planner-light` and branch `feat/light-theme` (I did not delete them).
- Whether to add `.superpowers/` to `.gitignore` or delete it (untracked; holds throwaway mockups and a visual-companion server state).
- Plan 6 and plan 5 live acceptance click-throughs (test course title `ทดสอบหลักสูตร planner — ลบได้`; delete each right after).
- Deferred review minors from earlier: release-lease failure shows a successful run as failed; a light run misses edits that change neither title nor date; sign-out mid-run does not cancel it; the holiday plan has no stale-edit guard; `mppTypeOf` gives NaN for an `mpp` with neither `kind` nor `type`.

## Files and places
- `D:\mpp-planner\DESIGN.md` — the look, tokens, layout, rules to keep (e2e ids and classes).
- `D:\mpp-planner\css\style.css` — all styles; tokens in `:root`. `D:\mpp-planner\index.html` — shell, dialogs. `D:\mpp-planner\js\app.js` — render functions (`renderGrid`, `renderHero`, `renderDayPanel`, `renderSideFilters`, task progress, holiday list). `D:\mpp-planner\js\shell.js` — rail and festive switch.
- `D:\mpp-planner\docs\superpowers\plans\2026-12-17-planner-redesign.md` — plan and deviations. `D:\mpp-planner\docs\design\planner-redesign-mockup.html` — reference mockup.
- `D:\mpp-planner\scripts\check` (about 11 min, run in background), `scripts\test-e2e <spec>`, `scripts\test-rules`.
- `D:\mpp-planner\tests\e2e\planner-shell.spec.js` (new), `tests\e2e\mpp-holidays.spec.js` (holiday names), `tests\e2e\sync-panel.spec.js` (lease).
- `D:\mpp-planner\gotchas.md` (index) and `gotchas\*.md`; `D:\mpp-planner\journal\2026-12-17.md`.
- Production app: https://jeffinz.github.io/mpp-planner/ ; Worker: https://mpp-relay.k-khemkhao.workers.dev ; Firebase project `mpp-planner`.
- Leftovers on this machine: folder `D:\mpp-planner-ui` (worktree already removed from git; the folder could not be deleted, "Device or resource busy"; safe to delete once nothing holds it); background tasks `b9o821mnu` (http-server port 4185 serving the old rejected worktree) and `bdqmy82ao` (visual-companion server, port 58375) are still running.

## Changes made
- Committed and pushed to `main`: the whole redesign (12 commits, merge `e616286`).
- Uncommitted: this `HANDOFF.md`, `journal/2026-12-17.md`, two new entries in `gotchas/dev-and-deploy.md` and `gotchas/data-and-sync.md`. Untracked: `.superpowers/`.
- Deleted: branch `feat/planner-redesign` and its worktree registration. Not deleted: `D:\mpp-planner-light`, `feat/light-theme`.

Start the next session with: `Read D:\mpp-planner\HANDOFF.md and continue from "Next step".`
