# Task Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner saves a task's MPP form as a named template and starts a new task from it.

**Architecture:** A template is a copy of the task's reusable fields in a new Firestore collection `templates`. A pure module `js/domain/templates.js` converts between a form snapshot, a template doc, and the values the add form needs. The task modal gets a template picker (new tasks only) and a save button. The MPP sync never reads `templates`.

**Tech Stack:** Vanilla JS modules, Firebase Firestore (emulator), `node --test`, Playwright.

**Spec:** none written. The decisions came from the chat of 2026-12-18 and are in "Decisions" below.

## Decisions (from the owner)

- Main use: tasks sent to MPP. A template keeps the MPP type and the values the owner typed.
- A template keeps no date, no end date, no `mppId`, no send status, no attachments. A bound `mppId` copied to a new task would tie it to the old MPP mission.
- Recurring tasks (repeat every week) are out of scope.
- Templates are not part of `scripts/backup.mjs` or `sync-backup.js`; the backup covers the one-time wipe only.

## Global Constraints

- Every new hand-written file starts with two `ABOUTME: ` comment lines.
- Texts stay plain Thai; no friendly copy ("ถ้อยคำเป็นมิตรไม่จำเป็น").
- `templates` must stay out of `COLLECTIONS` in `js/app.js`: that list gates the first render and the start of auto sync.
- No `alert`, `confirm` or `prompt`; use `confirmDialog` for the delete question.
- Keep the e2e ids and classes listed in `DESIGN.md`.

## Review Focus

- A saved district, sub-district or village is no longer in the relay's list: the field opens empty, no crash, no stale value sent.
- A template saved from a course (`kind: DEVELOPMENT`) opens as a course with its fields; the end date stays empty.
- Picking a template, then switching the type select: values of the old type do not leak into the new form.
- Opening a template on a day that is full or a rest day: the normal save rules still block it; the template does not bypass `addBlockReason`.
- Editing an existing task shows no template picker, and saving a template from an edit copies no `mppId`.

---

### Task 1: Rules and the pure template module

**Files:**
- Modify: `firestore.rules` (the `collection in [...]` list)
- Modify: `tests/rules/firestore-rules.test.js:39` (the collection loop)
- Create: `js/domain/templates.js`
- Create: `tests/unit/templates.test.js`

**Interfaces:**
- Produces, in `js/domain/templates.js`:
  - `templateName(project: string): string` → first line of `project`, trimmed, cut to 60 characters.
  - `buildTemplate({ project, slot, timeStart, timeEnd, kind, type, values }): object` → `{ name, project, slot, timeStart, timeEnd, mpp: { type | kind, values } }`. `kind` is `"development"` for a course (use the `DEVELOPMENT` constant the app already imports); otherwise `type` is the mission type number. Never both.
  - `seedFromTemplate(template): { project, slot, timeStart, timeEnd, mpp: { type | kind, values } }` → the same fields, with `values` copied so the caller cannot change the stored object.

- [ ] **Step 1: Write failing tests** in `tests/unit/templates.test.js`:
  - `templateName` cuts "a".repeat(80) to 60 characters and takes only the first line of "บรรทัดแรก\nบรรทัดสอง".
  - `buildTemplate` for type 1 returns `mpp: { type: 1, values }` with no `kind` key; for a course returns `mpp: { kind: DEVELOPMENT, values }` with no `type` key.
  - `buildTemplate` result has no `date`, `endDate`, `mppId`, `status`, `id` keys.
  - `seedFromTemplate(t).mpp.values` deep-equals `t.mpp.values` and is not the same object.
- [ ] **Step 2: Run** `node --test tests/unit/templates.test.js` → FAIL (module missing).
- [ ] **Step 3: Implement** the three functions in `js/domain/templates.js`. Import `DEVELOPMENT` from the module where `js/app.js` takes it from.
- [ ] **Step 4: Rules.** Add `"templates"` to the list in `firestore.rules`; add `"templates"` to the loop in `tests/rules/firestore-rules.test.js`.
- [ ] **Step 5: Run** `node --test "tests/unit/**/*.test.js"` (the directory form fails) → PASS, and `sh scripts/test-rules` → PASS.
- [ ] **Step 6: Commit** `feat: template rules and pure template module`.

### Task 2: Load, save, pick and delete templates in the task modal

**Files:**
- Modify: `index.html` (inside `#task-form`, before the date label; footer button)
- Modify: `js/app.js` (`state`, snapshot list near line 2449, `openTaskModal` near line 762, `setupMppSection` near line 2148, button wiring)
- Modify: `css/style.css` (picker row only; reuse existing control styles)
- Test: `tests/e2e/task-templates.spec.js`

