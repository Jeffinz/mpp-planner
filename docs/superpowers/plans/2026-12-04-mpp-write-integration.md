# MPP Write Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Saving a task in the planner also creates the matching mission record in MPP, with a visible send status.

**Architecture:** The static planner collects the MPP-specific fields, then calls a Cloudflare Worker relay that signs in to MPP server-side, fetches the add form for the hidden token, and posts the mission. The relay verifies the caller's Firebase ID token; MPP credentials live only in Worker secrets.

**Tech Stack:** Vanilla ES modules (browser), Firebase Auth/Firestore, Cloudflare Workers + Wrangler, Node `node --test`, Playwright with Firebase emulators.

> **สถานะ 2026-12-13: เสร็จและผ่าน live acceptance แล้ว (`af08bd7`).** เอกสารนี้เก็บเป็นประวัติ — ส่วนโปรไฟล์ MPP/`mppProfile` ถูกตัดออกใน Task 9–10 และไม่มีในโค้ดแล้ว ดู README และ gotchas สำหรับพฤติกรรมปัจจุบัน

**Spec:** `docs/superpowers/specs/2026-12-04-mpp-write-integration-design.md`

## Global Constraints

- Work in a git worktree on a task branch; merge via PR or explicit merge (CLAUDE.md).
- `yr_bg` sent to MPP is the CE year of the Thai fiscal year (Oct–Sep): date in Oct–Dec → BE year + 1, else BE year; then − 543.
- MPP credentials never appear in browser code, Firestore, git, tests, or logs.
- The planner writes the task to Firestore **before** calling the relay; a relay failure must never lose the task.
- Sending to MPP happens only on an explicit user save; no background retries.
- New code follows repo style: 2-line `ABOUTME:` header, `textContent` for user text, no CDN dependencies.
- Canonical check: `npm run check` (lint, unit, rules, e2e).

## Review Focus

- A task saved when MPP rejects `date_work` must keep the task and show the MPP message — never claim success.
- A duplicate or double-clicked save must not create two MPP records; MPP's `dup_snd`/`duplc` maps to `needs_check`, not `sent`.
- A missing profile must block sending with a clear message, not send blanks that MPP rejects silently.
- A relay outage or CORS failure must leave `mpp.status = "error"` with a retry path.
- Editing a sent task must not silently resend or lose the recorded MPP status.

---

### Task 1: Shared MPP form schema and mission assembly

**Files:**
- Create: `js/domain/mpp-form.js`
- Test: `tests/unit/mpp-form.test.js`

**Interfaces:**
- Produces:
  - `MPP_FIELD_SCHEMA: Record<1|2|3|4|5|6, Array<{name,label,kind,required,options?}>>` where `kind` is `"text" | "textarea" | "number" | "select" | "checkboxes"` and `options` is `"form"` when values come from the MPP add page.
  - `fiscalYear(iso: string): number` — CE year of the Thai fiscal year.
  - `formatMppDate(iso: string): string` — `"dd/mm/yyyy"` in BE.
  - `assembleMission({type, task, profile, values}): {entries: Array<[string,string]>, missing: Array<{name,label}>}`.
  - `allowedFieldNames(type: number): Set<string>`.
  - The task's `project` maps to that type's title field: `1,2,3,6 → topic`, `4 → prjct_name`, `5 → act_name`.

- [ ] **Step 1: Write the failing tests**

