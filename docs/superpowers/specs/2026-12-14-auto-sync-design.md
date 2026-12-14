# Auto sync: MPP is the only source of truth

Date: 2026-12-14 · Status: draft, waiting for approval by นายท่านชาโดว์

## Intent and why
The planner today holds two kinds of rows: rows imported from MPP and rows made only in the planner. The owner wants one system. MPP becomes the only source of truth; the planner shows what MPP holds. While the planner is open in a browser, it syncs itself, so nobody presses a sync button. When the planner is closed, nothing runs (the owner does not want background work).

## Decisions (from นายท่านชาโดว์)
- Trigger: the app itself, in the open page. It syncs when the page opens and then every 30 minutes while the page stays open. No Cloudflare cron, no Worker change, no service account.
- A "run now" button in the sync panel starts the same run.
- Range: missions and self-development courses of the current fiscal year (whole year).
- Conflicts: MPP always wins. Each run makes the Firestore rows for that year equal to MPP, including deleting rows MPP no longer has. Edits made in the planner already write to MPP first (plans 1–2); if the MPP write fails, the next run restores the MPP version.
- Fiscal year change: rows of earlier fiscal years that a run already synced stay in Firestore for looking back. A run only updates and deletes rows of the current fiscal year; it never touches other years.
- Every task belongs in MPP: no planner-only kinds exist, so "delete what MPP lacks" applies to all rows of the current year.
- Old data (one time, at rollout): delete every existing planner task, then fill from MPP. Irreversible, so it needs a Firestore export first (see Constraints).
- Weekends: each run makes sure every Saturday and Sunday of the current month exists as a holiday in MPP, named "วันหยุด" (`HOLIDAY_DETAIL`). Other months are not touched. A weekend day marked as a working day in the planner (`workdays`) is skipped. If the owner later turns that day back into a rest day, the next run adds it to MPP. If the owner marks a weekend day as working that MPP already holds as a holiday, the app deletes that holiday from MPP (`holiday_del`); this is the one place the planner overrides MPP, because the planner holds the owner's intent for working days. No approval from anyone is needed; the relay uses the owner's own MPP account.
- Two kinds of run. Light run (every 30 minutes while open): read only the MPP lists, which give `{id, title, dateText, typeText}` per row, and fetch the detail of only the rows that are new or whose title or date changed, and delete rows that left the list. Full run (on page open and on "run now"): read every row's detail. Reason: the lists carry no modified time, so an edit that changes only a time or another detail field is invisible to a light run and shows up at the next full run. The owner accepted this delay. A visible small status bar shows progress and failures without blocking edits.
- Planner edits reach MPP at once (existing write-through). MPP edits reach the planner at the next run: on page open, at most 30 minutes later while open, or on "run now".

## Approaches considered
- Page-driven sync (chosen after the owner said no background runs). Reuses the existing import code in `js/app.js` (`runImport`, `writeImport`, `planImport`) and the owner's Firebase sign-in, which already passes `firestore.rules`. No new secrets.
- Worker cron + Firestore REST + service account. Rejected by the owner: running while the page is closed is not needed, and it adds JWT code and a key to guard.
- Worker cron with Cloudflare KV snapshot, or GitHub Actions timer. Rejected earlier (rewrites app reads; second place for the MPP password).

## Goals
- While the page is open, the task list equals MPP for the current fiscal year within 30 minutes, and at once after open or "run now".
- Current-month weekends exist in MPP as holidays, once each.
- A failed run changes nothing half-way that the next run cannot repair.

## Non-goals
- No merge of planner-only rows: nothing survives that MPP lacks.
- No sync of other fiscal years.
- No background sync with the page closed.

## Anti-goals (failure even if it works)
- Deleting planner data without a verified export.
- Creating duplicate weekend holidays in MPP, a system other people use.
- A run that reads half of MPP, then deletes the rest of Firestore.
- Two open tabs or devices running at once and fighting over the same rows.

## Constraints
- Every MPP read finishes before the first Firestore delete or write; a failed read writes nothing (rule already in the import code).
- Firestore batch limit: 500 writes per commit; a year over 500 writes needs several batches, and no test covers two batches yet.
- One MPP detail request per mission, in series. The timer must not start a run while one is still going.
- The owner sometimes has several tabs or devices open (computer and phone), so the lock is real: a lease record in Firestore, and a run that finds a lease younger than 5 minutes skips. (Owner's answer; the 5 minutes is the builder's call.)
- Builder's call: a row whose planner write is still pending (`sending`, `needs_check`) is left alone until its MPP write settles, so a run cannot overwrite an edit in flight.
- Two tabs: one run at a time across tabs. The run records a start time in Firestore (the existing last-import record) and a second tab skips if a run started within a short window.
- A sleeping laptop just resumes at the next tick; a run also starts on open.
- Before the wipe: a Firestore export exists and นายท่านชาโดว์ confirmed. `npm run backup` fails under owner-only rules, so the export needs another way.
- A December 2569 course belongs to FY2570 (`yr_bg` 2027).
- Existing gotcha: whole-doc `set` on import overwrites planner-side fields (see `gotchas.md`). With MPP always winning this is intended, but check no field that must survive (for example the "sending" status of an unfinished write) is lost wrongly.

## Decided shape
1. On page load after sign-in, and every 30 minutes, start a run unless one is active.
2. Read MPP fully for the current fiscal year (missions, courses, holidays); abort on any failure with no write.
3. Plan the difference with Firestore, then write: upsert changed rows, delete rows MPP lacks (matched by `mppId`), in batches of up to 500.
4. Compute this month's Saturdays and Sundays in Bangkok time; add to MPP the ones missing from the MPP holiday list.
5. Record last run time and result in the sync panel's existing last-import record.
6. First rollout: export, one-time wipe of old tasks, then the first run fills Firestore.

## Left to the builder
- How to turn the current import (which skips rows and never deletes) into a mirror with deletion, reusing `planImport` rather than copying it.
- The run lock across tabs.
- Wording of the sync panel: its button becomes "run now" (a full run). A small non-blocking status bar shows "syncing 12/80" and "sync failed, next run will retry".
- How a light run compares a list row with the stored task (title and date), and what the type-1 status column adds.
- Tests: unit tests on the plan logic (including delete and 501 writes); e2e on the open-page run with relay stubs; one live check of weekend creation in MPP.

## Open questions for นายท่านชาโดว์
1. Answered by the owner's data (`mpp-data.json`, read 2026-12-04): MPP already held every Saturday and Sunday of August to December 2026, named as holidays, not January 2027. The run dedupes by date; the live check must confirm the name and date format of those rows before the first write. The owner added them by hand; no one else or other system does. Auto sync replaces that manual work, and no second writer exists to collide with.
2. Backup before the wipe: decided, a download button in the sync panel that saves tasks, holidays and workdays as one JSON file.