**Interfaces:**
- Consumes: `buildTemplate`, `templateName`, `seedFromTemplate` (Task 1); `readMppValues()`, `pickedType()`, `readTime`, `confirmDialog`, `toast`, `showModal`, `db`, `doc`, `collection`, `setDoc`, `deleteDoc` already in `js/app.js`.
- Produces: `state.templates: Array<{ id, name, ... }>` sorted by `name` (Thai locale); element ids `task-template` (select, first option "ไม่ใช้แม่แบบ"), `btn-template-delete`, `btn-save-template`; `setupMppSection(task, seed = null)` where `seed` is `{ type | kind, values }` and the section opens with that type and values, unlocked, with no status.

- [ ] **Step 1: Write failing e2e** in `tests/e2e/task-templates.spec.js`. Reuse `resetEmulators`, `signInAsOwner`, `stubRelay`, `openTaskModal`, the `relayRoutes` shape from `tests/e2e/mpp-edit-delete.spec.js`. Tests:
  - saving a template from a filled new task adds one option to `#task-template` named from the project text, and a `templates/*` doc holds `mpp.values` with no `date` and no `mppId`.
  - opening a new task on another day and picking the template fills project, slot, times and the MPP fields; the date is the day opened.
  - the picker is hidden when an existing task is opened (Review Focus 5), and saving a template from it writes no `mppId`.
  - a saved sub-district absent from the relay list opens empty and the progress count shows it missing (Review Focus 1).
  - delete: `#btn-template-delete` asks through the confirm dialog; Cancel keeps it, OK removes the doc and the option.
  - picking a template, then changing `#task-mpp-type`, shows the new type's form with none of the old values (Review Focus 3).
  - a template on a rest day: save is blocked with the usual message (Review Focus 4).
  - a course template opens the course fields with `#task-end-date` empty (Review Focus 2).
- [ ] **Step 2: Run** `sh scripts/test-e2e task-templates` → FAIL (elements missing).
- [ ] **Step 3: Markup.** In `index.html` add the picker row (select + delete button) as the first child of `.task-left`, `hidden` by default; add `#btn-save-template` (class `ghost`) to the footer before `#btn-cancel`. Plain Thai labels: "เริ่มจากแม่แบบ", "ลบแม่แบบ", "บันทึกเป็นแม่แบบ".
- [ ] **Step 4: Load.** Add `templates: []` to `state`. Add one `onSnapshot(collection(db, "templates"), ...)` after the `workdays` one: set `state.templates` sorted by name, refill the select, error → `console.error` only. Do not add it to `COLLECTIONS`.
- [ ] **Step 5: Open.** In `openTaskModal`, for a new task show the picker (hidden for an edit) and reset it to "ไม่ใช้แม่แบบ". Add the `change` handler: on a pick, write project, slot, both times from `seedFromTemplate`, then call `setupMppSection(null, seed.mpp)`; on "ไม่ใช้แม่แบบ" do nothing. `setupMppSection(task, seed)` takes type and values from `seed` when `task` is null.
- [ ] **Step 6: Save and delete.** `#btn-save-template` reads the form (`project`, `slot`, times, `pickedType()`, `readMppValues()`), requires a non-empty project (else focus it), builds the template, writes `templates/<new id>` with `setDoc`, toasts "บันทึกแม่แบบแล้ว". `#btn-template-delete` asks `confirmDialog`, then `deleteDoc`.
- [ ] **Step 7: Run** `sh scripts/test-e2e task-templates` → PASS; `npx eslint .` → clean.
- [ ] **Step 8: Check** at 768 px and 1280 px with a screenshot; the picker row must not push the date field off screen.
- [ ] **Step 9: Commit** `feat: start a task from a saved template`.

### Task 3: Docs and full check

**Files:**
- Modify: `DESIGN.md` (new ids), `gotchas/data-and-sync.md` (the `templates` collection stays out of `COLLECTIONS`, and why), `journal/2026-12-18.md`
- Modify: `firestore.rules` deployment note in `gotchas/dev-and-deploy.md` (production rules are deployed by hand)

- [ ] **Step 1:** Write the three doc entries.
- [ ] **Step 2: Run** `sh scripts/check` in the background; expect "== all checks passed ==". A flaky sign-in failure that passes on rerun is reported, not hidden.
- [ ] **Step 3: Commit** `docs: templates in DESIGN, gotchas and journal`.
- [ ] **Step 4:** Ask the owner before merge, and before deploying the new rules to production: the app cannot save a template until `firestore.rules` is deployed.

## Self-review

- Coverage: save, pick, delete, rules, no `mppId`, course, stale options, rest day, edit mode: each has a test above.
- Names: `buildTemplate`, `templateName`, `seedFromTemplate`, `task-template`, `btn-template-delete`, `btn-save-template`, `setupMppSection(task, seed)` match across tasks.
- Size: about 250 changed lines including tests.

## Open risk

I did not read `loadReferenceField` and `loadFormFieldOptions` to confirm they leave a field empty when the saved value is missing from the list. Task 2's stale-option test proves it; if it fails, fix in those functions.