```js
import test from "node:test";
import assert from "node:assert/strict";
import { fiscalYear, formatMppDate, assembleMission, allowedFieldNames } from "../../js/domain/mpp-form.js";

test("fiscalYear follows October to September", () => {
  assert.equal(fiscalYear("2026-11-05"), 2027);
  assert.equal(fiscalYear("2026-09-30"), 2026);
  assert.equal(fiscalYear("2026-10-01"), 2027);
});

test("formatMppDate writes Buddhist-era day/month/year", () => {
  assert.equal(formatMppDate("2026-11-05"), "05/11/2569");
});

test("assembleMission fills task, profile and per-type values", () => {
  const { entries, missing } = assembleMission({
    type: 4,
    task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "กิจกรรมทดสอบ" },
    profile: { provinceId: "94", districtId: "9401", tambonId: "940101", mcode: "94010101",
      supervisorName: "ผู้รับรอง", supervisorPstn: "ตำแหน่ง", typeOrgId: "TO-000001", orgListId: "1" },
    values: { obj_prjct: "วัตถุประสงค์", msn_vlntr: "ภารกิจ", rslt_act: "ผล", num_prtcpnt: "10" },
  });
  assert.deepEqual(missing, []);
  assert.deepEqual(Object.fromEntries(entries), {
    yr_bg: "2027", date_work: "05/11/2569", time_b: "08:30", time_e: "12:00",
    province_id: "94", district_id: "9401", tambon_id: "940101", mcode: "94010101",
    spvr_name: "ผู้รับรอง", spvr_pstn: "ตำแหน่ง", type_org_id: "TO-000001",
    type_org_list_id: "1", prjct_name: "กิจกรรมทดสอบ",
    obj_prjct: "วัตถุประสงค์", msn_vlntr: "ภารกิจ", rslt_act: "ผล", num_prtcpnt: "10",
  });
});

test("assembleMission reports missing required fields by label", () => {
  const { missing } = assembleMission({ type: 4, task: { date: "2026-11-05", timeStart: "08:30", timeEnd: "12:00", project: "x" }, profile: {}, values: {} });
  assert.ok(missing.some((f) => f.name === "spvr_name"));
  assert.ok(missing.some((f) => f.name === "rslt_act"));
});

test("allowedFieldNames matches the schema", () => {
  assert.ok(allowedFieldNames(4).has("msn_vlntr"));
  assert.ok(!allowedFieldNames(4).has("cnflct_decs"));
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/unit/mpp-form.test.js`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `js/domain/mpp-form.js`**

Write the schema for type 4 (and placeholders for 1,2,3,5,6 filled by Task 7) with the required fields recorded in the spec. Profile mapping: `provinceId→province_id`, `districtId→district_id`, `tambonId→tambon_id`, `mcode→mcode`, `supervisorName→spvr_name`, `supervisorPstn→spvr_pstn`, `typeOrgId→type_org_id`, `orgListId→type_org_list_id`. Task mapping: `project→` the type's title field per the interface above, `date→date_work`, `timeStart→time_b`, `timeEnd→time_e`. Build `entries` in schema order; skip empty values; `missing` lists required fields with empty value (profile names use the friendly label from the schema).

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test tests/unit/mpp-form.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add js/domain/mpp-form.js tests/unit/mpp-form.test.js
git commit -m "feat: add shared MPP form schema and mission assembly"
```

---

### Task 2: Worker MPP client (session, add page, mission create, references)

**Files:**
- Create: `cloudflare/mpp-relay/src/mpp.js`
- Test: `tests/unit/mpp-worker-client.test.js`

**Interfaces:**
- Produces: `createMppClient({baseUrl, user, pass, fetchImpl = fetch})` returning
  - `formOptions(type: number): Promise<{fields: Record<string, Array<{value:string,label:string}>>}>`
  - `createMission({type: number, entries: Array<[string,string]>}): Promise<{status:string, message?:string, mppId?:string}>`
  - `reference(kind: "district"|"tambon"|"moo"|"orgs", params: Record<string,string>): Promise<unknown[]>`
- Internal exports for tests: `parseFormOptions(html)`, `parseHiddenToken(html)`.

- [ ] **Step 1: Write the failing tests** covering login failure, add page without token, success, `time_out`, and option parsing (selects plus checkbox groups). Fake `fetchImpl` returns queued responses; assert login sends `user`/`pass`, add post is `multipart/form-data` with `token` and entry pairs, and status mapping is unchanged (`time_out` stays `time_out`).

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/unit/mpp-worker-client.test.js`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the client**

