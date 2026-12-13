# Edit and Delete MPP Missions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Editing a planner task that is bound to an MPP mission (`mpp.mppId`) edits that mission in MPP, and deleting it deletes the mission in MPP after a confirmation.

**Architecture:** The Worker gains `POST /missions/edit` and `POST /missions/delete`. Both read the mission's edit page first: the page proves the id still exists, and its control names are the allowlist for edit entries. The planner decides create / edit / local-only with a pure function in a new `js/domain/mpp-sync.js`, builds edit entries with `assembleEdit` in `js/domain/mpp-form.js`, and keeps Firestore as the first write.

**Tech Stack:** Vanilla ES modules, Firestore, Cloudflare Worker, `node --test`, Playwright + emulators.

**Spec:** `docs/superpowers/specs/2026-12-05-mpp-sync-and-redesign-design.md` — sections "ลำดับการทำงาน › แก้ไขงาน", "› ลบงาน", "API ของ relay". Index: `docs/superpowers/plans/2026-12-13-mpp-sync-round2-index.md` (cross-cutting rules apply).

## Global Constraints

- Planner-owned fields always overwrite `values` on edit: the type's title field (`topic` for 1/2/3/6, `prjct_name` for 4, `act_name` for 5 — `TITLE_FIELD`, `js/domain/mpp-form.js:141`), `date_work`, `time_b`, `time_e`, `yr_bg` (same formats as round 1: `formatMppDate`, `fiscalYear`).
- Every other field comes from `mpp.values` as a whole.
- Edit allowlist = the names of the controls on MPP's edit page; any other name → 400.
- Edit result: `success` → `sent`; MPP says the id is gone → `missing`; everything else (`duplc`, `dup_snd`, `time_out`, unreadable body, network failure) → `needs_check` with a message — never `error`, because the mission still exists.
- `mpp.type` is locked once `mppId` exists: the type picker is disabled with an explanation.
- Delete: always confirm (title + type label). With `mppId`: delete in MPP first; on success or "already gone" delete in Firestore; on failure keep the task and say so. No `mppId` and `needs_check`: warn that a mission may be left in MPP.
- `mission<N>_del` takes `{id}` with no token (gotcha 2026-12-05). The edit page's only hidden field is `id` (gotcha 2026-12-05): the edit post carries no token.
- E2E never hits real MPP. Worker deploy before live use.

## Spec deviations

- **Edit fill-in (addition).** Tasks created by the planner hold only the schema's fields in `values`, not edit-page-only fields such as `latitude`/`longitude`. If MPP's edit handler blanks columns it does not receive (unverified), an edit would wipe them. The Worker therefore appends, for every edit-page control name absent from `entries`, the page's current value. The planner sends `""` for an emptied scalar schema field so a deliberate clear still reaches MPP. Recommendation: keep this; it costs one page read the Worker already does.
- **Title field.** The spec names `topic` as the planner-owned title; the real code maps the title per type (`TITLE_FIELD`). The plan uses the per-type field.
- **Edit route body.** The spec lists `POST /missions/edit` as multipart with `files[]`. This plan ships it multipart with `type`, `id`, `entries` parts and refuses file parts (400); plan 2 adds files.
- **`sentAt`.** The spec types `sentAt` as a Firestore `Timestamp`; the code stores an ISO string (`js/app.js:1334`). This plan leaves that as is.

## Open questions

- How MPP's edit page answers an id that does not exist (login page, empty form, redirect?). The plan treats "no `id` hidden input with a value" as not found; Task 1's capture must confirm.
- What `mission<N>_del` answers for an unknown id. The plan never relies on it: delete reads the edit page first and answers `not_found` without posting.
- Whether `mission<N>_edit` blanks absent fields (see deviation above).

## Review Focus

- A task whose mission was deleted in MPP by hand must become `missing` on the next edit and must still be deletable in the planner — test in Task 7.
- Saving an edit while offline must keep the planner change and mark `needs_check`, not `error`, and the next save must try the edit again — test in Task 6.
- Clearing an optional text field (e.g. `frwd_dt`) must send `""` so MPP clears it, not the old value refilled from the page — test in Task 3 (Worker) and Task 4 (domain).
- A double click on "ยืนยัน" while a delete is in flight must not send two deletes — test in Task 7.
- The type picker must stay enabled for a task that is `sent` without `mppId` (round-1 tasks), because no MPP id binds it — test in Task 6.

