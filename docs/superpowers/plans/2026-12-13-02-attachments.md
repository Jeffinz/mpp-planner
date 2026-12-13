# MPP Attachments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A mission can carry MPP's own file types (type 1 PDF, types 2–5 up to two images, type 6 one video), sent with create or with an edit of a mission that has no files yet, shown from MPP's URLs and never copied into the planner.

**Architecture:** A pure rule table in `js/domain/mpp-files.js` drives both the file input and the checks. The browser posts one multipart body whose leading text parts are `type`, `id`, `entries` and a `manifest`, followed by the file parts already named as MPP wants them (`pic[]`). The Worker reads only the leading parts, validates them, and splices its own leading parts (token, id, entries) in front of the untouched file bytes, so the file is streamed, not buffered. Edit reads the mission's edit page (and its detail page when needed) and refuses files with 409 when the mission already has some. After a successful write the Worker returns the deduplicated file URLs from the detail page.

**Tech Stack:** Vanilla ES modules, Cloudflare Workers streams (`FixedLengthStream`), `node --test`, Playwright + emulators.

**Spec:** `docs/superpowers/specs/2026-12-05-mpp-sync-and-redesign-design.md` — "ข้อเท็จจริงที่ตรวจกับ MPP จริง", "ข้อจำกัดที่ตามมาจากข้อเท็จจริง", "แนบไฟล์", "API ของ relay". Index: `2026-12-13-mpp-sync-round2-index.md`. Depends on plan 1 (`parseEditForm`, `MppInputError`, `/missions/edit`, `parseMultipart` e2e helper).

## Global Constraints

