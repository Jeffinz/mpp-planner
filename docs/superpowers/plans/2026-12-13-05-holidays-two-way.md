# Two-Way Holidays Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A weekday holiday set in the planner is added to MPP with its MPP id stored; cancelling it deletes it from MPP after a confirmation; the fiscal-year import brings MPP's holidays into the planner as `source: "mpp"`.

**Architecture:** The Worker gains `GET /holidays`, `POST /holidays`, `POST /holidays/delete`. Because `holiday_add` returns no id, the Worker scans `holiday_list` for the holiday's CE year and picks the one row whose Buddhist-era `dd/mm/yyyy` date matches. Pure rules (date format, id lookup, removal plan, import plan) live in a new `js/domain/mpp-holidays.js`, shared by the app and the Worker. The app keeps holiday docs in a `Map` so their `source` and `mpp` fields are available to the UI.

**Tech Stack:** Vanilla ES modules, Firestore, Cloudflare Worker, `node --test`, Playwright + emulators.

**Spec:** `docs/superpowers/specs/2026-12-05-mpp-sync-and-redesign-design.md` — "วันหยุด", `holidays/{isoDate}` data shape, "API ของ relay". Index: `2026-12-13-mpp-sync-round2-index.md`. Depends on plan 4 (`fiscalYearRange`, import controls, `runImport`).

## Global Constraints

- `holidays/{iso}` gains `source: "planner" | "mpp"` and `mpp: { id?, status: "sent" | "needs_check" | "error", message? }`.
- Setting a holiday: Firestore first, then `POST /holidays` with date `dd/mm/yyyy` BE and detail `วันหยุด`; success → scan `holiday_list` of that year for the id. No id or `duplc` → `needs_check` with a message; the holiday stays in the planner.
- Cancelling: confirm → with `mpp.id` → `holiday_del`; success → delete the Firestore doc; failure → keep the doc and its status, say so. A holiday without an id (from MPP or `needs_check`) warns that MPP must be checked by hand.
- `holiday_list` rows carry `href-val="<id>"` and BE `dd/mm/yyyy` dates; `holiday_del` takes `{id}`, no token (gotcha 2026-12-05). `holiday_list`'s `yr` is the CE year of the holiday; an empty `yr` returns every year (`docs/mpp-api.md:189-190`).
- Import over Oct–Sep reads `holiday_list` for both CE years the fiscal year spans and keeps dates inside the range: new dates → `source: "mpp"` with `mpp.id`; existing dates → `mpp.id` filled in.
- Weekend working-day marks (`workdays`) never go to MPP.
- Dates in `Asia/Bangkok`, string-based (plan 4).
- E2E never hits real MPP. Worker deploy before live use.

## Spec deviations

- **Legacy holidays** (docs written before this plan, no `source`, no `mpp`) were never sent to MPP. Cancelling one deletes it in the planner only, with a plain confirm, unless an import has since filled its `mpp.id`. The spec does not cover them.
- **Imported holidays on days that hold tasks.** `restBlockReason` (`js/domain/calendar.js:134-138`) forbids a user from marking such a day; the import writes the holiday anyway (spec: imports warn, never block) and the day's tasks get plan 4's `conflict` mark.
- **`error` holidays** have no retry button; cancelling and setting the day again is the retry. The spec names the status but no retry path.

## Open questions

- **`holiday_add`'s field names and whether it needs a token.** Neither the spec nor `docs/mpp-api.md:107-111` lists them; the list filter uses `holiday_dt`. Task 1 captures MPP's holiday page and its JS (read-only). The plan assumes `holiday_dt` and `detail` plus a token read like the mission add page, and pins whatever the capture shows in a test.
- The page that holds the add form (`/mission/holiday_list` is assumed; only `/mission/holiday_edit?id=` is documented).

## Review Focus

- Two MPP holidays on the same date (one added by hand in MPP) must give `needs_check`, never the wrong id — test in Task 2.
- A holiday added on 31 Dec must be looked up in that year's list, and one on 1 Jan in the next — test in Task 2.
- Cancelling a holiday while MPP is down must leave it set and still marked `sent` — test in Task 5.
- Toggling a weekend working day must make no relay call — test in Task 5.
- Import must not overwrite the `source` of a planner holiday that MPP also lists — test in Task 3.

---

### Task 1: Capture the holiday pages (read-only)

**Files:**
- Create: `tests/fixtures/mpp/holiday-list-fragment.html`, `tests/fixtures/mpp/holiday-page.html`, `tests/fixtures/mpp/holiday-js.txt`

- [ ] **Step 1 (owner, live read-only, needs go-ahead):** with `scripts/mpp-capture.mjs`, POST-capture `/api/mission/holiday_list` (`page=1`), GET `/mission/holiday_list` and the holiday page's script under `/js_script/mission/` (name from the page's `<script src>`). De-identify; note in `holiday-js.txt` the add post's field names, whether it sends `token`, and its success/duplicate statuses. Commit — `test: add MPP holiday page fixtures`.