---

### Task 1: Read-only fixture capture tool

**Files:**
- Create: `scripts/lib/mpp-session.mjs` (moved `signIn` from `scripts/mpp-sync.mjs:59-81`)
- Modify: `scripts/mpp-sync.mjs` (import `signIn` from the new module)
- Create: `scripts/mpp-capture.mjs` (its `--help` text documents the fixture folder `tests/fixtures/mpp/`)
- Test: `tests/unit/mpp-capture.test.js`

**Interfaces:**
- Produces: `signIn({ base, user, pass, fetchImpl = fetch }): Promise<string>` (cookie header) in `scripts/lib/mpp-session.mjs`.
- Produces: `parseCaptureArgs(argv: string[]): { paths: string[], outDir: string }` exported from `scripts/mpp-capture.mjs`; refuses any path that does not start with `/mission/`, `/iframe/mission/`, `/devlp/` or `/api/mission/holiday_list` (the last one is POSTed with `page=1`, everything else is GET). It never calls an `_add`, `_edit` API (`/api/...`), `_del` or `updt_st` path.
- Output: raw HTML files in `backups/mpp-fixtures/<timestamp>/` (gitignored by `backups/`).

- [ ] **Step 1: Write the failing test** `tests/unit/mpp-capture.test.js`:

```js
test("capture accepts only read-only page paths", () => {
  assert.deepEqual(parseCaptureArgs(["/mission/mission4_edit?id=abc"]).paths, ["/mission/mission4_edit?id=abc"]);
  for (const bad of ["/api/mission/mission4_del", "/api/mission/mission4_edit", "/api/devlp/devslf_add", "https://evil/x"]) {
    assert.throws(() => parseCaptureArgs([bad]), /read-only/);
  }
});
test("capture writes under backups/ by default", () => {
  assert.match(parseCaptureArgs(["/devlp/devslf_add"]).outDir, /^backups\/mpp-fixtures\//);
});
```

- [ ] **Step 2: Run** `node --test tests/unit/mpp-capture.test.js` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the session module (move, no behaviour change), the capture script (guarded `main()` so importing it for tests does nothing), and usage text naming `MPP_USER`/`MPP_PASS`. The script prints only file names and byte counts.
- [ ] **Step 4: Run** `node --test tests/unit/mpp-capture.test.js` — Expected: PASS. Run `npm run check` — Expected: all green.
- [ ] **Step 5: Commit** — `git add scripts tests/unit/mpp-capture.test.js && git commit -m "feat: add read-only MPP page capture tool"`
- [ ] **Step 6 (owner, live read-only, needs go-ahead):** capture `/mission/mission<N>_edit?id=<an existing id of type N>` for N = 1..6 (ids from `npm run mpp:sync` output in `backups/mpp/`), the same path with a made-up id, and `/mission/mission1_add`. Trim each page to its `<form>` and de-identify (replace names, phone numbers, real ids with `TEST-…`), then save as `tests/fixtures/mpp/mission<N>-edit.html`, `mission-edit-unknown-id.html`, `mission1-add.html`. Commit — `test: add de-identified MPP edit page fixtures`. If capture is not possible yet, Tasks 2–3 use the synthetic fixtures named there and the parser stays marked unverified in its ABOUTME line.

---

### Task 2: Edit-page parser (Worker)

**Files:**
- Create: `cloudflare/mpp-relay/src/edit-page.js`
- Modify: `cloudflare/mpp-relay/src/mpp.js` (export `attributes`, `textOf`, `INPUT_RE` for reuse, or move them into `edit-page.js` and import them in `mpp.js` — one copy only)
- Test: `tests/unit/mpp-edit-page.test.js`

**Interfaces:**
- Produces: `parseEditForm(html: string): { id: string | null, values: Record<string, string | string[]>, fieldNames: Set<string> }`
  - `id`: value of `<input name="id">`, or `null` when absent or empty.
  - `fieldNames`: every named `input`, `select`, `textarea` except `id`, `token`, and `type="file"` inputs.
  - `values`: text-like inputs (`text`, `hidden`, `number`, `date`, `time`, missing type) → `value` attribute; checkbox/radio → only checked ones; a name ending in `[]` is always an array; `select` → the `selected` option's value, else `""`; `textarea` → decoded inner text.