Behavior: one login per call; cookie from `Set-Cookie`; `GET /mission/mission<N>_add` then extract `<input ... name="token" value="...">`; build `FormData` from entries plus `token`; post to `/api/mission/mission<N>_add` (the page at `/mission/mission<N>_add` is the form; `docs/mpp-api.md:51` gives the POST path); parse JSON `{status}`; on success attempt `GET`-free list lookup with `POST /api/mission/mission<N>_list` filtered by `date_b`/`date_e` equal to the mission date (both formats of the date), match the first row whose `topic` equals the submitted `topic`, and return its `id` as `mppId`; any failure there leaves `mppId` undefined. `parseFormOptions` returns every `<select name=...>` option and every `input[type=checkbox|radio][name]` grouped by name, decoding entities.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test tests/unit/mpp-worker-client.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add cloudflare/mpp-relay/src/mpp.js tests/unit/mpp-worker-client.test.js
git commit -m "feat: add MPP relay client for forms and mission creation"
```

---

### Task 3: Worker HTTP app with Firebase token auth and CORS

**Files:**
- Create: `cloudflare/mpp-relay/src/auth.js`
- Create: `cloudflare/mpp-relay/src/index.js`
- Create: `cloudflare/mpp-relay/wrangler.jsonc`
- Test: `tests/unit/mpp-worker-app.test.js`

**Interfaces:**
- `createApp({verifyToken, mpp, now = () => Date.now()})` → `(request: Request) => Promise<Response>`.
- `createVerifier({projectId, allowedUid, fetchImpl = fetch, now})` → `(token: string) => Promise<boolean>`.
- Routes: `POST /missions` `{type, entries}`; `GET /form/:type`; `GET /reference/:kind?...`.
- CORS: allowed origins exactly `https://jeffinz.github.io` and `http://localhost:4173`; preflight answers 204 with `Access-Control-Allow-Headers: authorization, content-type`.

- [ ] **Step 1: Write the failing tests** with a fake verifier and fake mpp: 401 without/with bad token, 403 for a disallowed origin preflight, 200 for an allowed POST, 400 for an unknown type, 400 for entries naming a field outside `allowedFieldNames(type)`, and `GET /form/4` passing through. Assert the token check runs before any mpp call. The Worker imports the field whitelist from `../../../js/domain/mpp-form.js` (Wrangler bundles relative imports outside `src/`).

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/unit/mpp-worker-app.test.js`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `auth.js` and `index.js`**

Verifier: split the JWT, fetch Google JWKS (`https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com`), cache keys in module scope, import with `crypto.subtle.importKey("jwk", key, {name:"RSASSA-PKCS1-v1_5", hash:"SHA-256"}, false, ["verify"])`, verify signature over `header.payload`, then check `exp`, `aud === projectId`, `iss === "https://securetoken.google.com/" + projectId`, `sub === allowedUid`. `index.js` wires `createVerifier` from `env.PROJECT_ID`, `env.ALLOWED_UID`, and `createMppClient` from `env.MPP_USER`, `env.MPP_PASS`; returns JSON errors with CORS headers.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test tests/unit/mpp-worker-app.test.js`
Expected: PASS.

- [ ] **Step 5: Add `wrangler.jsonc`**

```jsonc
{
  "name": "mpp-relay",
  "main": "src/index.js",
  "compatibility_date": "2026-11-01",
  "workers_dev": true
}
```

- [ ] **Step 6: Commit**

```bash
git add cloudflare/mpp-relay tests/unit/mpp-worker-app.test.js
git commit -m "feat: add authenticated MPP relay Worker"
```

---

### Task 4: Deploy configuration and planner relay client

**Files:**
- Create: `js/mpp-relay-config.js`
- Create: `js/domain/mpp-relay-client.js`
- Test: `tests/unit/mpp-relay-client.test.js`

**Interfaces:**
- `RELAY_URL = "https://mpp-relay.k-khemkhao.workers.dev"` exported from config.
- `createRelayClient({baseUrl, getIdToken, fetchImpl})` returning
  - `formOptions(type)`, `sendMission({type, entries})`, `reference(kind, params)`
  - `sendMission` sends `Authorization: Bearer <idToken>` and returns parsed JSON; throws `Error` with the relay's message on non-2xx.

- [ ] **Step 1: Write the failing tests**: token attached, JSON body shape, error message propagation, URL encoding for reference params.
- [ ] **Step 2: Run the test to verify it fails** — `node --test tests/unit/mpp-relay-client.test.js`.
- [ ] **Step 3: Implement both modules.**
- [ ] **Step 4: Run the test to verify it passes.**
- [ ] **Step 5: Commit** — `feat: add planner relay client`.

