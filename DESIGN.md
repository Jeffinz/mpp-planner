<!-- ABOUTME: Design system of the Work Planner page: palette, type, layout, components, motion, rules. -->
<!-- ABOUTME: Source of truth for the look is css/style.css (tokens in :root); this file explains the choices. -->
# Work Planner design

One person plans work on a computer and opens the page mostly to see the whole month: which days are full, which can still take work. The page is in Thai. Mode: operate (a tool, not a landing page).

## Look in one paragraph

A navy sidebar and one white calendar card on a blue contour-line backdrop. In December and January the backdrop turns festive: snow, white contour lines, and a string of lights along the card's top edge. Colour carries meaning (mission type, load, holiday); decoration stays on the backdrop and never inside the card.

## Tokens

All colours, spacing and radii are CSS custom properties in `:root` of `css/style.css`. `tests/unit/css-tokens.test.js` fails if a `var(--x)` has no definition.

| Role | Token | Value |
|---|---|---|
| Sidebar, headings, full-day fill | `--navy` | `#0b1a45` |
| Primary action, focus accent | `--blue` | `#1b3a9e` |
| Page backdrop base | `--ink` | `#c9d8f2` |
| Card surface | `--paper` | `#ffffff` |
| Hairlines | `--line`, `--line-soft`, `--line-strong` | `#cfdaf2`, `#e3eaf8`, `#9fb4e0` |
| Muted text | `--muted` | `#3d4a68` |
| Holiday | `--holiday`, `--holiday-ink`, `--holiday-edge` | amber wash, dark brown text |
| Error | `--danger` | `#b3261e` |
| Free-day count | `--ok` | `#2f7d32` |

Mission types keep one colour each, used only as a dot beside the task name: `--t1` blue, `--t2` violet, `--t3` teal, `--t4` magenta, `--t5` green, `--t6` amber, `--t0` grey (self-development, unknown). Text contrast on white is at least 4.5:1.

Spacing steps: 4, 8, 12, 16, 24, 32 px. Radii: 6 (small), 10 (controls), 16 (sheets), 20 (calendar card).

## Type

Mitr for headings and numbers (month, day numbers, counts); Sarabun for everything else. Sentence case, no all-caps. Body 16px; calendar task names 14px; time and meta 12px.

## Layout

Three columns: sidebar, stage (calendar card), day panel.

- Sidebar is 272px, or a 76px icon rail. Toggle with the button or the `[` key; the choice is kept in `localStorage` (`sidebarRail`). It holds the add button, the type and unsent filters, and the four navigation tiles. It never shows a scrollbar.
- The day panel is 348px and exists only while a day is selected. Close with the ✕ button, Esc, or by selecting the same day again. From 1280px up it is its own column and the calendar drops the "วันนี้" and "เต็ม" labels and tightens padding. Below 1280px it floats over the right edge instead, so the calendar keeps its width.
- Inside the card, top to bottom: month and year selects with previous and next buttons; the month hero; course bands; weekday row; the weeks.
- Below 768px the calendar and day panel are replaced by the plain `#list` rows. Checked at 1024px; widths between 768 and 900px are not checked.

## Components

**Month hero.** Two counts ("วันเต็มแล้ว", "วันที่ยังรับงานได้") and one bar segment per working day. Working day: not a weekend and not a holiday. Full means morning and afternoon both hold a task; a full-day task fills both. A segment is full (navy), half (half navy) or free (outline). Clicking a segment selects that day.

**Week blocks.** Each week is one rounded sheet of seven cells. A cell has a header (day number, "วันนี้", a two-square load gauge, "เต็ม") and its tasks below. Weekends are striped blue; holidays are amber with a pill showing the planner-only name, or "วันหยุด" when unnamed. Today's number sits in a blue circle. The selected day has a navy header and a navy frame.

**Task row.** Start time, a type-colour dot, the name. A hollow dot means MPP does not hold the task yet. A small dot at the right shows `needs_check`, `error` or `missing`; a sent task shows none. A task the day rules would refuse has a red outline.

**Filters.** Choosing a type or "ยังไม่ส่ง MPP" dims non-matching tasks to 28% opacity; nothing is hidden. Counts cover the shown month.

**Day panel.** Holiday banner when relevant; sections for morning, afternoon and full day; a dashed add button per half day; one button that sets or cancels the rest day. The rest-day toggle lives here, not on the day number.

**Task form.** Two panes. Left: date (with "วันนี้" and "พรุ่งนี้" chips), slot, times, name, mission type. Right: a sticky progress bar ("กรอกครบ N จาก M ช่อง", a jump to the next empty required field), the MPP fields, files and MPP status. The footer says how many required fields remain; saving is always allowed. A new task also shows "เริ่มจากแม่แบบ" (`#task-template`, with `#btn-template-delete`) above the date; picking a template fills name, slot, times and the MPP fields but keeps the date. "บันทึกเป็นแม่แบบ" (`#btn-save-template`) in the footer saves the current form as a template. A template keeps no date, end date or MPP id.

**Holiday manager.** Date, optional name (max 40 characters), list with name, date, MPP status, rename and delete. The name is stored only in the planner (`holidays/{date}.name`); MPP always receives "วันหยุด".

## Motion

Motion answers an action: sidebar collapse, progress bar fill, button press. The string of lights twinkles faintly in festive months only. `prefers-reduced-motion` turns transitions off.

## Rules

- Colour means something. Type colour appears only as the dot; status colour only on status marks.
- No friendly filler copy. Error and confirm texts say what happened and what to do.
- Keep every id and class the e2e tests use (`#task-mpp-status`, `.daynum`, `.calendar .badge`, `.cell.rest`, `.hol-row` and others). Grid task rows stay `.badge` buttons.
- Keyboard: every control is a real button or input; focus is visible (3px ring); after selecting or closing a day, focus returns to that day's number.
- One source of truth: load and counts come from `js/domain/calendar.js` (`dayLoad`, `monthLoad`, `filterCounts`); the UI only draws them.