- [ ] **Step 1: Write the failing tests** with a synthetic page (until Task 1's fixtures exist, then add one test per captured `mission<N>-edit.html` asserting its title field and `id`):

```js
const EDIT = `<form><input type="hidden" name="id" value="TEST-1=">
<input type="text" name="topic" value="หัวข้อ &amp; ทดสอบ"><input type="file" name="file_attch">
<select name="type_cnflct_id"><option value="">--</option><option value="TF-000002" selected>x</option></select>
<label><input type="checkbox" name="cnflct_axs[]" value="TX-1" checked></label>
<label><input type="checkbox" name="cnflct_axs[]" value="TX-2"></label>
<textarea name="cnflct_decs">บรรยาย
สองบรรทัด</textarea><input type="hidden" name="latitude" value="6.8"></form>`;

test("parseEditForm reads id, values and the allowlist", () => {
  const form = parseEditForm(EDIT);
  assert.equal(form.id, "TEST-1=");
  assert.deepEqual(form.values, {
    topic: "หัวข้อ & ทดสอบ", type_cnflct_id: "TF-000002", "cnflct_axs[]": ["TX-1"],
    cnflct_decs: "บรรยาย\nสองบรรทัด", latitude: "6.8",
  });
  assert.deepEqual([...form.fieldNames].sort(), ["cnflct_axs[]", "cnflct_decs", "latitude", "topic", "type_cnflct_id"]);
});
test("a page without an id value reads as not found", () => {
  assert.equal(parseEditForm(`<form><input name="id" value=""></form>`).id, null);
  assert.equal(parseEditForm("<html>login</html>").id, null);
});
test("an unchecked checkbox group is an empty array, still allowed", () => {
  const form = parseEditForm(`<input type="checkbox" name="cmm_id[]" value="C1">`);
  assert.deepEqual(form.values["cmm_id[]"], []);
  assert.ok(form.fieldNames.has("cmm_id[]"));
});
```

- [ ] **Step 2: Run** `node --test tests/unit/mpp-edit-page.test.js` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `parseEditForm` with the same regex/attribute approach as `parseFormOptions` (`cloudflare/mpp-relay/src/mpp.js:104`); textarea body keeps newlines (decode entities, trim only the ends).
- [ ] **Step 4: Run** the test — Expected: PASS. Run `node --test tests/unit/mpp-worker-client.test.js` — Expected: PASS (no regression from the move).
- [ ] **Step 5: Commit** — `feat: parse MPP mission edit pages in the relay`

---

### Task 3: Worker client `editMission` and `deleteMission`

**Files:**
- Modify: `cloudflare/mpp-relay/src/mpp.js` (`createMppClient`, `:170-345`)
- Test: `tests/unit/mpp-worker-client.test.js` (append)

**Interfaces:**
- Consumes: `parseEditForm` (Task 2).
- Produces, on the object `createMppClient` returns (`:344`):
  - `editMission({ type, id, entries }): Promise<{ status: string, message?: string }>` — `status` is MPP's own (`success`, `time_out`, `dup_snd`, `duplc`), `needs_check` for an unreadable answer, or `not_found`.
  - `deleteMission({ type, id }): Promise<{ status: string, message?: string }>` — same status vocabulary.
  - `class MppInputError extends Error { code: "field_not_allowed" | "attachment_exists"; field?: string }` exported (plan 2 uses `attachment_exists`).
- Internal: factor the JSON-status reading in `createMission` (`:286-305`) into `readMppStatus(text, stage)` and use it for add, edit and delete.

- [ ] **Step 1: Write the failing tests** (queued `fakeFetch`, `:59`):
  - `editMission fetches the edit page, posts id and entries, and fills the fields it did not get` — queue: login, edit page (`EDIT` from Task 2 plus `<input name="frwd_dt" value="เดิม">`), `{"status":"success"}`. Call with `entries: [["topic","ใหม่"],["frwd_dt",""]]`. Assert the second call is `GET /mission/mission1_edit?id=TEST-1%3D`, the third is `POST /api/mission/mission1_edit` with a `FormData` where `get("id") === "TEST-1="`, `get("topic") === "ใหม่"`, `get("frwd_dt") === ""` (explicit clear wins), `getAll("cnflct_axs[]")` deep-equals `["TX-1"]` (filled from the page), `get("latitude") === "6.8"`, `get("token") === null`; result `{ status: "success" }`.
  - `editMission answers not_found without posting when the page has no id` — 2 calls only, result `{ status: "not_found" }`.
  - `editMission rejects a field the edit page does not have` — rejects with `MppInputError`, `code === "field_not_allowed"`, `field === "spvr_secret"`; exactly 2 calls (no post).
  - `editMission keeps MPP's duplc and maps a non-JSON answer to needs_check`.
  - `deleteMission posts the id form-encoded after checking the edit page` — third call `POST /api/mission/mission4_del`, `new URLSearchParams(body).get("id") === "TEST-1="`, `content-type` `application/x-www-form-urlencoded`; result `{ status: "success" }`.
  - `deleteMission of an id MPP no longer has is not_found with no delete post`.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-worker-client.test.js` — Expected: the six new tests FAIL (`editMission is not a function`).
- [ ] **Step 3: Implement** both methods (one sign-in per call, like `createMission`). Fill-in order: `id`, then `entries` in order, then each `fieldNames` entry absent from `entries` with its page value (arrays append each element; an empty array appends nothing).
- [ ] **Step 4: Run** the file — Expected: PASS, including every pre-existing test.
- [ ] **Step 5: Commit** — `feat: edit and delete MPP missions in the relay client`

---

### Task 4: Domain — `assembleEdit` and the save/delete decisions

**Files:**
- Modify: `js/domain/mpp-form.js` (add after `assembleMission`, `:202-214`; export `titleField`)
- Create: `js/domain/mpp-sync.js`
- Modify: `js/app.js` (import `effectiveMpp` from the new module; delete the local copy at `:817-821`)
- Test: `tests/unit/mpp-form.test.js` (append), `tests/unit/mpp-sync.test.js` (create)

**Interfaces:**
- Produces in `mpp-form.js`:
  - `titleField(type: number): string | undefined`
  - `assembleEdit({ type, task, values }): { entries: Array<[string,string]>, missing: Array<{name,label}> }` — auto fields from the task as in `assembleMission`; then every non-auto schema field: arrays one entry per value, scalars trimmed, an empty scalar emitted as `[name, ""]`, an empty array emitted as nothing; then every other key of `values` (fields only the edit page knows) in insertion order. `missing` uses the same required rule as `assembleMission`.
- Produces in `mpp-sync.js`:
  - `effectiveMpp(mpp)` — moved unchanged.
  - `mppSaveAction(mpp | null): "create" | "edit" | "local"` — `null` or `error` → `create`; (`sent` | `needs_check` | `sending`) with `mppId` → `edit`; same without `mppId` → `local`; `missing` → `local`.
  - `mppEditStatus(answer): { status: "sent" | "needs_check" | "missing", message?: string }` — `success` → `sent`; `not_found` → `missing`; anything else → `needs_check` with `answer.message` or `` `MPP ตอบกลับสถานะ ${status}` ``.
  - `mppDeletePlan(task, typeLabel): { mode: "mpp" | "local", confirmText: string }` with these exact texts (`title` = `task.project`):
    - `mpp`: `` `ลบ "${title}" (${typeLabel}) ทั้งใน planner และใน MPP ใช่หรือไม่?` ``
    - local, `needs_check`/`sending` without `mppId`: `` `ลบ "${title}" (${typeLabel}) ใน planner ใช่หรือไม่? งานนี้อาจมีภารกิจค้างอยู่ใน MPP ซึ่งลบอัตโนมัติไม่ได้ ให้ตรวจใน MPP เอง` ``
    - local, `missing`: `` `ลบ "${title}" (${typeLabel}) ใน planner ใช่หรือไม่? ไม่พบภารกิจนี้ใน MPP แล้ว` ``
    - local otherwise: `` `ลบ "${title}" (${typeLabel}) ใช่หรือไม่?` ``

- [ ] **Step 1: Write the failing tests**:

```js
test("assembleEdit lets the task own title, date, times and fiscal year", () => {
  const { entries } = assembleEdit({ type: 4,
    task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "ชื่อใหม่" },
    values: { prjct_name: "ชื่อเก่า", yr_bg: "2020", obj_prjct: "ว", latitude: "6.8", frwd_dt: "" } });
  const map = Object.fromEntries(entries);
  assert.equal(map.prjct_name, "ชื่อใหม่");
  assert.equal(map.yr_bg, "2027");
  assert.equal(map.date_work, "05/11/2569");
  assert.equal(map.latitude, "6.8");           // edit-page-only field kept
});
test("assembleEdit sends an emptied optional schema field as an empty string", () => {
  const { entries } = assembleEdit({ type: 2, task: TASK, values: { ...TYPE2_REQUIRED, frwd_dt: "" } });
  assert.deepEqual(entries.find(([n]) => n === "frwd_dt"), ["frwd_dt", ""]);
});
test("mppSaveAction routes by status and mppId", () => {
  assert.equal(mppSaveAction(null), "create");
  assert.equal(mppSaveAction({ status: "error" }), "create");
  assert.equal(mppSaveAction({ status: "sent", mppId: "x" }), "edit");
  assert.equal(mppSaveAction({ status: "needs_check", mppId: "x" }), "edit");
  assert.equal(mppSaveAction({ status: "sent" }), "local");
  assert.equal(mppSaveAction({ status: "missing", mppId: "x" }), "local");
});
test("mppEditStatus never answers error", () => {
  assert.deepEqual(mppEditStatus({ status: "success" }), { status: "sent" });
  assert.deepEqual(mppEditStatus({ status: "not_found" }), { status: "missing" });
  assert.equal(mppEditStatus({ status: "time_out" }).status, "needs_check");
  assert.equal(mppEditStatus(undefined).status, "needs_check");
});
```

  Plus one `mppDeletePlan` test per text above.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-form.test.js tests/unit/mpp-sync.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** the functions; move `effectiveMpp` and update the import in `js/app.js`.
- [ ] **Step 4: Run** both files — Expected: PASS. `npm run check` — green.
- [ ] **Step 5: Commit** — `feat: add edit assembly and MPP save/delete decisions`

---

### Task 5: Worker routes `/missions/edit` and `/missions/delete`, relay client methods

**Files:**
- Modify: `cloudflare/mpp-relay/src/index.js` (`routeOf` `:34-43`, `handle` `:107-113`)
- Modify: `js/domain/mpp-relay-client.js` (returned object `:51-73`)
- Test: `tests/unit/mpp-worker-app.test.js`, `tests/unit/mpp-relay-client.test.js` (append)

**Interfaces:**
- `POST /missions/edit` — `multipart/form-data` parts `type` (1..6), `id` (non-empty, ≤ 128 chars), `entries` (JSON array of `[string, string]`). A part with a filename → 400 `files are not accepted on this route yet`. Calls `mpp.editMission`. `MppInputError` `field_not_allowed` → 400 `{ error: "field <name> is not on the MPP edit form" }`. Answer 200 with the client's result.
- `POST /missions/delete` — JSON `{ type, id }` → `mpp.deleteMission` → 200 with the result.
- Relay client: `editMission({ type, id, entries }): Promise<{status, message?}>` (builds the `FormData`; no `content-type` header so the browser sets the boundary) and `deleteMission({ type, id })` (JSON).

- [ ] **Step 1: Write the failing tests**: Worker app — 401 before any call for both routes; 400 for a bad type, empty id, non-array entries, a file part; 400 with the field name when the fake `editMission` throws `MppInputError("field_not_allowed")`; 200 pass-through of `{status:"not_found"}`; the token check runs before the body is read (bad token + malformed body → 401). Relay client — `editMission` posts a `FormData` to `${BASE}/missions/edit` with `get("entries")` equal to the JSON string and the bearer header; `deleteMission` posts JSON to `/missions/delete`.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-worker-app.test.js tests/unit/mpp-relay-client.test.js` — Expected: new tests FAIL with 404 / "not a function".
- [ ] **Step 3: Implement.** Reuse `missionType` (`index.js:46`). Read the edit body with `request.formData()` in this plan (plan 2 replaces it with a streaming reader).
- [ ] **Step 4: Run** both files — Expected: PASS. `npm run check` — green.
- [ ] **Step 5: Commit** — `feat: add mission edit and delete routes to the relay`