- Rules (from MPP's add pages, gotcha 2026-12-05): type 1 `accept="application/pdf"`, 1 file, ≤ 60 MB; types 2–5 `accept="image/*"`, 1–2 files, ≤ 10 MB each; type 6 `accept="video/mp4,video/quicktime,video/x-msvideo"`, 1 file, ≤ 60 MB. 1 MB = 1,048,576 bytes. MPP's `accept` is the type test — no extra guessing.
- MPP receives files under the name `pic[]` (the `file_attch` input name is never sent).
- **Never send `pic[]` on edit when the target already has files.** Worker: 409 `{ error: "attachment_exists" }` before any MPP write. Planner: hides the file input and says why.
- Edit with files is enabled for types 2–5 (images; type 4 live-tested). Types 1 and 6 allow files at create only until live acceptance items 5 and 6 prove edit uploads work (spec "ข้อจำกัด", risk 2).
- `mpp.attachments` holds `{ kind: "pdf" | "image" | "video", name, url }` with MPP's public URLs only; no file bytes in Firestore or the Worker.
- Detail pages print each image URL twice (`<a>` and `<img>`): dedupe.
- Files live under `/files/mission<N>/` and open without a session.
- No delete/replace of single files anywhere in the UI (MPP has no endpoint).
- E2E never hits real MPP. Worker deploy before live use (schema of the routes changes).

## Spec deviations

- **File part name.** The spec lists `files[]` from browser to Worker. This plan has the browser name file parts `pic[]` directly so the Worker can pass the bytes through without rewriting part headers; the Worker still checks every part against the manifest's names.
- **Size check in the Worker** uses the browser's manifest (name, type, size per file) plus the request's `Content-Length` bound (`≤ sum(sizes) + 64 KiB`), because a streaming Worker cannot measure each file before forwarding it. A client that lies about sizes still cannot exceed the type's total ceiling. Owner-only, token-gated route; accepted.
- **Create route body.** `POST /missions` moves from JSON to multipart with no JSON fallback (single client; Worker and planner deploy together).
- **Form sections.** The spec's "UI/สถาปัตยกรรม" asks for three sections (ข้อมูลงาน / ภารกิจ MPP / ไฟล์แนบ). The owner's change request of 2026-12-04 (`docs/superpowers/plans/2026-12-04-mpp-write-integration.md`, Task 10: "no MPP heading or planner/MPP split") forbids the first split, and the code follows it. This plan adds only the "ไฟล์แนบ" fieldset; นายท่านชาโดว์ should say which rule wins before Task 6.

## Deviations found while implementing (2026-12-13)

- **No `hasPreviewImage`.** The real type 4 edit and detail pages without images still hold `<img src="/imgs/no-img.png">` inside `#preview-img`, so "a non-empty `src` in `#preview-img`" means nothing. The only file signal is a URL under `/files/mission<N>/`; with none on the edit page the Worker reads the detail page.
- **PDF links.** Type 1 pages link the PDF through `/preview/pdf_vw?file=%2Ffiles%2Fmission1%2F…`, so `parseAttachmentUrls` also reads a link's `file` parameter. MPP appends `?tm=<time>` to every file URL; the query is dropped so a file keeps one URL.
- **`fileField` instead of `fileNames`.** `readLeadingFields` returns the name of the first file part (or null). The route refuses file parts without a manifest, a manifest without file parts, and a first file part not named `pic[]`; later parts are bounded by the Content-Length check only.
- **411 only with files.** A body without files needs no Content-Length (it is posted to MPP as a plain `FormData`), so creates and edits without files do not depend on the browser or Cloudflare passing that header.
- **`attachments` only after an upload.** The Worker reads the file URLs back only when the write sent files, so a text-only edit costs no extra MPP reads; the planner keeps its stored attachments when an answer has none.
- **409 status.** A refused edit stores `needs_check` with the Thai note (MPP was not written, so the text edit did not reach it either); the next save retries the edit.
- **Detail fixtures** are trimmed excerpts (`mission1-detail.html`, `mission2-detail.html`, `mission4-detail-no-image.html`); no type 6 mission with a video existed to capture.

## Open questions

- Cloudflare's request-body cap for this account's plan (100 MB on Free/Pro, as far as known — verify in the dashboard) and whether MPP's PHP accepts the spliced body with a fixed `Content-Length`. Live acceptance 5 (PDF) settles both; if it fails, the owner decides the lower ceiling (spec risk 1).
- The edit page's file signal (`#preview-img` or a `/files/mission<N>/` URL) is confirmed for type 4 only; types 1 and 6 are checked in live acceptance 5–6 (spec "แนบไฟล์").
- The detail page path `GET /iframe/mission/mission<N>_dt?id=<id>` comes from `docs/mpp-api.md:55`; capture one per type (Task 2, step 6) to pin the URL markup.

## Review Focus

- Choosing a third image for a type 4 task must be refused in the browser with a message, and no request sent — test in Task 6.
- A HEIC photo whose browser `File.type` is empty must be refused (it does not match `image/*`), with a message that names the allowed kinds — test in Task 1.
- Re-saving a task whose earlier create failed (`error`, no `mppId`) must still offer files — test in Task 6.
- An edit that the Worker refuses with 409 must leave the planner edit saved and show the Thai explanation, not a raw error — test in Task 6.
- A task opened from an import (plan 4) with attachments must show the images without offering an upload — covered by the `canAddFiles` unit test in Task 1 and the e2e "has files" case in Task 6.

---

### Task 1: File rules (domain)

**Files:**
- Create: `js/domain/mpp-files.js`
- Test: `tests/unit/mpp-files.test.js`

**Interfaces:**
- Produces:
  - `MB = 1024 * 1024`
  - `missionFileRule(type: number): { field: "pic[]", kind: "pdf"|"image"|"video", accept: string, max: number, maxBytes: number }`
  - `EDIT_FILE_TYPES: Set<number>` = `{2, 3, 4, 5}`
  - `fileProblem(rule, files: Array<{ name, type, size }>): string | null` — Thai message or `null`. Messages: too many → `` `แนบได้ไม่เกิน ${rule.max} ไฟล์` ``; wrong type → `` `ไฟล์ ${name} ไม่ใช่ชนิดที่ MPP รับ (${rule.accept})` ``; too big → `` `ไฟล์ ${name} ใหญ่เกิน ${rule.maxBytes / MB}MB` ``.
  - `canAddFiles(mpp | null, type: number): boolean` — no `mppId` → `true`; with `mppId` → `attachments` empty and `EDIT_FILE_TYPES.has(type)`.
  - `attachmentsFrom(type: number, urls: string[]): Array<{ kind, name, url }>` — `name` is the URL's last path segment, decoded.
  - `matchesAccept(accept: string, mime: string): boolean` — exact match or `prefix/*`.

- [ ] **Step 1: Write the failing tests** — one per rule row (type 1/2/6 values above), `fileProblem` for each message, the empty-`type` HEIC case (`{ name: "a.heic", type: "", size: 10 }` with type 4 → wrong-type message), exactly 10 MB passes and 10 MB + 1 fails, `canAddFiles` for: no mpp, error without id, sent with id and no attachments (type 4 → true, type 1 → false, type 6 → false), sent with one attachment → false.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-files.test.js` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the module.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: add MPP attachment rules`

---

### Task 2: Attachment URLs from edit and detail pages (Worker)

**Files:**
- Modify: `cloudflare/mpp-relay/src/edit-page.js`
- Modify: `cloudflare/mpp-relay/src/mpp.js` — add `missionFiles({ type, id })` and internal `existingFiles(mission, id, cookie, editHtml)`
- Test: `tests/unit/mpp-edit-page.test.js`, `tests/unit/mpp-worker-client.test.js`

**Interfaces:**
- Produces: `parseAttachmentUrls(html: string, folder: string, baseUrl: string): string[]` — absolute URLs whose path starts with `folder` (e.g. `/files/mission4/`), from `href` and `src` attributes, deduplicated, in page order.
- Produces: `hasPreviewImage(html: string): boolean` — an element with `id="preview-img"` holding a non-empty `src`.
- Internal `existingFiles` returns the edit page's URLs; when the edit page shows neither URLs nor a preview image, it GETs `/iframe/mission/mission<N>_dt?id=<id>` and returns that page's URLs.
- Produces on the client: `missionFiles({ type, id }): Promise<string[]>` (used by plan 4's detail route).

- [ ] **Step 1: Write the failing tests**: a detail fragment with `<a href="/files/mission4/a.jpg"><img src="/files/mission4/a.jpg"></a><a href="/files/mission4/b.jpg"><img src="/files/mission4/b.jpg"></a>` → two absolute URLs; a URL under `/files/mission5/` is ignored for folder `/files/mission4/`; relative and absolute `src` both resolve against `https://mpp.example.test`; `hasPreviewImage` true/false cases; client test: edit page without files → detail page fetched (third call is `GET /iframe/mission/mission4_dt?id=…`).
- [ ] **Step 2: Run** `node --test tests/unit/mpp-edit-page.test.js tests/unit/mpp-worker-client.test.js` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: read mission attachment URLs from MPP pages`
- [ ] **Step 6 (owner, live read-only, needs go-ahead):** with `scripts/mpp-capture.mjs`, capture one detail page per type that has files (`/iframe/mission/mission<N>_dt?id=…`) and the edit page of a type 4 mission with one image; de-identify into `tests/fixtures/mpp/mission<N>-detail.html` and `mission4-edit-with-image.html`; add one fixture test per file asserting the URL count. Commit — `test: add MPP detail page fixtures`.

---

### Task 3: Streaming multipart splice (Worker)

**Files:**
- Create: `cloudflare/mpp-relay/src/multipart.js`
- Test: `tests/unit/mpp-multipart.test.js`

**Interfaces:**
- Produces:
  - `readLeadingFields(request: Request, { maxBytes = 256 * 1024 }): Promise<{ boundary: string, fields: Map<string, string>, fileNames: string[], rest: ReadableStream<Uint8Array>, restLength: number }>` — reads text parts until the first part whose `Content-Disposition` has `filename=` or the closing delimiter; `rest` starts at that part's `--boundary` line (leftover bytes first, then the unread body); `restLength = Content-Length − consumed`. `fileNames` stays empty here — callers learn file parts from the manifest. Throws `MultipartError` with `status` 411 (no `Content-Length`), 413 (leading parts over `maxBytes`), 400 (not multipart, no boundary, a value containing the boundary).
  - `spliceMultipart({ boundary, prefix: Array<[string, string]>, rest, restLength }): { body: ReadableStream<Uint8Array>, length: number, contentType: string }` — UTF-8 encodes each prefix pair as a form-data part with the same boundary, then streams `rest` unchanged.
  - `class MultipartError extends Error { status: number }`
- The MPP client wraps `body` for `fetch` through an injected `fixedLength(stream, length)`; the default uses `FixedLengthStream` when `globalThis.FixedLengthStream` exists (Workers), else returns the stream (Node tests).

- [ ] **Step 1: Write the failing tests** using real `Request` objects with `FormData` bodies (Node's undici sets the boundary and `Content-Length` only if you compute it: build the body with `new Response(form)` → `arrayBuffer()`, then `new Request(url, { method: "POST", body, headers: { "content-type": ..., "content-length": String(body.byteLength) } })`):
  - `leading text parts are read and the file part is left in rest` — form `type=4`, `entries=[…]`, `manifest=[…]`, `pic[]` = 3-byte blob; `fields.get("type") === "4"`; splicing with prefix `[["token","t"]]` and decoding with `new Response(body, { headers: { "content-type": contentType } }).formData()` gives `token`, and the `pic[]` file with its 3 bytes and filename intact; `length` equals the spliced body's real byte length.
  - `a body with no file parts splices to a valid form` — only prefix fields survive plus nothing else.
  - `a missing Content-Length is 411`, `leading parts over the limit are 413`, `a non-multipart body is 400`.
  - `the reader never pulls file bytes before rest is read` — a body whose `pic[]` part is 5 MB: after `readLeadingFields`, the source stream's pulled byte count is below 256 KiB + one chunk.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-multipart.test.js` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** with a byte-level search for `\r\n--${boundary}` over a growing `Uint8Array` buffer of at most `maxBytes`; header parsing by `TextDecoder` on header blocks only.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: stream multipart file parts through the relay`

---

### Task 4: Worker create/edit with files and the 409 rule

**Files:**
- Modify: `cloudflare/mpp-relay/src/mpp.js` — `createMission` (`:271-315`), `editMission` (plan 1)
- Modify: `cloudflare/mpp-relay/src/index.js` — `handleMission` (`:116-141`) and the plan 1 edit handler
- Test: `tests/unit/mpp-worker-client.test.js`, `tests/unit/mpp-worker-app.test.js` (convert `postRequest`, `:40-49`, to build a multipart body; every existing `/missions` test keeps its assertion)

**Interfaces:**
- Consumes: `readLeadingFields`, `spliceMultipart`, `missionFileRule`, `fileProblem`, `matchesAccept` (Task 1, imported from `../../../js/domain/mpp-files.js`), `existingFiles` (Task 2).
- Client: `createMission({ type, entries, upload = null })`, `editMission({ type, id, entries, upload = null })` where `upload = { boundary, rest, restLength } | null`. Both resolve `{ status, message?, mppId?, attachments?: string[] }`; `attachments` is filled from `existingFiles` after `success` when the mission's id is known.
- `editMission` with `upload` and existing files → throws `MppInputError("attachment_exists")` before any POST.
- Routes `POST /missions` and `POST /missions/edit`: multipart, leading parts `type`, `id` (edit only), `entries` (JSON), `manifest` (JSON array of `{ field: "pic[]", name, type, size }`, optional). Validation order: auth → multipart read → type → entries (create: schema allowlist; edit: done in the client against the page) → manifest: every `field` is the rule's `field`, `fileProblem(rule, manifest)` is `null`, `restLength ≤ sum(size) + 64 * 1024` (else 413 `upload larger than declared`); edit with a manifest for a type outside `EDIT_FILE_TYPES` → 400 `files can only be added when the mission is created for this type`. `attachment_exists` → 409 `{ error: "attachment_exists" }`.

- [ ] **Step 1: Write the failing tests**: client — create with an upload posts `token`, entries and the untouched `pic[]` part (decode the fake fetch's body with `Response.formData()`), then returns `attachments` from the detail page; edit with an upload when the edit page shows `/files/mission4/a.jpg` rejects with `attachment_exists` after exactly 2 calls; edit with an upload when there are no files posts `id`, entries and `pic[]`. App — 409 body `{ error: "attachment_exists" }`; 400 for a third image in the manifest, for `application/pdf` on type 4, for a 10 MB + 1 image; 413 when `Content-Length` exceeds the manifest bound; 400 for a type 1 edit with a manifest.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-worker-client.test.js tests/unit/mpp-worker-app.test.js` — Expected: new tests FAIL; converted old tests FAIL until the route reads multipart.
- [ ] **Step 3: Implement.** Plan 1's `request.formData()` read is replaced by `readLeadingFields`; no JSON body path remains.
- [ ] **Step 4: Run** — Expected: PASS (old and new).
- [ ] **Step 5: Commit** — `feat: accept mission files in the relay and refuse them on missions that have files`

---

### Task 5: Relay client sends files

**Files:**
- Modify: `js/domain/mpp-relay-client.js` — `sendMission` (`:56-62`), `editMission` (plan 1)
- Test: `tests/unit/mpp-relay-client.test.js` — rewrite `sendMission posts the JSON body…` (`:58`) for the multipart body

**Interfaces:**
- `sendMission({ type, entries, files = [] })`, `editMission({ type, id, entries, files = [] })` — build `FormData` in this order: `type`, `id` (edit), `entries` (JSON string), `manifest` (only when files exist: `files.map(f => ({ field: "pic[]", name: f.name, type: f.type, size: f.size }))`), then each file as `pic[]`. No `content-type` header.
- A 409 rejects with `error.status === 409` and `error.message === "attachment_exists"` (existing `parsedJson`, `:20-38`, already does this).

- [ ] **Step 1: Write the failing tests** — part order asserted with `[...form.keys()]`; manifest content; 409 propagation.
- [ ] **Step 2: Run** `node --test tests/unit/mpp-relay-client.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS. `npm run check` — green.
- [ ] **Step 5: Commit** — `feat: send mission files through the relay client`

---

### Task 6: Task modal "ไฟล์แนบ" section

**Files:**
- Modify: `index.html` — after `#task-mpp-fields` (`:109`): `<fieldset id="task-files-box"><legend>ไฟล์แนบ</legend><div id="task-attachments"></div><input type="file" id="task-files" /><p id="task-files-note" class="muted"></p></fieldset>`
- Modify: `js/app.js` — `setupMppSection` (`:1270`), type `change` handler (`:1378`), `saveTask` (`:576`), `sendTaskToMpp` (`:1305`), plan 1's `sendTaskEditToMpp`; new `renderAttachments(mpp, type)`
- Modify: `css/style.css` — `.attachments img { max-width: 8rem; border-radius: var(--radius); }` (token exists, see `css-tokens.test.js`)
- Test: `tests/e2e/mpp-files.spec.js` (create)

**Interfaces:**
- Consumes: Task 1 functions; relay methods with `files`.
- Notes (exact text):
  - files already attached: `MPP ไม่รองรับการเพิ่มหรือแทนไฟล์ของภารกิจที่มีไฟล์แล้ว`
  - type 1/6 on edit without files: `ประเภทนี้แนบไฟล์ได้ตอนสร้างภารกิจเท่านั้น`
  - 409 from the Worker: same text as "files already attached".
- The file input gets `accept` and `multiple` (`max > 1`) from `missionFileRule(type)`; it is hidden (not disabled) when `canAddFiles` is false.
- On success the task's `mpp.attachments` = `attachmentsFrom(type, answer.attachments ?? [])`.
- Images render as `<a href=url target="_blank" rel="noopener"><img src=url alt=name></a>`; PDF and video as a link with the file name.

- [ ] **Step 1: Write failing e2e tests** (stub answers include `attachments: ["https://mpp.sbpac.go.th/files/mission4/a.jpg"]`; `page.route("https://mpp.sbpac.go.th/files/**", …)` fulfils a 1×1 PNG so no request leaves the machine):
  - `a new type 4 task sends one chosen image as pic[] and shows it from MPP's URL`.
  - `a third image is refused before any request` — `setInputFiles` with three PNGs → toast `แนบได้ไม่เกิน 2 ไฟล์`; zero mission requests.
  - `a PDF is refused for type 4` and `a PDF is accepted for type 1 at create`.
  - `a bound type 4 task without files offers the input and sends the image with the edit`.
  - `a bound task with files shows them and offers no input` — `#task-files` hidden; note text as above; save sends an edit with no file parts.
  - `a bound type 1 task without files offers no input on edit` — note `ประเภทนี้แนบไฟล์ได้ตอนสร้างภารกิจเท่านั้น`.
  - `a 409 keeps the edit and explains` — edit stub `{ status: 409, body: { error: "attachment_exists" } }`.
  - `re-saving a task whose create failed still offers files`.
- [ ] **Step 2: Run** `sh scripts/test-e2e tests/e2e/mpp-files.spec.js` — Expected: FAIL.
- [ ] **Step 3: Implement.** File checks run in `saveTask` before the Firestore write, next to the missing-field check (`:615-618`), using `blockMppSave`.
- [ ] **Step 4: Run** the spec, then `npm run check` — Expected: green. Take a desktop and a mobile screenshot of the modal (gotcha 2026-11-10: e2e does not check layout).
- [ ] **Step 5: Commit** — `feat: attach files to MPP missions from the task form`

---

### Task 7: Docs and deploy

**Files:**
- Modify: `docs/mpp-api.md` — relay section: multipart body, manifest, 409, 413; README "การใช้งาน" one line on files.
- Modify: `gotchas.md` — entry: browser names file parts `pic[]`; the Worker splices, never buffers; `EDIT_FILE_TYPES` holds 2–5 until live items 5–6 pass.

- [ ] **Step 1:** Update; `npm run check` — green; commit `docs: document mission attachments`.
- [ ] **Step 2 (owner go-ahead):** `npx wrangler deploy` from `cloudflare/mpp-relay/`.

## Manual live acceptance (spec items 1–6)

From `http://localhost:4173`, owner signed in, deployed Worker. Title every record `ทดสอบไฟล์ planner — ลบได้` and delete each one in the planner right after its check (plan 1's delete).

- [ ] 1. Create a type 4 mission with 1 image → MPP detail shows it; planner shows it from MPP's URL; delete.
- [ ] 2. Create a type 4 mission without images → edit, add 1 image → MPP shows it; delete.
- [ ] 3. Type 4 mission with 1 image → edit text only, no file → MPP still shows the original image; delete.
- [ ] 4. Type 4 mission with 1 image → the planner shows no file input; call `POST /missions/edit` directly with a `pic[]` part (e.g. from the browser console with the signed-in token) → 409 `attachment_exists`, and MPP's images are unchanged; delete.
- [ ] 5. Type 1: create with a PDF (try one near 60 MB as well) → MPP shows it; edit without file → PDF stays; then on a second type 1 mission created without a PDF, try an edit that adds one. If MPP accepts it, add `1` to `EDIT_FILE_TYPES` in a follow-up commit (with its unit test); if not, leave it create-only. Delete both. Record the largest size that passed.
- [ ] 6. Type 6: same as 5 with a video; same decision for `6`.
- [ ] Journal the results; update `gotchas.md` with the edit-upload outcome for types 1 and 6 and the size that passed.