---

### Task 5: Firestore profile collection, rules, and settings UI

**Files:**
- Modify: `firestore.rules`
- Modify: `index.html` (settings modal)
- Modify: `js/app.js` (profile listener, profile form, save)
- Modify: `tests/rules/firestore.rules.test.js`
- Modify: `tests/e2e/helpers.js` (relay stub helper)
- Test: `tests/e2e/mpp-profile.spec.js`

**Interfaces:**
- Firestore doc `mppProfile/default` with `{provinceId, districtId, tambonId, mcode, supervisorName, supervisorPstn, typeOrgId, orgListId}`.
- App state gains `profile` (object or null); exposes `state.profile` to the task modal.
- E2E helper `stubRelay(page, routes)` intercepts `RELAY_URL/**`, answers preflight `OPTIONS` with CORS headers, and fulfills per-route JSON.

- [ ] **Step 1: Add rules test** asserting the owner can read/write `mppProfile/default` and a non-owner cannot.
- [ ] **Step 2: Run rules tests to verify the new test fails** — `sh scripts/test-rules`.
- [ ] **Step 3: Update `firestore.rules`** to allow `mppProfile` in the owner collection allowlist.
- [ ] **Step 4: Run rules tests to verify they pass.**
- [ ] **Step 5: Write failing e2e** `mpp-profile.spec.js`: open settings, fill supervisor name/position, choose province/district/tambon/village and org from stubbed `/form/4` + `/reference/*`, save, reopen settings, values persist.
- [ ] **Step 6: Add settings markup and app wiring** (listeners on `mppProfile/default`, form population, `setDoc`). Save button text "บันทึกโปรไฟล์ MPP".
- [ ] **Step 7: Run `npm run test:e2e`** — new spec passes, existing specs unchanged.
- [ ] **Step 8: Commit** — `feat: add MPP profile settings`.

---

### Task 6: Task modal MPP section, send flow, and status

**Files:**
- Modify: `index.html` (task modal)
- Modify: `js/app.js`
- Modify: `css/style.css`
- Test: `tests/e2e/mpp-send.spec.js`

**Interfaces:**
- Task doc gains `mpp: {type, values, status, mppId?, sentAt?, message?}` where `status` ∈ `sending|sent|needs_check|error`.
- New DOM ids: `task-mpp-enabled`, `task-mpp-type`, `task-mpp-fields`, `task-mpp-status`.
- App functions: `renderMppFields(type, values)`, `readMppValues()`, `sendTaskToMpp(taskId)`.
- Calendar/list task nodes gain class `mpp-sent`, `mpp-needs-check`, or `mpp-error` when the task has an `mpp.status`.

- [ ] **Step 1: Write failing e2e** with stubbed relay: (a) save with MPP enabled → task appears, relay called once, status `sent`; (b) relay returns `time_out` → task remains, status `error` + message; (c) relay returns `dup_snd` → status `needs_check`; (d) MPP unchecked → no relay call; (e) opening a sent task shows fields and does not resend on edit.
- [ ] **Step 2: Run the spec to verify it fails.**
- [ ] **Step 3: Add markup**: checkbox "บันทึกเข้า MPP ด้วย", type select for the 6 types, container for dynamic fields, status line.
- [ ] **Step 4: Wire rendering** from `MPP_FIELD_SCHEMA[type]`, hiding fields supplied by task/profile; profile-missing disables the section with a link to settings.
- [ ] **Step 5: Wire save**: persist task with `mpp.values` first; then if enabled call `sendTaskToMpp`; update the same doc with `mpp.status`; disable the save button while sending.
- [ ] **Step 6: Map relay statuses** `success→sent`, `dup_snd|duplc→needs_check`, anything else → `error`; store `message`.
- [ ] **Step 7: Style the status** — calendar/list task nodes get a small marker via `css/style.css` for `mpp-sent`, `mpp-needs-check`, `mpp-error`; none changes click behavior.
- [ ] **Step 8: Run `npm run check`** — all green.
- [ ] **Step 9: Commit** — `feat: send planner tasks to MPP`.

