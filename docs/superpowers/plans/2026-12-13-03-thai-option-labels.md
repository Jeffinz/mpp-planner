# Thai Option Labels and the Type 1 Stakeholder Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every radio and checkbox option in the planner shows MPP's own Thai text instead of codes (`TL-*`, `TX-*`, `H/L`, `C/N/R`, `P1`–`P4`), and type 1 missions carry MPP's stakeholder table.

**Architecture:** Fix the Worker's `parseFormOptions` so a radio/checkbox reads the Thai text MPP puts in the `<div>` after its `<label>`. Add the stakeholder table as one schema field of kind `stakeholders` whose values are stored flat under MPP's real names `stkhldr[<no>][<column>]`; the shared schema and a name pattern become the Worker's allowlist. The group-person list comes from a new reference kind `psn` (`api_core/get_type_psn`).

**Tech Stack:** Vanilla ES modules, Cloudflare Worker, `node --test`, Playwright + emulators.

**Spec:** `docs/superpowers/specs/2026-12-05-mpp-sync-and-redesign-design.md` — "ฟิกซ์ parser ข้อความไทย (Worker)", facts on stakeholders, "UI/สถาปัตยกรรม" (type 1 table). Index: `2026-12-13-mpp-sync-round2-index.md`. Independent of plans 1–2 in code; run after them to avoid churn in `js/domain/mpp-form.js`.

## Global Constraints

- Label lookup order per spec: adjacent text (`</label></div><div><div>TEXT</div>` within ~800 characters after the input, not past the next `<input`) → wrapping `<label>` / `for` → `data-label` / `title` → the code. Applies to every type and every radio/checkbox group.
- Thai option text comes only from MPP pages; no code-to-Thai map in planner or Worker (gotcha 2026-12-05).
- Stakeholder rows: at least 1; per row `group_psn_id` (select, `GP-…`), `group_psn_lst_id` (from `api_core/get_type_psn` by group; `OTHR` = other), `group_psn_othr` (shown and required only when `OTHR`), `pwr_inflnc_id` H/L, `type_impct_id` H/L, `stkhldr_attd_id` C/N/R, `level_pblc_id` P1–P4. MPP's validator requires every row.
- Field name pattern: `stkhldr[<no>][<column>]` (gotcha 2026-12-05).
- **Schema change → `npx wrangler deploy`** from `cloudflare/mpp-relay/` before live use (gotcha 2026-12-04).
- E2E never hits real MPP.

## Spec deviations

- **The `OTHR` option's text.** MPP's own JS adds the `OTHR` option to the group-person list, so its label is not in any HTML the Worker reads. The Worker appends `{ group_psn_lst_id: "OTHR", group_psn_lst_name: <text> }` with the text copied verbatim from MPP's JS (capture `js_script/mission/mission1_add.js` read-only in Task 1). This is the one typed copy of MPP text; it carries a comment naming its source. If นายท่านชาโดว์ prefers, the Worker can parse it out of that JS file at request time instead.

## Open questions

- Repeater index base: jquery.repeater normally writes `stkhldr[0][…]`; the spec writes `stkhldr[<no>]`. Task 1 reads `mission1_add.js` / the add page to confirm 0- or 1-based. The plan assumes **0-based** and keeps the base in one constant, `STAKEHOLDER_FIRST_INDEX`.
- Key names in `get_type_psn` rows: the spec's API table says `{ group_psn_lst_id, group_psn_lst_name }`; unverified until the capture.
- How the add page names the per-row radios before the repeater renames them (bare `pwr_inflnc_id` or `stkhldr[0][pwr_inflnc_id]`). `stakeholderOptions` accepts either.
- Whether MPP's server (not only its client validator) rejects a type 1 mission without stakeholder rows. If it does, round-1 type 1 sends from the planner have been failing; check MPP's mission1 list for planner-sent type 1 records.

## Review Focus

- A checkbox whose adjacent `<div>` is empty must fall back to its wrapping label or code, not to the next option's text — test in Task 2.
- A page where a radio has no adjacent `<div>` but the next radio does must not borrow the neighbour's text — test in Task 2 (lookahead stops at the next `<input`).
- Removing the middle of three stakeholder rows must renumber names so MPP gets `0, 1` with no gap — test in Task 4 (domain) and Task 5 (e2e).
- Switching a row's group must clear its person list and the "other" text before the new list loads (the same trap as gotcha 2026-12-04 on dependent dropdowns) — test in Task 5.
- Editing a stored type 1 task must render its saved rows with their Thai option text — test in Task 5.

