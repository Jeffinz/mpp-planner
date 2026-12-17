# Planner redesign (calendar shell, forms, festive theme)

Status: phases 1-7 built and committed; phase 8 (full check, code review, DESIGN.md) next. Compactions on this plan: 1.
Branch/worktree: `feat/planner-redesign` at `D:\mpp-planner-ui` (from `main` a6b7af6). The old `feat/light-theme`
worktree (`D:\mpp-planner-light`) holds a rejected design; do not merge it.

## Source of truth for the look
`docs/design/planner-redesign-mockup.html` — throwaway static mockup approved by the owner after ~50 iterations.
Open it in a browser (it has a demo switch for save/sync ok/fail and a pattern switcher). Copy tokens and CSS from it;
do not copy its mock data, mock JS, the pattern switcher or the demo bar. Its holiday names and example select
options are mock only.

## Approved decisions (do not re-open)
- Shell: 3 columns `sidebar | main | day panel`. Sidebar expanded 272px (glass tiles on navy with contour lines) or
  collapsed 76px icon rail (`[` key or `‹` button; state kept in localStorage). Day panel 348px, hidden (0px) until a
  day is selected; closes with ✕, Esc, or clicking the selected day again.
- Main: backdrop = blue gradient + white contour lines + snow flakes + string of lights ("festive") shown only in
  December and January; other months show the same contour backdrop in blue without snow/lights. The calendar sits
  inside ONE white rounded card on that backdrop.
- Month summary hero above the calendar: "N วันเต็มแล้ว" (days with morning AND afternoon busy; a FULL_DAY task
  counts as both) and "N วันที่ยังรับงานได้" (working days not full: free all day + free half day), a one-cell-per-
  working-day bar (full / half / empty, click selects the day), footer with counts. Working day = not weekend rest and
  not holiday.
- Calendar: week blocks (one rounded sheet per week), 7 columns, no morning/afternoon rows. Each day cell: header
  (day number, "วันนี้" mark, two-square morning/afternoon gauge, "เต็ม" when full), then tasks as plain rows (start time,
  colour dot by MPP type, name, hollow dot if not yet sent to MPP), hairline separators, no boxes. Weekends striped
  blue, holidays amber with a name pill (planner-only name, else "วันหยุด"). Selected day: dark header + frame.
- Type filter (sidebar): dims other tasks to 28%, does not hide them. "ยังไม่ส่ง MPP" card toggles an unsent filter.
- Day panel: whole task card clickable to edit; pencil/bin icon buttons on hover/focus (always shown on touch); morning
  and afternoon sections with dashed "+ เพิ่มงานช่วงเช้า/บ่าย"; holiday banner; button to set/cancel holiday (moves
  here from the old `.daynum` click).
- Task form: two panes. Left = date (+ วันนี้/พรุ่งนี้ chips), slot, times, title, type cards. Right = MPP fields with a
  sticky progress bar "กรอกครบ N จาก M ช่อง" + "ไปช่องที่ยังขาด"; footer text "บันทึกได้เลย · ส่งเข้า MPP ได้เมื่อ
  กรอกครบ (เหลือ N ช่อง)". Save has load/ok/fail states; edit shows MPP status banner and red text "ลบงานนี้".
- Holiday manager: date + optional name + list (name, date, MPP status, แก้ชื่อ, ลบ). The name is stored in the
  planner only (new optional `name` on `holidays/{iso}`); MPP still receives `HOLIDAY_DETAIL` ("วันหยุด").
- No friendly copy; keep real error/confirm texts from the existing code.
- Motion only answers actions; honour `prefers-reduced-motion`.

## Hard constraints from the code and tests
- Keep every id the app and e2e tests use (`#task-*`, `#btn-*`, `#sync-*`, `#holiday-*`, `#confirm-*`, `#toast-msg`,
  `#course-bands`, `#grid`, `#list` may go if nothing needs it — check tests first).
- Keep `.calendar`, `.cell`, `.cell.rest`, `.cell.pad`, `.daynum` (text = the day number only), `.badge` (button, text
  contains the project), `.badge.mpp-*`, `#course-bands button`, `.hol-row`, `.mpp-*` form classes.
- `.daynum` currently toggles a rest day; the tests that click it (`mpp-import.spec.js`) move to the panel button.
- Tests must keep their intent; update selectors only where the UI really moved.
- Every new CSS `var(--x)` must be defined (`tests/unit/css-tokens.test.js`).
- Check `firestore.rules` allows the new `holidays.name` field and the MPP import never overwrites it.

## Phases (commit after each; run the relevant tests; full `sh scripts/check` ~11 min in background, no edits meanwhile)
1. Shell + tokens: new `index.html` layout, `css/style.css` rewrite of base/sidebar/main/backdrop, sidebar collapse,
   month nav in the main header. App still works (old grid inside the new shell). 
2. Calendar: week blocks, day cell, gauge, holiday pill, course bands strip, weekday header, selection state.
3. Hero summary + `domain/calendar.js` pure functions with unit tests (`dayLoad`, `monthLoad`).
4. Day panel (replaces `#list`) incl. holiday toggle button; update `mpp-import.spec.js`.
5. Task modal two-pane + progress (wrap existing generated `#task-mpp-fields`; do not change its logic).
6. Holiday modal + name field (+ rules/import check), settings(sync) modal restyle, confirm dialog, toasts.
7. Type filter + unsent filter, keyboard navigation, festive months logic.
8. Fix e2e, run `sh scripts/check`, one `/code-review` pass, impeccable detector once, write DESIGN.md.
Do not merge or push without owner approval.

## Deviations from the plan (decided while building)
- Mobile (<768px) keeps the old `#list` rows; the day panel is desktop only (owner works on a computer).
- Task form keeps the `#task-mpp-type` select instead of type cards, so the e2e selectors stay valid.
- Day panel cards open the task on click; no pencil/bin icons (delete stays in the task form).
- Progress meter counts required MPP fields the form can read; stakeholder tables are not counted.
- Holiday `name` is a planner-only optional field; `firestore.rules` allows it and the MPP import keeps it (`...doc`).
