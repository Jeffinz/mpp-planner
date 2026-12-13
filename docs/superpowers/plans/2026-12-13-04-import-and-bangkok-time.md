# Fiscal-Year Import and Bangkok Time Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One button imports every MPP mission of a chosen Thai fiscal year into Firestore as planner tasks bound to their real `mppId` (MPP wins on conflict, lost ones become `missing`), and every date the app or Worker derives uses `Asia/Bangkok`.

**Architecture:** A new `js/domain/bangkok-time.js` owns "today", fiscal years and Thai timestamps; calendar date math switches to UTC-component arithmetic so the machine's zone never matters. The Worker gains `GET /missions/list` and `GET /missions/detail` (edit page values + detail page files). A pure `planImport` in `js/domain/mpp-import.js` turns Firestore tasks plus MPP records into a list of writes; `collectMppRecords` (relay injected) reads MPP completely before anything is written; `js/app.js` only runs the two and commits the writes in batches.

**Tech Stack:** Vanilla ES modules, `Intl.DateTimeFormat` with `timeZone`, Firestore `writeBatch`, Cloudflare Worker, `node --test`, Playwright (`timezoneId`) + emulators.

**Spec:** `docs/superpowers/specs/2026-12-05-mpp-sync-and-redesign-design.md` — "เวลาและเขตเวลา", "นำเข้าจาก MPP ตามปีงบประมาณ", "โครงสร้างข้อมูล", "การติดตั้ง/ดีพลอย". Index: `2026-12-13-mpp-sync-round2-index.md`. Depends on plan 1 (`parseEditForm`, `titleField`, `mppSaveAction` handling of `missing`) and plan 2 (`existingFiles`, `attachmentsFrom`).

## Global Constraints

- One zone: `Asia/Bangkok` for "today", fiscal year, holiday matching, formatting. Never `toISOString().slice(0, 10)`; never a local-zone `Date` to derive a task date (gotcha 2026-12-05). Task dates stay `YYYY-MM-DD`, times `HH:mm`.
- Event stamps (`sentAt`, `lastImportedAt`) are instants; they never decide a task's day.
- MPP `HH:mm:ss` shows and stores as `HH:mm`.
- Fiscal year: Oct–Sep; the UI picks a BE year, default = fiscal year of Bangkok's today; MPP's `yr_bg` = BE − 543 (gotcha 2026-12-03).
- Import order: types 1–6, every page of `mission<N>_list`; per row the edit page (all `values`) and the detail page (attachments, deduped).
- Matching: `mpp.mppId` first → MPP overwrites `values`, `attachments`, date, times, title; status `sent`. Else round-1 tasks without `mppId` matched by exact title + date + type, one-to-one only → fill `mppId`. Unmatched or many-to-one → no binding, `needs_check` with `อาจมีอยู่ใน MPP ให้ตรวจ`, nothing created twice, nothing deleted. Still unbound MPP record → new task.
- Slot from times: `08:30–12:00` MORNING, `13:00–16:30` AFTERNOON, `08:30–16:30` FULL_DAY; otherwise FULL_DAY if the range crosses noon (start < 12:00 < end), else MORNING if end ≤ 12:00, else AFTERNOON.
- Imported tasks obey holiday/overlap rules as warnings only: they are written and the calendar marks them.
- Bound tasks whose date lies in the imported fiscal year and whose `mppId` MPP no longer lists → `missing` (never deleted).
- Import reads MPP and writes Firestore only; never writes MPP; a rerun gives the same tasks.
- Progress and a summary (found / updated / created / missing / needs check) are shown.
- `mpp-data.json` is gitignored and not on GitHub Pages; import lands everything in Firestore. Its read-only rows are removed in plan 7, after plans 5–6 import holidays and self-development.
- **Rules:** `firestore.rules` already lets the owner write any document in `tasks`, `holidays`, `workdays` with any shape. Import needs no new collection (the last-import time is the newest `mpp.lastImportedAt` among tasks, plan 7), so the rules file does not change. A rules regression test pins the imported shapes.
- E2E never hits real MPP. Worker deploy before live use.
- Tests run in `TZ=UTC` and `TZ=America/Los_Angeles` (spec "การทดสอบ").