---

### Task 6: Planner — edit flow and type lock

**Files:**
- Modify: `js/app.js` — `saveTask` (`:576-657`), `setupMppSection` (`:1270-1276`), `MPP_STATUS_TEXT`/`MPP_NODE_CLASS` (`:805-811`), new `sendTaskEditToMpp(taskId, snapshot)` next to `sendTaskToMpp` (`:1305`)
- Modify: `index.html` — add `<p id="task-mpp-type-note" class="muted" hidden></p>` right after the `#task-mpp-type` label (`:106-108`)
- Modify: `css/style.css` — `.mpp-missing .mpp-dot { background: var(--muted); }` beside `:277-279`
- Modify: `tests/e2e/helpers.js` — `relayRoute` (`:174-179`) gains `"/missions/edit" → routes.edit`, `"/missions/delete" → routes.delete`; `stubRelay` decodes multipart bodies with a new exported `parseMultipart(buffer: Buffer, contentType: string): { fields: Record<string,string>, files: Array<{ name, filename, type, size }> }` (read via `request.postDataBuffer()`), and hands handlers a mission-shaped body when the fields carry `entries`: `{ type: Number(fields.type), id: fields.id, entries: JSON.parse(fields.entries), files }` — so existing assertions such as `calls[0].type` and `calls[0].entries` keep working when plan 2 moves `/missions` to multipart
- Modify: `tests/e2e/mpp-send.spec.js` — test `(c)` (`:114-142`)
- Create: `tests/e2e/mpp-edit-delete.spec.js`