---

### Task 2: Holiday rules (domain)

**Files:**
- Create: `js/domain/mpp-holidays.js`
- Test: `tests/unit/mpp-holidays.test.js`

**Interfaces:**
- `HOLIDAY_DETAIL = "วันหยุด"`
- `holidayListYear(iso: string): string` — CE year of the date (`iso.slice(0, 4)`).
- `findHolidayId(rows: Array<{ holidayDate, id }>, iso: string): { id: string } | { problem: "none" | "ambiguous" }` — compares `formatMppDate(iso)` with each row's `holidayDate`.
- `holidayRemovePlan(doc | undefined, iso: string, thaiDate: string): { mode: "mpp" | "local", confirmText: string }` — texts:
  - with `mpp.id`: `` `ยกเลิกวันหยุด ${thaiDate} ทั้งใน planner และใน MPP ใช่หรือไม่?` ``
  - `source: "mpp"` or `needs_check`, no id: `` `ยกเลิกวันหยุด ${thaiDate} ใน planner ใช่หรือไม่? ไม่มี id ของวันนี้ใน MPP ให้ตรวจและลบใน MPP เอง` ``
  - otherwise: `` `ยกเลิกวันหยุด ${thaiDate} ใช่หรือไม่?` `` (same as today's text, `js/app.js:701`)
- `planHolidayImport({ holidays: Map<string, object>, rows, beYear }): { writes: Array<{ iso, data }>, summary: { found, created, bound } }` — rows outside `fiscalYearRange(beYear)` dropped; new → `{ date, source: "mpp", mpp: { id, status: "sent" } }`; existing without that id → `{ ...doc, mpp: { ...doc.mpp, id, status: "sent" } }` keeping its `source` (legacy docs get `source: "planner"`); existing with the id → no write.

- [ ] **Step 1: Write the failing tests** — `findHolidayId` single, none, ambiguous; `holidayListYear("2026-12-31")` `"2026"`, `("2027-01-01")` `"2027"`; the three confirm texts; import: new, bind existing planner holiday (source kept), already bound (no write), out-of-range row dropped.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-holidays.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: add MPP holiday rules`

---

### Task 3: Worker holiday client and routes

**Files:**
- Modify: `cloudflare/mpp-relay/src/mpp.js` — add `listHolidays`, `addHoliday`, `deleteHoliday`
- Modify: `cloudflare/mpp-relay/src/index.js` — routes
- Modify: `js/domain/mpp-relay-client.js` — `listHolidays({ yr })`, `addHoliday({ date, detail })`, `deleteHoliday({ id })`
- Test: `tests/unit/mpp-worker-client.test.js`, `tests/unit/mpp-worker-app.test.js`, `tests/unit/mpp-relay-client.test.js`

**Interfaces:**
- Client: `listHolidays({ yr }): Promise<Array<{ id, holidayDate, detail }>>` — every page of `POST /api/mission/holiday_list` (`yr`, `holiday_dt: ""`, `page`), parsed by `parseHolidayRows` (`scripts/lib/mpp-parse.mjs:156`).
- Client: `addHoliday({ date, detail }): Promise<{ status: "success", id } | { status: "needs_check", message } | { status: string, message? }>` — posts the fields Task 1 found with `formatMppDate(date)`; on `success` lists `holidayListYear(date)` and applies `findHolidayId`; `none`/`ambiguous` → `needs_check` with `` `เพิ่มใน MPP แล้วแต่หา id ไม่ได้ (${problem})` ``; `duplc`/`dup_snd` → `needs_check`.
- Client: `deleteHoliday({ id }): Promise<{ status }>` — `POST /api/mission/holiday_del` form-encoded `id`.
- Routes: `GET /holidays?yr=2026` (4-digit CE, 2000–2100), `POST /holidays` JSON `{ date: "YYYY-MM-DD", detail? }` (detail default `HOLIDAY_DETAIL`, ≤ 200 chars), `POST /holidays/delete` JSON `{ id }`.

- [ ] **Step 1: Write the failing tests** — add posts the BE date and then lists the CE year; the found id is returned; ambiguous → `needs_check`; delete is form-encoded; app 400s for `date: "10/11/2569"` and `yr=2570`.
- [ ] **Step 2: Run** the three files — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: add and delete MPP holidays through the relay`

---

### Task 4: Holiday docs as a Map

**Files:**
- Modify: `js/app.js` — `state.holidays` (`:56`), holidays snapshot (`:1432-1439`), `onAuthChange` reset (`:1474`), `renderHolidayList` (`:743-746`: `[...state.holidays.keys()]`)
- Test: existing e2e suite (behaviour unchanged)

**Interfaces:**
- `state.holidays: Map<string, { date, source?, mpp? }>` keyed by ISO date. `calendar.isRest` (`js/domain/calendar.js:101-104`) keeps working because it only calls `holidays.has(iso)`; add a unit test in `tests/unit/calendar.test.js`: `isRest accepts a Map of holiday docs`.

- [ ] **Step 1: Write the failing unit test** above. Run `node --test tests/unit/calendar.test.js` — Expected: PASS already (documents the contract; commit it with this task).
- [ ] **Step 2: Implement** the Map; run `npm run check` — Expected: green (no behaviour change).
- [ ] **Step 3: Commit** — `refactor: keep holiday documents, not just their dates`

---

### Task 5: Planner flows — set, cancel, status

**Files:**
- Modify: `js/app.js` — `toggleRest` (`:673-698`, weekday branch `:694-697`), `removeHoliday` (`:700-703`), `addHolidayFromPicker` (`:734-737`), `renderHolidayList` (`:752-769`); new `sendHolidayToMpp(iso)` and `writeHolidayMpp(iso, mpp)` (transaction-guarded like `writeTaskMpp`, `:1286-1301`, so a cancelled holiday is not recreated)
- Modify: `css/style.css` — status text in `.hol-row`
- Modify: `tests/e2e/helpers.js` — `relayRoute` gains `/holidays`, `/holidays/delete`
- Test: `tests/e2e/mpp-holidays.spec.js` (create)

**Interfaces:**
- Consumes: Task 2 and Task 3 functions.
- New holiday doc: `{ date: iso, source: "planner" }`, then `mpp` merged after the relay answer.
- Holiday list row status texts: `sent` → `อยู่ใน MPP แล้ว`; `needs_check` → the message; `error` → `` `ส่งเข้า MPP ไม่สำเร็จ: ${message}` ``; `source: "mpp"` adds `จาก MPP`.
- Failure toast on cancel: `` `ลบวันหยุดใน MPP ไม่สำเร็จ วันหยุดยังอยู่: ${message}` ``.

- [ ] **Step 1: Write failing e2e tests**:
  - `setting a weekday holiday adds it to MPP and stores its id` — stub `POST /holidays` → `{ status: "success", id: "h-1" }`; the request body is `{ date: "2026-11-11", detail: "วันหยุด" }`; the holiday list row reads `อยู่ใน MPP แล้ว`.
  - `an id MPP cannot find leaves the holiday set and needing a check`.
  - `cancelling asks, deletes in MPP, then in the planner` — confirm text `ยกเลิกวันหยุด 11 พฤศจิกายน 2569 ทั้งใน planner และใน MPP ใช่หรือไม่?`; delete body `{ id: "h-1" }`; the cell is no longer `rest`.
  - `a failed MPP delete keeps the holiday` — stub 502 → cell still `rest`; toast as above.
  - `a weekend working-day toggle never calls the relay`.
- [ ] **Step 2: Run** `sh scripts/test-e2e tests/e2e/mpp-holidays.spec.js` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the spec and `npm run check` — Expected: green.
- [ ] **Step 5: Commit** — `feat: keep planner holidays in step with MPP`

---

### Task 6: Holidays in the fiscal-year import

**Files:**
- Modify: `js/domain/mpp-import.js` — `collectMppHolidays({ relay, beYear }): Promise<rows>` (both CE years of `fiscalYearRange(beYear)`)
- Modify: `js/app.js` — `runImport` (plan 4) reads holidays after missions, then commits holiday writes (`setDoc(doc(db, "holidays", iso), data)`) in the same batches; the summary adds `` ` · วันหยุดใหม่ ${created} · ผูก id ${bound}` ``
- Test: `tests/unit/mpp-import.test.js`, `tests/e2e/mpp-import.spec.js`

- [ ] **Step 1: Write failing tests** — unit: both years requested (`2026` and `2027` for BE 2570); e2e: `import adds MPP holidays and binds the planner's own` (one new, one existing), and a rerun writes nothing new.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run check` — Expected: green.
- [ ] **Step 5: Commit** — `feat: import MPP holidays with the fiscal year`

---

### Task 7: Docs and deploy

**Files:**
- Modify: `docs/mpp-api.md` (holiday section `:104-111`: add-post fields from Task 1; relay routes), `README.md` (holiday bullets `:38-39`), `gotchas.md` (add-post field names and token rule once confirmed).

- [ ] **Step 1:** Update; `npm run check` — green; commit `docs: document two-way holidays`.
- [ ] **Step 2 (owner go-ahead):** `npx wrangler deploy` from `cloudflare/mpp-relay/`.

## Manual live acceptance (spec item 8)

From `http://localhost:4173`, owner signed in, deployed Worker. Use a weekday with no tasks well in the future.

- [ ] Set it as a holiday. Expected: MPP's holiday list shows the date with detail `วันหยุด`; the planner's holiday list reads `อยู่ใน MPP แล้ว` and the doc holds `mpp.id`.
- [ ] Cancel it in the planner and confirm. Expected: gone from MPP's list and from the planner.
- [ ] If the add post needed fields other than Task 1's, journal it and fix `gotchas.md` before merging.