---

### Task 1: Capture the type 1 add form and its JS (read-only)

**Files:**
- Create: `tests/fixtures/mpp/mission1-add.html` (if plan 1 did not already), `tests/fixtures/mpp/mission1-add-js.txt` (the lines of `js_script/mission/mission1_add.js` that build the repeater and add `OTHR`, de-identified)
- Modify: `scripts/mpp-capture.mjs` — allow `/js_script/mission/` paths (GET, read-only); its unit test gains one case

- [ ] **Step 1: Write the failing test** in `tests/unit/mpp-capture.test.js`: `parseCaptureArgs(["/js_script/mission/mission1_add.js"])` is accepted.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-capture.test.js` — Expected: FAIL (`read-only` error).
- [ ] **Step 3: Implement**; run — Expected: PASS. Commit — `feat: allow capturing MPP form scripts`.
- [ ] **Step 4 (owner, live read-only, needs go-ahead):** capture `/mission/mission1_add` and `/js_script/mission/mission1_add.js`; record in the fixture text file: the repeater list name, the index base, the `OTHR` option text, and the stakeholder column headings. Commit — `test: add type 1 add form fixtures`.

---

### Task 2: Worker label parser reads the adjacent Thai text

**Files:**
- Modify: `cloudflare/mpp-relay/src/mpp.js` — `inputControls` (`:67-89`)
- Test: `tests/unit/mpp-worker-client.test.js` — keep `parseFormOptions groups selects and checkboxes by name` (`:304-318`) unchanged; append new tests

**Interfaces:**
- Produces: `adjacentOptionText(html: string, inputEnd: number): string` (exported for tests) — searches `html.slice(inputEnd, min(inputEnd + 800, nextInputStart))` for `</label>\s*</div>\s*<div[^>]*>\s*<div[^>]*>([\s\S]*?)</div>`; returns `textOf(match)` or `""`.
- `inputControls` label order: `adjacentOptionText` → wrapping label → `for` label → `data-label` → `title` → value.

- [ ] **Step 1: Write the failing tests**:

```js
const RADIO_PAGE = `
<div class="col"><label class="radio"><input type="radio" name="type_cnflct_lv_id" value="TL-000001"/><span></span></label></div><div><div>ระดับต่ำ</div></div>
<div class="col"><label class="radio"><input type="radio" name="type_cnflct_lv_id" value="TL-000002"/><span></span></label></div><div><div>ระดับสูง</div></div>
<div class="col"><label class="checkbox"><input type="checkbox" name="cnflct_axs[]" value="TX-000001"/><span></span></label></div><div><div></div></div>
<div class="col"><label class="checkbox"><input type="checkbox" name="cnflct_axs[]" value="TX-000002"/><span></span></label></div>
<div class="col"><label class="checkbox"><input type="checkbox" name="cnflct_axs[]" value="TX-000003"/><span></span></label></div><div><div>ระนาบผู้นำ</div></div>`;

test("radio and checkbox labels come from the div after the label", () => {
  const { fields } = parseFormOptions(RADIO_PAGE);
  assert.deepEqual(fields.type_cnflct_lv_id, [
    { value: "TL-000001", label: "ระดับต่ำ" }, { value: "TL-000002", label: "ระดับสูง" },
  ]);
});
test("an empty adjacent div and a missing one fall back to the code, never the neighbour", () => {
  const { fields } = parseFormOptions(RADIO_PAGE);
  assert.deepEqual(fields["cnflct_axs[]"].map((o) => o.label), ["TX-000001", "TX-000002", "ระนาบผู้นำ"]);
});
```

  When Task 1's fixture exists, add: `every radio and checkbox on the type 1 add page has Thai text` — no label matches `/^(TL|TX|TF|TM|GP)-\d+$|^(H|L|C|N|R|P[1-4])$/`.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-worker-client.test.js` — Expected: the new tests FAIL (labels are codes).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS, including `:304` unchanged.
- [ ] **Step 5: Commit** — `fix: read MPP option text from the div after each radio and checkbox`

---

### Task 3: Reference kind `psn` (Worker + planner option keys)