**Interfaces:**
- Consumes: `mppSaveAction`, `mppEditStatus`, `assembleEdit`, `titleField`, `relay.editMission`.
- Status text additions: `missing: "ไม่พบภารกิจนี้ใน MPP"`; node class `missing: "mpp-missing"`.
- Type-lock note text: `ประเภทภารกิจล็อกแล้วเพราะผูกกับภารกิจใน MPP — เปลี่ยนประเภทได้ด้วยการลบแล้วสร้างใหม่`.
- Edit-sending status line: `MPP_STATUS_TEXT.sending` ("กำลังส่ง...") is reused.

- [ ] **Step 1: Rewrite test (c)** in `mpp-send.spec.js` as `(c) editing a sent task sends one edit, never a second create`: after the first save (stub returns `mppId: "mpp-1"`), reopen, change the title, save; assert `calls` (creates) stays 1, the `edit` route got one request whose body has `id === "mpp-1"`, `type === 4`, and `Object.fromEntries(entries).prjct_name === "งานส่งแล้ว แก้ไข"`; status shows `ส่งเข้า MPP แล้ว`.
- [ ] **Step 2: Write failing tests** in `mpp-edit-delete.spec.js`:
  - `the type picker is locked for a task bound to an MPP id` — `#task-mpp-type` disabled, `#task-mpp-type-note` visible with the text above.
  - `a round-1 task sent without an id keeps its type picker and edits locally` — stub create returns `{status:"success"}` (no id); reopen → picker enabled; save → no edit request; modal closes.
  - `an edit MPP cannot find marks the task missing` — edit stub returns `{status:"not_found"}` → status `ไม่พบภารกิจนี้ใน MPP`; badge has class `mpp-missing`.
  - `an edit that fails on the network keeps the change and needs a check, and the next save retries` — edit stub returns `{ status: 502, body: { error: "mpp request failed" } }` → status `ส่งแล้ว แต่ต้องตรวจสอบใน MPP`; the badge shows the new title; a second save sends a second edit request.