## Spec deviations

- **Round-1 matching also covers `needs_check` tasks without `mppId`.** The spec names only `sent`. A `dup_snd` answer means MPP probably holds the mission, so leaving `needs_check` out would create a duplicate task on every import. Recommendation: include `sent`, `needs_check` and stale `sending` (read as `needs_check`, `effectiveMpp`).
- **List rows carry no time.** The spec's `GET /missions/list` returns `timeText`; MPP's list columns have none (`scripts/lib/mpp-parse.mjs:84-124`). Times come from the edit page's `time_b`/`time_e`.
- **`lastImportedAt` and `sentAt` stay ISO instant strings** like the existing `sentAt` (`js/app.js:1334`), not Firestore `Timestamp`s, so one task never mixes both forms.
- **A `skipped` count** joins the summary for records whose date cannot be read; the spec's four counts would otherwise hide them.

## Open questions

- The edit page's `date_work` format (`dd/mm/yyyy` BE from the datepicker is assumed; `parseMppDate` also reads `5 พ.ย. 2569`). Plan 1 Task 1's fixtures settle it.
- Whether MPP rate-limits one sign-in per Worker call over hundreds of calls. If live acceptance 7 shows refusals, add a short pause between detail calls in `collectMppRecords` (owner decision).

## Review Focus

- A relay failure halfway through reading MPP must write nothing and must not mark anything `missing` — test in Task 5 (`collectMppRecords` throws; app writes nothing).
- A task from fiscal year 2569 must not become `missing` when importing 2570 — test in Task 4.
- Two MPP records with the same title, date and type, and one round-1 task matching them, must bind neither and create neither — test in Task 4.
- Running the import twice must leave the same number of tasks and the same field values except `lastImportedAt` — test in Task 6 (e2e).
- A browser in Los Angeles at 10:30 local on 9 Nov must see 10 Nov as today — test in Task 2 (e2e with `timezoneId`).

---

### Task 1: Bangkok time module and zone-proof calendar math

**Files:**
- Create: `js/domain/bangkok-time.js`
- Modify: `js/domain/calendar.js` — `monthCells` (`:62-69`), `parseThaiDate` (`:80-92`), `isWeekend` (`:94-98`) use `Date.UTC` + `getUTC*`
- Modify: `js/domain/mpp.js` — `toIso` (`:24-29`) uses `Date.UTC`
- Test: `tests/unit/bangkok-time.test.js` (create)

**Interfaces:**
- `BANGKOK = "Asia/Bangkok"`
- `bangkokToday(now: Date = new Date()): string` — `YYYY-MM-DD` via `Intl.DateTimeFormat("en-CA", { timeZone: BANGKOK, year: "numeric", month: "2-digit", day: "2-digit" })`.
- `bangkokYearMonth(now?: Date): { year: number, month: number }` — month 0-based.
- `fiscalYearBE(iso: string): number` — BE fiscal year from the string (Oct–Dec → next year).
- `fiscalYearRange(beYear: number): { start: string, end: string }` — `start = ${beYear - 544}-10-01`, `end = ${beYear - 543}-09-30`.
- `thaiStamp(instant: string): string` — `Intl.DateTimeFormat("th-TH", { timeZone: BANGKOK, dateStyle: "medium", timeStyle: "short" })`.

- [ ] **Step 1: Write the failing tests.** The file switches zones at run time (Node resets its zone cache when `process.env.TZ` is assigned) and first proves the switch took effect:

```js
const ZONES = ["UTC", "America/Los_Angeles"];
function inZone(tz, fn) { const old = process.env.TZ; process.env.TZ = tz; try { fn(); } finally { process.env.TZ = old; } }

test("the zone switch takes effect", () => {
  const offsets = ZONES.map((tz) => { let o; inZone(tz, () => { o = new Date(2026, 0, 1).getTimezoneOffset(); }); return o; });
  assert.deepEqual(offsets, [0, 480]);
});
for (const tz of ZONES) {
  test(`Bangkok today at 00:30 is the new day (${tz})`, () => inZone(tz, () => {
    assert.equal(bangkokToday(new Date("2026-11-09T17:30:00Z")), "2026-11-10");
    assert.equal(bangkokToday(new Date("2026-11-10T16:59:59Z")), "2026-11-10");
    assert.equal(bangkokToday(new Date("2026-11-10T17:00:00Z")), "2026-11-11");
    assert.deepEqual(bangkokYearMonth(new Date("2026-09-30T17:00:00Z")), { year: 2026, month: 9 });
  }));
  test(`calendar math ignores the machine zone (${tz})`, () => inZone(tz, () => {
    assert.equal(parseThaiDate("10/03/2569"), "2026-03-10");   // US DST starts 8 Mar 2026
    assert.equal(isWeekend("2026-11-01"), true);                // Sunday
    assert.equal(monthCells(2026, 10)[0], null);
    assert.equal(monthCells(2026, 10).filter(Boolean).length, 30);
    assert.equal(parseMppDate("27/12/2569"), "2026-12-27");
    assert.equal(formatMppDate("2026-11-10"), "10/11/2569");
    assert.equal(fiscalYear("2026-10-01"), 2027);
  }));
}
test("fiscal years run October to September", () => {
  assert.equal(fiscalYearBE("2026-10-01"), 2570);
  assert.equal(fiscalYearBE("2026-09-30"), 2569);
  assert.deepEqual(fiscalYearRange(2570), { start: "2026-10-01", end: "2027-09-30" });
});
```

- [ ] **Step 2: Run** `node --test tests/unit/bangkok-time.test.js` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the module and the `Date.UTC` changes.
- [ ] **Step 4: Run** the file and `node --test tests/unit/calendar.test.js tests/unit/mpp-domain.test.js` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: derive dates in Asia/Bangkok regardless of the machine zone`

---

### Task 2: App and sync script use Bangkok "today"

**Files:**
- Modify: `js/app.js` — `today` and `state.year`/`state.month` (`:51-54`), `populateYears` (`:396`), `renderDatePicker` `todayIso` (`:460`)
- Modify: `scripts/mpp-sync.mjs` — `currentFiscalYear` (`:26-31`) returns `fiscalYearBE(bangkokToday())`
- Test: `tests/e2e/bangkok-time.spec.js` (create)

**Interfaces:**
- `const todayIso = bangkokToday();` and `const { year, month } = bangkokYearMonth();` replace every read of `today`. `yearOptions(Number(todayIso.slice(0, 4)), state.year)`.

- [ ] **Step 1: Write failing e2e tests** with `test.use({ timezoneId: "America/Los_Angeles" })` and `page.clock.setFixedTime(new Date("2026-11-09T17:30:00Z"))` (00:30 on 10 Nov in Bangkok, 09:30 on 9 Nov in LA):
  - `the calendar opens on Bangkok's month and marks Bangkok's day` — `#select-month` value `10`, `#select-year` value `2026`; the date picker's `.dp-day.today` reads `10`.
  - `a task at 00:30 on 10 Nov is sent as 10/11/2569` — stub relay; save with date `10/11/2569`, times `00:30`–`01:00`, type 4; entries hold `date_work` `10/11/2569`, `time_b` `00:30`, `yr_bg` `2027`; the badge sits in the cell for day 10.