**Files:**
- Modify: `cloudflare/mpp-relay/src/mpp.js` — `REFERENCE_PATHS` (`:7-12`) gains `psn: "get_type_psn"`; `reference()` (`:317-342`) appends the `OTHR` row for `psn` (text per Spec deviations)
- Modify: `js/app.js` — `OPTION_LABEL_KEYS` (`:1033`) gains `"group_psn_lst_name"`; `REFERENCE_VALUE_KEYS` (`:1037-1042`) gains `psn: "group_psn_lst_id"`
- Test: `tests/unit/mpp-worker-client.test.js`, `tests/unit/mpp-worker-app.test.js`

**Interfaces:**
- `GET /reference/psn?id=GP-000001` → `[{ group_psn_lst_id, group_psn_lst_name }, …, { group_psn_lst_id: "OTHR", group_psn_lst_name: <MPP text> }]`.

- [ ] **Step 1: Write the failing tests**: client posts `id=GP-000001` to `/api/api_core/get_type_psn` and the answer ends with the `OTHR` row; app route `/reference/psn` passes through (200).
- [ ] **Step 2: Run** both files — Expected: FAIL (`unknown kind psn`).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: add the stakeholder person list to the relay`

---

### Task 4: Stakeholder schema and assembly (domain)

**Files:**
- Create: `js/domain/stakeholders.js`
- Modify: `js/domain/mpp-form.js` — type 1 schema (`:51-63`) gains the field after `type_manage_id`; `assembleMission` (`:202-214`) and plan 1's `assembleEdit` expand it; new `isAllowedFieldName`
- Modify: `cloudflare/mpp-relay/src/index.js` — `validateEntries` (`:53-67`) uses `isAllowedFieldName(type, name)` instead of `allowedFieldNames(type).has(name)`
- Test: `tests/unit/stakeholders.test.js` (create), `tests/unit/mpp-form.test.js`, `tests/unit/mpp-worker-app.test.js`

**Interfaces:**
- `stakeholders.js` produces:
  - `STAKEHOLDER_FIRST_INDEX = 0`
  - `STAKEHOLDER_COLUMNS = ["group_psn_id", "group_psn_lst_id", "group_psn_othr", "pwr_inflnc_id", "type_impct_id", "stkhldr_attd_id", "level_pblc_id"]`
  - `OTHER_PERSON = "OTHR"`
  - `stakeholderName(row: number, column: string): string` → `` `stkhldr[${row + STAKEHOLDER_FIRST_INDEX}][${column}]` ``
  - `isStakeholderName(name: string): boolean` — `/^stkhldr\[(\d{1,2})\]\[(<columns joined by |>)\]$/`
  - `stakeholderRows(values): Array<Record<string,string>>` — rows in index order from flat keys; no gaps.
  - `stakeholderValues(rows): Record<string,string>` — flat, renumbered from `STAKEHOLDER_FIRST_INDEX`.
  - `stakeholderMissing(rows): Array<{ row: number, column: string }>` — every column required except `group_psn_othr`, which is required only when `group_psn_lst_id === "OTHR"`; zero rows → `[{ row: 0, column: "group_psn_id" }]`.
  - `stakeholderOptions(fields, column): Array<{value,label}>` — `fields[column]`, else the first key ending in `` `[${column}]` ``.
- `mpp-form.js`: type 1 schema field `{ name: "stkhldr", label: <heading from the add page>, kind: "stakeholders", required: true }`; `assembleMission`/`assembleEdit` emit each row's columns in `STAKEHOLDER_COLUMNS` order with flat names (empty `group_psn_othr` skipped) and report missing as `{ name: "stkhldr", label: "<heading> แถวที่ <n>: <column label>" }` — column labels are the add page's column headings (Task 1 fixture).
- `isAllowedFieldName(type, name): boolean` — `allowedFieldNames(type).has(name)` or (type 1 schema has a `stakeholders` field and `isStakeholderName(name)`). `allowedFieldNames` keeps returning schema names (used by `tests/unit/mpp-form.test.js:113,118`); the literal name `stkhldr` is never sent.

- [ ] **Step 1: Write the failing tests**: round trip `stakeholderValues(stakeholderRows(v))`; removing row 1 of 3 renumbers to `0, 1`; `stakeholderMissing` with `OTHR` and empty `group_psn_othr` reports it, without `OTHR` does not; `assembleMission` type 1 emits `["stkhldr[0][group_psn_id]","GP-000001"]` etc. and reports missing rows; Worker app accepts `stkhldr[0][level_pblc_id]` for type 1, refuses it for type 4 and refuses `stkhldr[0][evil]` (400).
- [ ] **Step 2: Run** `node --test tests/unit/stakeholders.test.js tests/unit/mpp-form.test.js tests/unit/mpp-worker-app.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.** Existing test `each type's schema follows MPP's add-form field order` (`mpp-form.test.js:126`) updates its type 1 list with `stkhldr` at the position the add page shows (Task 1 fixture).
- [ ] **Step 4: Run** — Expected: PASS. `npm run check` — green.
- [ ] **Step 5: Commit** — `feat: carry the type 1 stakeholder table in the mission schema`

