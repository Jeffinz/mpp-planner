# Self-Development ("การพัฒนาตนเอง") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The planner creates, edits, deletes and imports MPP self-development records as tasks with `mpp.kind: "development"`; a course of several days shows as a band above the calendar and uses no slot.

**Architecture:** Self-development is a separate MPP section, not mission type 7 (gotcha 2026-12-04). It gets its own schema (`DEVELOPMENT_FIELD_SCHEMA` in `js/domain/mpp-form.js`, bundled by the Worker), its own Worker routes under `/development`, and the same status vocabulary and save/delete decisions as missions (plan 1's `mpp-sync.js`). Files use MPP's own part names `file_cert` and `file_pic` through plan 2's streaming splice. The calendar treats a multi-day course (`endDate` after `date`) as a band, so slot and overlap rules ignore it.

**Tech Stack:** Vanilla ES modules, Firestore, Cloudflare Worker, `node --test`, Playwright + emulators.

**Spec:** `docs/superpowers/specs/2026-12-05-mpp-sync-and-redesign-design.md` — "การพัฒนาตนเอง" facts, "ลำดับการทำงาน › การพัฒนาตนเอง", `endDate` in "โครงสร้างข้อมูล", "UI/สถาปัตยกรรม", live acceptance 10–11. Index: `2026-12-13-mpp-sync-round2-index.md`. Depends on plans 1, 2 and 4.

## Global Constraints

- Endpoints (gotcha 2026-12-05): add form `/devlp/devslf_add`, edit form `/devlp/devslf_edit?id=`, posts `api/devlp/devslf_add` | `devslf_edit`, delete `api/devlp/devslf_del` `{id}`, list `api/devlp/devslf_list` (`dev_type_id`, `dev_name`, `yr_bg`, `page`).
- Fields: `yr_bg` (CE), `dev_name`, `time_b`/`time_e` (`HH:mm`; edit stores `HH:mm:ss`), `agncy`, `dev_type_id` (`DT-000001`–`DT-000004`, text from MPP's add page), `start_date`/`end_date` (`dd/mm/yyyy` BE), `location`, `benefit`, `spvr_name`, `spvr_pstn`. Required: all except `spvr_pstn`.
- Planner-owned on save: `dev_name` = task title; `start_date` = task `date`; `end_date` = task `endDate` or `date`; `time_b`/`time_e` = task times; `yr_bg` = `fiscalYear(date)`. Everything else from `values`.
- Files: `file_cert` PDF, 1, ≤ 60 MB; `file_pic` image, 1, ≤ 10 MB; sent under those names, never `pic[]`; never sent on edit when the record has files (409, same rule as missions) until proven live.
- `start_date ≠ end_date` → a band over the range above the calendar; no slot, no overlap rule. One day → a normal slot task, slot from `time_b`/`time_e` (`slotForTimes`, plan 4).
- Delete: confirm with the course title and its dates; MPP first; failure keeps the task.
- Statuses: `sending`/`sent`/`error`/`needs_check`/`missing`.
- `devslf_add`'s JS sends no `token`; this was never write-tested (spec risk 8). **Live acceptance 10–11 must pass before this branch merges to `main`** (GitHub Pages serves `main`).
- **Schema change → `npx wrangler deploy`** before live use. E2E never hits real MPP.

## Spec deviations

- **`yr_bg` is not a picker.** The spec says the year and type options come from MPP's add page; the plan computes `yr_bg` from the start date (spec "บันทึก": "ปีงบประมาณคำนวณจากงาน") and shows only `dev_type_id` as a choice.
- **One picker for both kinds.** The task modal's type picker gains a seventh option `การพัฒนาตนเอง` (value `development`) instead of a separate form. Storage still keeps `mpp.kind` and never writes `mpp.type` for a course, so gotcha 2026-12-04 ("not mission type 7") holds in data.
- **Band placement.** The spec says "แถบเหนือตารางปฏิทิน คลุมช่วงวัน"; the cancelled mockup (`docs/superpowers/specs/mockups/2026-12-05-redesign-mockup.html:842-847`) draws one strip per course above the grid with its date range. The plan follows the mockup: `#course-bands` above `.calendar`, one button per course overlapping the shown month. Day cells are not marked; ask นายท่านชาโดว์ if each covered day should also carry a marker.

## Open questions

- Whether `devslf_add`/`devslf_edit` need `token` and whether edit keeps files when none are sent (live acceptance 10). If a token is needed, read it from the add page as missions do (`parseHiddenToken`).
- The cert file's URL folder (the edit page shows `/files/devslf_pic/…` for the picture; the cert folder is unknown). `parseAttachmentUrls` is called with `/files/devslf_` as prefix to catch both until the fixture shows the cert path.
- How the list's date column prints a multi-day course (one date or a range). Import reads dates from the edit page, so only the id lookup after create depends on it.

## Review Focus

- A course from 30 Nov to 2 Dec must show in both November and December views — test in Task 3.
- A one-day course in the morning must block a full-day task on that day like any task, while a multi-day course blocks nothing — test in Task 3.
- An `end_date` before `start_date` must be refused before any write — test in Task 6.
- Switching the picker from a mission type to `การพัฒนาตนเอง` and back must not send mission fields with a course or course fields with a mission — test in Task 6.
- Importing a course already in the planner (bound by id) must update its end date and keep it a band — test in Task 7.

---

### Task 1: Capture devslf pages (read-only)

- [ ] **Step 1 (owner, live read-only, needs go-ahead):** capture `/devlp/devslf_add`, `/devlp/devslf_edit?id=<an existing id>`, a `POST /api/devlp/devslf_list` page (add `/api/devlp/devslf_list` to `scripts/mpp-capture.mjs`'s allowed POST list, with its unit test first) and the devslf add page's script. De-identify into `tests/fixtures/mpp/devslf-add.html`, `devslf-edit.html`, `devslf-list-fragment.html`, `devslf-js.txt` (note: token or not, file part names, success statuses). Commit — `test: add MPP self-development fixtures`.

---

### Task 2: Development schema and assembly (shared domain)

**Files:**
- Modify: `js/domain/mpp-form.js`
- Modify: `js/domain/mpp-files.js` — `developmentFileRules()`
- Test: `tests/unit/mpp-form.test.js`, `tests/unit/mpp-files.test.js`

**Interfaces:**
- `DEVELOPMENT_FIELD_SCHEMA: Array<field>` in add-page order with the add page's Thai labels (fixture); `dev_type_id` `{ kind: "select", options: "form" }`; `benefit` textarea.
- `DEVELOPMENT_AUTO_FIELDS = new Set(["yr_bg", "dev_name", "start_date", "end_date", "time_b", "time_e"])`
- `assembleDevelopment({ task, values }): { entries, missing }` and `assembleDevelopmentEdit({ task, values })` (same rule as plan 1's `assembleEdit`: empty scalars sent as `""`, unknown edit-page keys kept).
- `isAllowedDevelopmentField(name): boolean` (schema names).
- `developmentFileRules(): Array<{ field: "file_cert" | "file_pic", kind: "cert" | "image", accept, max: 1, maxBytes }>`; `attachmentsFrom` gains a variant `developmentAttachmentsFrom(urls)` choosing `cert` for `.pdf`, else `image`.

- [ ] **Step 1: Write the failing tests** — a one-day task gives `start_date` = `end_date` = `"10/11/2569"`; a task with `endDate: "2026-11-12"` gives `end_date` `"12/11/2569"`; `yr_bg` `"2027"`; `dev_name` from `project`; missing lists `agncy` etc. by label; `spvr_pstn` optional.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-form.test.js tests/unit/mpp-files.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: add the self-development schema`

---

### Task 3: Course bands in the calendar rules

**Files:**
- Modify: `js/domain/calendar.js` — `isCourseBand(task)`; `tasksOn` (`:106-110`) skips course bands
- Create: `js/domain/development.js` — `courseBandsIn(tasks, year, month)`, `courseRangeText(start, end)`
- Test: `tests/unit/calendar.test.js`, `tests/unit/development.test.js`

**Interfaces:**
- `isCourseBand(task): boolean` — `task.mpp?.kind === "development" && typeof task.endDate === "string" && task.endDate > task.date`.
- `courseBandsIn(tasks, year, month): Task[]` — bands whose `[date, endDate]` overlaps the month, sorted by `date`.
- `courseRangeText(start, end): string` — same month `3–5 พ.ย. 2569`; across months `30 พ.ย. – 2 ธ.ค. 2569`; across years `30 ธ.ค. 2569 – 2 ม.ค. 2570` (built from `MONTHS_SHORT`, `js/domain/calendar.js:37`).

- [ ] **Step 1: Write the failing tests** — the two Review Focus cases; `addBlockReason` ignores a band on its first day; `restBlockReason` ignores it too; the three range texts.
- [ ] **Step 2: Run** `node --test tests/unit/calendar.test.js tests/unit/development.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: treat multi-day courses as calendar bands`

---

### Task 4: Worker development client and routes

**Files:**
- Modify: `cloudflare/mpp-relay/src/mpp.js` — `developmentForm`, `createDevelopment`, `editDevelopment`, `deleteDevelopment`, `listDevelopment`
- Modify: `cloudflare/mpp-relay/src/index.js` — routes
- Test: `tests/unit/mpp-worker-client.test.js`, `tests/unit/mpp-worker-app.test.js`

**Interfaces:**
- `developmentForm({ id = null }): Promise<{ status: "success", fields, values, attachments } | { status: "not_found" }>` — `fields` = `parseFormOptions` of the add page (no id) or edit page; `values` from `parseEditForm` (edit only, else `{}`); `attachments` from `parseAttachmentUrls(html, "/files/devslf_", base)`.
- `createDevelopment({ entries, upload })` — GET add page (login check), POST `/api/devlp/devslf_add` with entries (no token unless Task 1 shows one) and the spliced file parts; on `success` find the id with `devslf_list` (`yr_bg`, `dev_name` = title) matching title and start date (via `parseDevelopmentRows`, `scripts/lib/mpp-parse.mjs:130`); return `{ status, mppId?, attachments? }`.
- `editDevelopment({ id, entries, upload })` — same fill-in and 409 rules as `editMission` (plan 1–2).
- `deleteDevelopment({ id })` — edit page check (`not_found`), then `POST /api/devlp/devslf_del` form-encoded `id`.
- `listDevelopment({ yr, page }): { count, rows: [{ id, title, dateText, typeText }] }`.
- Routes: `GET /development/list?yr&page`, `GET /development/form?id`, `POST /development` (multipart: `entries`, `manifest`, then `file_cert`/`file_pic` parts), `POST /development/edit` (adds `id`), `POST /development/delete` JSON `{ id }`. Manifest checked against `developmentFileRules()` by field.

- [ ] **Step 1: Write the failing tests** — each method's request path, body names (`file_cert`, `file_pic`, no `pic[]`, no `token`), id lookup by title + date, 409 on edit with files, `not_found` paths, 400 for a field outside `isAllowedDevelopmentField`.
- [ ] **Step 2: Run** both files — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: create, edit, delete and list self-development in the relay`

---

### Task 5: Relay client methods

**Files:**
- Modify: `js/domain/mpp-relay-client.js`
- Test: `tests/unit/mpp-relay-client.test.js`

**Interfaces:**
- `developmentForm({ id })`, `sendDevelopment({ entries, files = [] })`, `editDevelopment({ id, entries, files = [] })`, `deleteDevelopment({ id })`, `listDevelopment({ yr, page })`. `files` items are `{ field: "file_cert" | "file_pic", file: File }`; the manifest lists `{ field, name, type, size }`.

- [ ] **Step 1–4:** failing tests for URLs, part order and manifest → implement → PASS.
- [ ] **Step 5: Commit** — `feat: add self-development calls to the relay client`

---

### Task 6: Task modal and calendar for courses

**Files:**
- Modify: `index.html` — after the `#task-date` label (`:82-87`): `<label id="task-end-date-row" hidden>วันที่สิ้นสุด <span class="thai-date"><input type="text" id="task-end-date" inputmode="numeric" placeholder="วว/ดด/ปปปป (พ.ศ.)" autocomplete="off" /><button type="button" class="icon" data-pick="task-end-date" aria-label="เลือกจากปฏิทิน">📅</button></span></label>`; before `.calendar` (`:55`): `<div id="course-bands" class="course-bands"></div>`
- Modify: `js/app.js` — `populateMppTypes` (`:847-855`) adds `{ value: "development", label: "การพัฒนาตนเอง" }`; `renderMppFields` (`:1235`) picks `DEVELOPMENT_FIELD_SCHEMA` and `relay.developmentForm` for options when the picker says `development`; `saveTask` writes `mpp.kind`, `endDate`, and routes create/edit through the development relay methods; `deleteTask` uses `deleteDevelopment` and the course confirm text; `render` (`:141`) calls new `renderCourseBands()`; file inputs come from `developmentFileRules()` (two inputs, `#task-file-cert`, `#task-file-pic`)
- Modify: `js/domain/mpp-sync.js` — `mppDeletePlan` takes the kind into account: course text `` `ลบหลักสูตร "${title}" (${courseRangeText(date, endDate ?? date)}) ทั้งใน planner และใน MPP ใช่หรือไม่?` ``
- Modify: `css/style.css` — `.course-bands`, `.course-band` (existing tokens only)
- Test: `tests/e2e/mpp-development.spec.js` (create), `tests/unit/mpp-sync.test.js`

**Interfaces:**
- Task doc for a course: `{ id, date, endDate?, timeStart, timeEnd, slot: slotForTimes(...), project, mpp: { kind: "development", status, values, mppId?, attachments, sentAt? } }` — no `mpp.type`. `endDate` is omitted when equal to `date`.
- Band button text: `หลักสูตร · <title> · <courseRangeText> · <status text>`; click opens the task modal.
- `end_date` earlier than `date` → `blockMppSave("วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม")`.
- Day rules (`addBlockReason`) are skipped for a multi-day course; applied for a one-day course.

- [ ] **Step 1: Write failing e2e tests** — create one-day course → badge in a slot, request to `/development` carries `dev_name`, `start_date`, `end_date`, `yr_bg`, `file_pic` part; create 3-day course → `#course-bands` button with `3–5 พ.ย. 2569`, no badge in day cells, and a full-day task can still be added on those days; edit the range → band text changes and an edit request goes to `/development/edit`; delete with the course confirm text → `/development/delete`; end before start is refused; switching picker kinds sends only the chosen kind's fields; a bound course with a picture offers no picture input.
- [ ] **Step 2: Run** `sh scripts/test-e2e tests/e2e/mpp-development.spec.js` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the spec and `npm run check` — Expected: green. Desktop and mobile screenshots of a month with a band.
- [ ] **Step 5: Commit** — `feat: plan self-development courses in the planner`

---

### Task 7: Courses in the fiscal-year import

**Files:**
- Modify: `js/domain/mpp-import.js` — `collectMppRecords` reads `listDevelopment` (`yr` = `beYear − 543`) and `developmentForm({ id })` per row, producing records `{ kind: "development", mppId, title, values, attachments, dateText }`; `taskFieldsFromRecord` reads `start_date`/`end_date`/`time_b`/`time_e`/`dev_name`; `planImport` matches courses by `mppId` only (no round-1 courses exist) and applies the same `missing` rule to `kind: "development"`
- Test: `tests/unit/mpp-import.test.js`, `tests/e2e/mpp-import.spec.js`

- [ ] **Step 1: Write failing tests** — new course created as band (`endDate` set); a bound course's dates updated by MPP; a lost bound course → `missing`; e2e: import shows the band.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run check` — Expected: green.
- [ ] **Step 5: Commit** — `feat: import self-development records with the fiscal year`

---

### Task 8: Docs and deploy

**Files:**
- Modify: `docs/mpp-api.md` (`:113-128` devslf section: write results from live acceptance; relay routes), `README.md` ("การใช้งาน": courses and bands), `gotchas.md` (update the 2026-12-05 devslf entry with the token and file outcome; the band rule).

- [ ] **Step 1:** Update; `npm run check` — green; commit `docs: document self-development sync`.
- [ ] **Step 2 (owner go-ahead):** `npx wrangler deploy` from `cloudflare/mpp-relay/` (schema changed).

## Manual live acceptance (spec items 10 and 11) — gate before merging

From `http://localhost:4173` on this branch, owner signed in, deployed Worker. Title records `ทดสอบหลักสูตร planner — ลบได้`; delete each in the planner right after its check.

- [ ] 10. Create a one-day course with a picture and a certificate PDF. Expected: MPP's devslf list shows it with both files; the planner holds `mppId` and two attachments. If MPP answers without creating it, check for a token requirement (Open questions), fix, redeploy, retry. Edit the course's benefit text with no files → both files remain in MPP. Delete → gone from MPP and the planner.
- [ ] 11. Create a three-day course → MPP shows the start and end dates; the planner shows a band over the three days and no slot badge. Change the end date to four days → MPP and the band follow. Delete → gone from both.
- [ ] Journal results; if a token or file rule differed, update `gotchas.md` and `docs/mpp-api.md` before merging.