- [ ] **Step 3: Run** `sh scripts/test-e2e tests/e2e/mpp-send.spec.js tests/e2e/mpp-edit-delete.spec.js` — Expected: the new and rewritten tests FAIL.
- [ ] **Step 4: Implement.** In `saveTask`, replace the `previous`/`sending` block (`:620-629`) with `mppSaveAction(stored ? effectiveMpp(stored) : null)`: `create` → today's path; `edit` → write Firestore with the stored `mpp` plus new `values` and the current status, then `sendTaskEditToMpp`, keep the modal open; `local` → write and close. `sendTaskEditToMpp` calls `relay.editMission({ type, id: mpp.mppId, entries: assembleEdit(...).entries })`; a thrown error becomes `mppEditStatus({ status: "network", message: err.message })`; the result goes through `writeTaskMpp` (`:1286`), so a task deleted mid-flight stays deleted. In `setupMppSection`, disable `#task-mpp-type` and show the note when `stored?.mppId`.
- [ ] **Step 5: Run** the two specs — Expected: PASS. `npm run check` — green.
- [ ] **Step 6: Commit** — `feat: send planner edits of bound tasks to MPP`

---

### Task 7: Planner — delete flow with confirmation

**Files:**
- Modify: `js/app.js` — `deleteTask` (`:659-667`)
- Test: `tests/e2e/mpp-edit-delete.spec.js` (append); `tests/e2e/tasks.spec.js` stays green unchanged