---

### Task 5: Stakeholder table in the task modal

**Files:**
- Modify: `js/app.js` — `renderMppFields` (`:1235-1253`): a `stakeholders` field renders `mppStakeholderTable(field, values, formFields)` instead of `mppFieldInput`; new functions `mppStakeholderTable`, `mppStakeholderRow`, `loadStakeholderPersons(rowNode, seq)`; `loadFormFieldOptions` (`:1119`) passes the form answer to the table
- Modify: `css/style.css` — `.mpp-stakeholders` table/row layout using existing tokens
- Modify: `tests/e2e/helpers.js` — `FORM_OPTIONS.fields` (`:67-82`) gains `group_psn_id`, `pwr_inflnc_id`, `type_impct_id`, `stkhldr_attd_id`, `level_pblc_id` with Thai labels as test data (e.g. `{ value: "C", label: "สนับสนุนเต็มที่" }` — spec "ข้อเท็จจริง"); `REFERENCE_ROWS.psn`
- Test: `tests/e2e/mpp-stakeholders.spec.js` (create)

**Interfaces:**
- Every cell control carries `data-field="stkhldr[<n>][<column>]"`, so `readMppValues` (`:1256`) reads the table with no change.
- Buttons: `+ เพิ่มแถว` (adds a row) and per row `ลบแถว` (hidden while only one row remains). Removing re-renders the table from `stakeholderValues(stakeholderRows(readMppValues()))`.
- `group_psn_othr` input exists only while its row's person is `OTHR` (same pattern as `syncOutsideAgencyField`, `:1195`).
- A row's group change clears that row's person and other-text first, then loads `relay.reference("psn", { id })`; stale answers dropped by `mppFieldsSeq` and the row's live group value (as `loadReferenceField`, `:1160-1188`).
- Choice controls use `mppChoiceInput` (`:877`) with options from `stakeholderOptions`.

- [ ] **Step 1: Write failing e2e tests**:
  - `type 1 options show MPP's Thai text` — the attitude select of row 1 lists `สนับสนุนเต็มที่`, never `C`.
  - `a type 1 save sends every stakeholder cell under MPP's names` — fill two rows, save, assert entries contain `stkhldr[0][stkhldr_attd_id]` = `C` and `stkhldr[1][level_pblc_id]` = `P4`.
  - `choosing OTHR asks for the other person, and the save blocks until it is typed`.
  - `removing the middle row renumbers the rest`.
  - `changing a row's group clears its person before the new list arrives` (gate the `psn` stub like `mpp-send.spec.js:378`).
  - `a stored type 1 task reopens with its rows and Thai text`.
  - Existing test `a type 1 mission sends every checked conflict plane` (`mpp-send.spec.js:232`) fills one stakeholder row so it still saves.
- [ ] **Step 2: Run** `sh scripts/test-e2e tests/e2e/mpp-stakeholders.spec.js tests/e2e/mpp-send.spec.js` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the specs, then `npm run check` — green. Take desktop and mobile screenshots of the type 1 modal.
- [ ] **Step 5: Commit** — `feat: edit the type 1 stakeholder table in the task form`

---

### Task 6: Docs, deploy, read-only label check

**Files:**
- Modify: `docs/mpp-api.md` (reference kinds list, `:152-154`; type 1 field table, `:76-92`: add the stakeholder row), `gotchas.md` (update the 2026-12-05 label entry with "fixed in parseFormOptions"; add the index base once confirmed).

- [ ] **Step 1:** Update; `npm run check` — green; commit `docs: document Thai option labels and stakeholders`.
- [ ] **Step 2 (owner go-ahead):** `npx wrangler deploy` from `cloudflare/mpp-relay/` (schema changed).
- [ ] **Step 3 (read-only check):** open a new type 1, 2 and 3 task at `http://localhost:4173`; every radio/checkbox-backed option shows Thai text. Nothing is saved. (The spec lists no live write acceptance for this feature.)