---

### Task 7: Mission types 1, 2, 3, 5, 6

**Files:**
- Modify: `js/domain/mpp-form.js`
- Modify: `tests/unit/mpp-form.test.js`
- Modify: `tests/e2e/mpp-send.spec.js`

**Interfaces:** each type's schema entry adds the required fields from the spec's matrix:
- 1: `topic, type_cnflct_id, cnflct_decs, type_cnflct_lv_id, type_cnflct_lv_decs, cnflct_axs[] (checkboxes), type_manage_id`
- 2: `topic, num_prtcpnt, rslt_act, cmm_id[] , cmm_gdln_id[]`
- 3: `topic, type_vlntr_id, type_cprtn_id, rslt_act`
- 5: `type_vlntr_id, type_org_id, act_name, obj_prjct, place, rslt_act`
- 6: `type_org_id, topic, detail`
Fields with `options:"form"` render from `GET /form/:type`; multi-selects submit one entry per checked value.

- [ ] **Step 1: Write failing unit tests** per type: required list matches spec matrix; `assembleMission` emits repeated entries for arrays.
- [ ] **Step 2: Verify failure** — `node --test tests/unit/mpp-form.test.js`.
- [ ] **Step 3: Add schemas and array handling.**
- [ ] **Step 4: Add one e2e** sending a type-1 mission with two `cnflct_axs[]` values.
- [ ] **Step 5: Run `npm run check`.**
- [ ] **Step 6: Verify each type's fields against the live add form** with a read-only capture (`GET /mission/mission<N>_add`); if a required field is missing from the schema, add it with its label from the form.
- [ ] **Step 7: Commit** — `feat: support every MPP mission type`.

---

### Task 8: Deploy, live acceptance, documentation

**Files:**
- Modify: `docs/mpp-api.md`
- Modify: `README.md`
- Modify: `gotchas.md`
- Modify: `journal/2026-12-04.md`

- [ ] **Step 1: Deploy the relay** from `cloudflare/mpp-relay`:

```bash
npx wrangler deploy
printf '%s' "$MPP_USER" | npx wrangler secret put MPP_USER
printf '%s' "$MPP_PASS" | npx wrangler secret put MPP_PASS
printf '%s' "fwFVnL8H3Fg0oxPsAaQvrtyFvPh2" | npx wrangler secret put ALLOWED_UID
printf '%s' "mpp-planner" | npx wrangler secret put PROJECT_ID
```

- [ ] **Step 2: Smoke test** the deployed URL with a real Firebase ID token from the signed-in app; expect `200` from `GET /form/4`.
- [ ] **Step 3: Live acceptance** — owner signs in at `http://localhost:4173`, saves one task titled "ทดสอบระบบ planner — ลบได้" with the mission fields filled in the form (no profile), confirms it appears in MPP, and records the result in the journal. Do not delete it automatically; the owner may remove it in MPP.

**Order of business:** run this task only after explicit owner go-ahead for the live write.

- [ ] **Step 4: Document** the write endpoints, relay URL, status machine, and deployment steps in `docs/mpp-api.md` and `README.md`; add gotchas for the token-per-submission requirement and the `needs_check` status.
- [ ] **Step 5: Run `npm run check`** and commit — `docs: document MPP write integration`.

### Task 9: Make the mission form the planner form (owner change request, 2026-12-04)

The owner rejected the optional checkbox model: the planner's add-task form must *be* the MPP mission form, not a planner task with an optional copy sent to MPP. Run this task before Task 8's live acceptance (the deploy is already done).

**Files:**
- Modify: `index.html`
- Modify: `js/app.js`
- Modify: `tests/e2e/mpp-send.spec.js`
- Modify: `docs/superpowers/specs/2026-12-04-mpp-write-integration-design.md` (already updated; read the UI and flow sections)

**Interfaces:**
- Remove the `task-mpp-enabled` checkbox and every read of it.
- Keep `task-mpp-type`, `task-mpp-fields`, `task-mpp-status`, `task-mpp-profile-link` and their behaviour.
- A task always carries `mpp: { type, values, status }`. New saves use `sending`; a save of a task already `sent` or `needs_check` keeps that status and sends nothing.