**Interfaces:**
- Consumes: `mppDeletePlan`, `relay.deleteMission`, `MPP_TYPES` (`js/domain/mpp.js:15`) for the type label.
- Failure toast: `` `ลบใน MPP ไม่สำเร็จ งานยังอยู่ใน planner: ${message}` ``.

- [ ] **Step 1: Write failing tests**:
  - `deleting a bound task asks with its title and type, deletes in MPP, then in the planner` — confirm text equals `ลบ "งานลบ" (สนับสนุน ศอ.บต.) ทั้งใน planner และใน MPP ใช่หรือไม่?`; the delete stub got `{ type: 4, id: "mpp-1" }`; the badge disappears; `taskDocs()` is empty.
  - `a delete MPP refuses keeps the task` — stub returns `{ status: 502, body: { error: "mpp request failed" } }` → toast contains `งานยังอยู่ใน planner`; badge still there.
  - `a delete of a mission MPP no longer has still removes the task` — stub `{status:"not_found"}` → badge gone.
  - `a needs_check task without an id warns about a possible leftover mission` — create stub `{status:"dup_snd"}`; delete → confirm text contains `ให้ตรวจใน MPP เอง`; no delete request.
  - `a second click on ยืนยัน sends one delete` — delete stub waits on a gate; click `#confirm-ok` twice; release; exactly one delete request.
- [ ] **Step 2: Run** `sh scripts/test-e2e tests/e2e/mpp-edit-delete.spec.js` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** `deleteTask`: build the plan, `confirmDialog(plan.confirmText)`; disable `#btn-delete` while the MPP call is in flight; `mpp` mode calls `relay.deleteMission`, accepts `success` and `not_found`, anything else (or a throw) toasts the failure text and returns; then the existing `persist(deleteDoc …)`.
- [ ] **Step 4: Run** the spec and `tests/e2e/tasks.spec.js` — Expected: PASS. `npm run check` — green.
- [ ] **Step 5: Commit** — `feat: delete bound missions in MPP after confirmation`

---

### Task 8: Docs, deploy, live acceptance

**Files:**
- Modify: `docs/mpp-api.md` (relay section `:141-170`: add the two routes, the fill-in rule, and replace the line "รอบ 1 เป็นการสร้างทางเดียว…" at `:170`)
- Modify: `README.md` (`:35` one-way sentence; `:37` "กดที่งานเพื่อแก้ไขหรือลบ" — add that edits and deletes reach MPP and delete asks first)
- Modify: `gotchas.md` — one dated entry: the Worker fills edit-page fields the planner does not send; an emptied field is sent as `""`; `not_found` comes from the edit page, never from `_del`.

- [ ] **Step 1:** Update the three files; `npm run check` — green. Commit — `docs: document mission edit and delete`.
- [ ] **Step 2 (owner go-ahead):** from `cloudflare/mpp-relay/`, `npx wrangler deploy`. Expected: Wrangler prints the `mpp-relay` URL; `GET /form/4` from the signed-in local app still loads options.

## Manual live acceptance (spec item 9, with an edit check first)

Run from `http://localhost:4173` on this branch, signed in as the owner, with the deployed Worker. Each record is deleted in the same sitting.

- [ ] Create a type 4 task titled `ทดสอบระบบ planner — ลบได้`, no files. Expected: `ส่งเข้า MPP แล้ว` and the mission in MPP's mission4 list; the task holds `mpp.mppId`.
- [ ] Edit its title to `ทดสอบระบบ planner แก้ไข — ลบได้` and save. Expected: MPP shows the new title; place, sign-off and agency fields are unchanged in MPP's edit page.
- [ ] Delete it in the planner and confirm. Expected: gone from MPP's list and from the planner (Firestore).
- [ ] Record the results, and anything that contradicts the open questions, in `journal/YYYY-MM-DD.md`; update `gotchas.md` if MPP behaved differently from this plan.