- [ ] **Step 2: Run** `sh scripts/test-e2e tests/e2e/bangkok-time.spec.js` — Expected: the first test FAILS (opens on 9th's month view with today = 9).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the spec and `npm run check` — Expected: green.
- [ ] **Step 5: Commit** — `fix: use Bangkok's today in the planner and the sync script`

---

### Task 3: Worker list and detail routes

**Files:**
- Modify: `cloudflare/mpp-relay/src/mpp.js` — add `listMissions`, `missionDetail`
- Modify: `cloudflare/mpp-relay/src/index.js` — `routeOf` (`:34-43`) and handlers
- Modify: `js/domain/mpp-relay-client.js` — add `listMissions`, `missionDetail`
- Test: `tests/unit/mpp-worker-client.test.js`, `tests/unit/mpp-worker-app.test.js`, `tests/unit/mpp-relay-client.test.js`

**Interfaces:**
- Client: `listMissions({ type, yr, page }): Promise<{ count: number | null, rows: Array<{ id, title, dateText }> }>` — `POST /api/mission/mission<N>_list` with the empty filter of `scripts/mpp-sync.mjs:110-120` plus `yr_bg = yr`, `page`; rows from `parseMissionRows` (`id`, `topic` → `title`, `workDate` → `dateText`), `count` from `parseRowCount`.
- Client: `missionDetail({ type, id }): Promise<{ status: "success", title, values, attachments: string[] } | { status: "not_found" }>` — edit page via `parseEditForm`, files via `existingFiles` (plan 2), `title = values[titleField(type)]`.
- Routes: `GET /missions/list?type=4&yr=2027&page=1` (`yr` 4 digits, 2000–2100, else 400; `page` 1–100); `GET /missions/detail?type=4&id=…` (`not_found` → 404 `{ error: "not_found" }`).
- Relay client: `listMissions({ type, yr, page })`, `missionDetail({ type, id })` (GET with query strings).

- [ ] **Step 1: Write the failing tests** — list posts `yr_bg=2027` and `page=2`, maps rows; detail returns values + deduped attachments; 400 for `yr=2570` (a BE year sent by mistake — gotcha 2026-12-03); 404 mapping; relay client URLs.
- [ ] **Step 2: Run** the three files — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: list and read MPP missions through the relay`

---

### Task 4: Import planning (domain)

**Files:**
- Create: `js/domain/mpp-import.js`
- Test: `tests/unit/mpp-import.test.js`

**Interfaces:**
- `slotForTimes(timeStart: string, timeEnd: string): "MORNING" | "AFTERNOON" | "FULL_DAY"`
- `hhmm(time: string): string` — first five characters of `HH:mm[:ss]`.
- `type MppRecord = { kind: "mission", type: number, mppId: string, title: string, values: Record<string, string|string[]>, attachments: string[], dateText: string }`
- `taskFieldsFromRecord(record): { date, timeStart, timeEnd, slot, project } | null` — `date` from `values.date_work` via `parseMppDate`, else `dateText`; `null` when unreadable.
- `planImport({ tasks, records, beYear, now }): { writes: Array<{ id: string | null, data: object }>, summary: { found, updated, created, missing, needsCheck, skipped } }`
  - `data` for an update = `mergeTask(existing, { ...taskFields, mpp: { ...existing.mpp, kind: "mission", type, mppId, values, attachments: attachmentsFrom(type, record.attachments), status, lastImportedAt: now } })`; `status` is `sent`, or `needs_check` with `` `ข้อมูลจาก MPP ไม่ครบ: ${labels}` `` when `assembleMission(...).missing` is non-empty (spec risk 4); a stale `message` is removed on `sent`.
  - Create: same `mpp` shape, `id: null` (the app assigns one), plus `id` field written by the app.
  - Round-1 binding and `needs_check` text `อาจมีอยู่ใน MPP ให้ตรวจ` per Global Constraints; candidate statuses per Spec deviations.
  - `missing`: tasks with `mppId`, kind `mission` (or no kind), `date` within `fiscalYearRange(beYear)`, not among records → `mpp.status = "missing"`; already `missing` → no write.
  - Every matched record is written, even when nothing but `lastImportedAt` changes: same content on a rerun, one rule, no diffing.

- [ ] **Step 1: Write the failing tests**:

```js
const NOW = "2026-12-13T03:00:00.000Z";
const rec = (over) => ({ kind: "mission", type: 4, mppId: "m1", title: "ประชุม", dateText: "5 พ.ย. 2569",
  values: { prjct_name: "ประชุม", date_work: "05/11/2569", time_b: "13:00:00", time_e: "16:30:00", ...FULL_TYPE4 },
  attachments: [], ...over });

test("slotForTimes follows the standard ranges, then noon", () => {
  assert.equal(slotForTimes("08:30", "12:00"), "MORNING");
  assert.equal(slotForTimes("13:00", "16:30"), "AFTERNOON");
  assert.equal(slotForTimes("08:30", "16:30"), "FULL_DAY");
  assert.equal(slotForTimes("10:00", "14:00"), "FULL_DAY");
  assert.equal(slotForTimes("07:00", "11:00"), "MORNING");
  assert.equal(slotForTimes("12:30", "15:00"), "AFTERNOON");
});
test("a new MPP record becomes a sent task", () => {
  const { writes, summary } = planImport({ tasks: [], records: [rec()], beYear: 2570, now: NOW });
  assert.equal(writes[0].id, null);
  assert.deepEqual(pick(writes[0].data, ["date", "timeStart", "timeEnd", "slot", "project"]),
    { date: "2026-11-05", timeStart: "13:00", timeEnd: "16:30", slot: "AFTERNOON", project: "ประชุม" });
  assert.equal(writes[0].data.mpp.status, "sent");
  assert.equal(summary.created, 1);
});
test("MPP wins for a task bound by id and legacy fields survive", () => { /* existing task with images: [...] and other values → updated values, images kept */ });
test("a round-1 task is bound by exact title, date and type", () => { /* sent, no mppId → gets mppId, summary.updated 1, created 0 */ });
test("two MPP twins and one round-1 task bind nothing and create nothing", () => { /* writes: the task → needs_check "อาจมีอยู่ใน MPP ให้ตรวจ"; created 0 */ });
test("a bound task of the imported year that MPP lost becomes missing; other years are untouched", () => {
  // task dated 2026-11-20 (FY2570) → missing; task dated 2026-09-20 (FY2569) → no write
});
test("an incomplete MPP record is imported as needs_check", () => {});
test("an unreadable date is skipped and counted", () => {});
test("planning twice gives the same writes apart from lastImportedAt", () => {});
```

- [ ] **Step 2: Run** `node --test tests/unit/mpp-import.test.js` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: plan fiscal-year imports from MPP records`

---

### Task 5: Collecting records (domain, relay injected)

**Files:**
- Modify: `js/domain/mpp-import.js`
- Test: `tests/unit/mpp-import.test.js`

**Interfaces:**
- `collectMppRecords({ relay, beYear, onProgress = () => {} }): Promise<MppRecord[]>` — for type 1..6: pages from 1 while `rows.length < count` and the page is non-empty, at most 100 pages (as `scripts/mpp-sync.mjs:97-108`); for each row `relay.missionDetail`; `not_found` rows are skipped (deleted between list and detail). `onProgress({ type, done, total })` after each detail. Any thrown relay error propagates — the caller writes nothing.

- [ ] **Step 1: Write the failing tests** with a fake relay object: pagination stops on `count`; `yr` passed is `beYear − 543`; a throw on the 3rd detail rejects; `onProgress` calls count.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: read a fiscal year of MPP missions before importing`

---

### Task 6: Import controls, batched writes, warning marks

**Files:**
- Modify: `index.html` — inside `#settings-modal .stack` (`:128-131`), before the clear-all button: `<label>ปีงบประมาณ <select id="sync-year"></select></label>`, `<button id="sync-import" class="primary wide" type="button">นำเข้าจาก MPP</button>`, `<p id="sync-progress" role="status"></p>`, `<p id="sync-summary"></p>`
- Modify: `js/app.js` — new `runImport()`; `openSettings` (`:798`) fills `#sync-year` (current fiscal year BE and the three before it, default current); `bindEvents` (`:1362`); `badge` (`:254`) and `listRow` (`:355`) add class `conflict` and a `title` holding `addBlockReason(task.date, task.slot, task.id)` when it is non-null
- Modify: `css/style.css` — `.badge.conflict`, `.row.conflict` outline in `var(--danger)`
- Modify: `tests/rules/firestore-rules.test.js` — add `owner can write an imported task and an MPP holiday shape` (task with `mpp: { kind: "mission", status: "missing", mppId, values: { "stkhldr[0][group_psn_id]": "GP-000001" }, attachments: [...] }`, holiday with `source: "mpp", mpp: { id, status: "sent" }`)
- Test: `tests/e2e/mpp-import.spec.js` (create); `tests/e2e/helpers.js` `relayRoute` gains `/missions/list`, `/missions/detail`

**Interfaces:**
- Consumes: `collectMppRecords`, `planImport`, `chunk` (`js/domain/chunk.js`), `writeBatch` (already imported, `js/app.js:12`).
- Texts: progress `` `กำลังอ่าน MPP ประเภท ${type}: ${done}/${total}` ``; done `` `พบ ${found} · อัปเดต ${updated} · สร้าง ${created} · หาย ${missing} · ต้องตรวจ ${needsCheck} · อ่านวันที่ไม่ได้ ${skipped}` ``; failure `` `นำเข้าไม่สำเร็จ ยังไม่ได้บันทึกอะไร: ${message}` ``.
- `#sync-import` is disabled while running. Writes go in `writeBatch` groups of 500 (`chunk`); a create gets `doc(collection(db, "tasks")).id`.

- [ ] **Step 1: Write the failing tests**: rules test (run `sh scripts/test-rules`, expect PASS immediately — it pins today's rules; note it in the commit). E2E:
  - `import creates bound tasks for the chosen fiscal year` — list stub returns one type 4 row and empty lists for other types; detail stub returns values and one attachment URL; after import the badge exists on 5 Nov 2569 with class `mpp-sent`; summary reads `พบ 1 · อัปเดต 0 · สร้าง 1 …`.
  - `running the import twice creates nothing new`.
  - `a relay failure mid-import writes nothing` — detail stub answers 502 on the 2nd call; `taskDocs()` empty; message `นำเข้าไม่สำเร็จ ยังไม่ได้บันทึกอะไร`.
  - `an imported task on a holiday is written and marked` — seed `holidays/2026-11-05` through the UI first; after import the badge has class `conflict`.
  - `an imported task opens for editing and a later edit goes to /missions/edit` (plan 1 behaviour on imported data).
- [ ] **Step 2: Run** `sh scripts/test-e2e tests/e2e/mpp-import.spec.js` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the spec, then `npm run check` — Expected: green.
- [ ] **Step 5: Commit** — `feat: import a fiscal year of MPP missions into the planner`

---

### Task 7: Docs and deploy

**Files:**
- Modify: `docs/mpp-api.md` — relay routes; "ปีงบประมาณ" section (`:181-187`) mentions Bangkok time.
- Modify: `README.md` — "การใช้งาน": the import button; "สถานะและแผน" (`:82-90`).
- Modify: `gotchas.md` — update the 2026-12-05 UTC entry with where the rule now lives (`js/domain/bangkok-time.js`, UTC-component calendar math) and the 2026-12-04 `mpp-data.json` entry ("import writes Firestore; the file is a backup").

- [ ] **Step 1:** Update; `npm run check` — green; commit `docs: document fiscal-year import and Bangkok time`.
- [ ] **Step 2 (owner go-ahead):** `npx wrangler deploy` from `cloudflare/mpp-relay/`.

## Manual live acceptance (spec items 7 and 12)

From `http://localhost:4173`, owner signed in, deployed Worker. Import is read-only toward MPP; no record is created, so nothing needs deleting.

- [ ] 7. Before the first import, make sure a recent Firestore export exists; `npm run backup` fails under the owner-only rules (gotcha 2026-11-10), so ask นายท่านชาโดว์ to export from the Firebase console if none is recent. Import fiscal year 2570. Expected: the number of tasks per type equals the `จำนวน N รายการ` on each MPP list page; round-1 tasks gained `mppId`; run again → summary shows `สร้าง 0`.
- [ ] 12. Set the PC's zone to `America/Los_Angeles` (or keep it and use Chrome DevTools › Sensors › Location/timezone override), open the planner after 00:00 Bangkok time or create a task dated today at `00:30`; the calendar's today and the payload's `date_work` both show the Bangkok date. Delete that test task in the planner and in MPP right away (plan 1 delete).
- [ ] Journal the counts and any mismatch.