- [ ] **Step 1: Write failing e2e tests** in `tests/e2e/mpp-send.spec.js`: (a) a new save with no checkbox present posts the mission and shows `ส่งเข้า MPP แล้ว`; (b) with no profile, the save is blocked with a message naming the profile and no `POST /missions`; (c) when a required per-type field is empty, the save is blocked with a message naming the missing field and no `POST /missions`, and no task doc is written; (d) an edit of a `sent` task does not post again.
- [ ] **Step 2: Verify failure** — `npx playwright test tests/e2e/mpp-send.spec.js`.
- [ ] **Step 3: Implement.** In `index.html`, delete the `task-mpp-enabled` row and reword the section heading so the mission fields read as part of the task form, not a separate MPP block. In `js/app.js`: `setupMppSection` renders type and fields unconditionally; `syncMppEnabled` enables controls whenever a profile exists and shows the profile link otherwise; `saveTask` refuses to save without a profile, refuses to save when `assembleMission` reports `missing` (toast names the labels), always writes `mpp` with `sending` before the relay call for new/unsent tasks, and keeps the existing no-resend rule for `sent`/`needs_check`.
- [ ] **Step 4: Run `npm run check`.**
- [ ] **Step 5: Commit** — `feat: make the planner form the MPP mission form`.

### Task 10: Mission fields per task, no profile (owner change request, 2026-12-04)

Owner feedback: the mission text fields must be typeable; province, district, tambon, village, supervisor name and position, agency type and agency list must be entered separately in each task, not taken from a profile; the form must not be split into planner data and MPP data. Spec's "โครงสร้างข้อมูล", "การแมปฟิลด์" and "UI" sections are updated and binding.

**Files:**
- Modify: `js/domain/mpp-form.js`
- Modify: `js/app.js`
- Modify: `index.html`
- Modify: `css/style.css`
- Modify: `firestore.rules`
- Modify: `tests/unit/mpp-form.test.js`
- Modify: `tests/e2e/mpp-send.spec.js`
- Delete: `tests/e2e/mpp-profile.spec.js`
- Modify: `tests/rules/firestore-rules.test.js`

**Interfaces:**
- `assembleMission({ type, task, values })` — no `profile`. Shared fields resolve from `values` only.
- Every type's schema carries `province_id`, `district_id`, `tambon_id`, `mcode`, `spvr_name`, `spvr_pstn`; types 2, 4, 5, 6 also carry `type_org_id` and `type_org_list_id`; types 1 and 3 do not have agency controls on their add pages.
- Field descriptor gains `options: "reference"` with `referenceKind` (`district`, `tambon`, `moo`, `orgs`) and `parent` (the field whose value is passed as `id` to `GET /reference/:kind`). `province_id` and `type_org_id` use `options: "form"`.
- Every control is enabled; nothing is disabled for lack of a profile.

- [ ] **Step 1: Write failing unit tests**: `assembleMission` returns `province_id`/`spvr_name` from `values` with no profile argument; `autoFieldNames` returns only `yr_bg`, `date_work`, `time_b`, `time_e` and the title field; `allowedFieldNames` includes the shared fields for all six types.
- [ ] **Step 2: Write failing e2e**: fill a type-4 task entirely from the form (province and agency from stubbed form options, district/tambon/village/agency list from stubbed reference responses, supervisor name/position typed), save, and assert the posted entries carry all of them; assert a text field accepts typed text (the missing-profile disable bug).
- [ ] **Step 3: Implement the schema and `assembleMission`** per the Interfaces block.
- [ ] **Step 4: Remove the profile feature**: `state.profile` and its snapshot, the settings section, `task-mpp-profile-link`, profile select loaders, `mppProfile` in `firestore.rules`, and the profile e2e spec. Keep the dependent-select logic, rewritten to work on the task form's fields and driven by `parent`.
- [ ] **Step 5: Render the mission fields inline** in the task modal with no MPP heading or planner/MPP split, and no disabled controls.
- [ ] **Step 6: Run `npm run check`.**
- [ ] **Step 7: Commit** — `feat: enter mission fields per task without a profile`.
