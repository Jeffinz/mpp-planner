# MPP Sync Round 2 — Plan Index

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement each plan below task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Execute the plans in the order of the table; each plan's "Interfaces" blocks name what later plans consume.

**Goal:** Make the planner the working home of MPP records: edit, delete, attach files, show MPP's own Thai option text, import by fiscal year, sync holidays and self-development two ways, and replace the destructive "จัดการข้อมูล" panel with a sync panel — all on the existing vanilla app.

**Architecture:** The static app (`index.html`, `js/app.js`, `css/style.css`) keeps its shape. Pure rules go into new modules under `js/domain/` (tested with `node --test`); `js/app.js` only wires DOM, Firestore and the relay client. The Cloudflare Worker `cloudflare/mpp-relay/` gains endpoints for edit/delete, list/detail, holidays and self-development; it keeps importing the shared schema from `js/domain/mpp-form.js`, so any schema change needs a Worker deploy. Firestore stays the planner's source of truth: every write lands in Firestore first, then goes to MPP.

**Tech Stack:** Vanilla ES modules, Firebase Auth + Firestore (SDK 10.12.0 from gstatic), Cloudflare Workers + Wrangler, Node `node --test`, Playwright 1.64 with Firebase emulators, ESLint 10.

**Spec:** `docs/superpowers/specs/2026-12-05-mpp-sync-and-redesign-design.md` (binding; React rewrite cancelled 2026-12-13). Read `gotchas.md` before every plan.

## The seven plans

| # | Plan | Spec features | Worker deploy? | Live acceptance (spec list) |
| --- | --- | --- | --- | --- |
| 1 | [`2026-12-13-01-edit-and-delete-missions.md`](2026-12-13-01-edit-and-delete-missions.md) | 1, 2 | yes (new routes) | 9 (with an edit check first) |
| 2 | [`2026-12-13-02-attachments.md`](2026-12-13-02-attachments.md) | 3 | yes (multipart, 409) | 1, 2, 3, 4, 5, 6 |
| 3 | [`2026-12-13-03-thai-option-labels.md`](2026-12-13-03-thai-option-labels.md) | 4 (+ type 1 stakeholder table) | yes (schema change) | none listed; a read-only label check only |
| 4 | [`2026-12-13-04-import-and-bangkok-time.md`](2026-12-13-04-import-and-bangkok-time.md) | 5, 9 | yes (list/detail routes) | 7, 12 |
| 5 | [`2026-12-13-05-holidays-two-way.md`](2026-12-13-05-holidays-two-way.md) | 6 | yes (holiday routes) | 8 |
| 6 | [`2026-12-13-06-self-development.md`](2026-12-13-06-self-development.md) | 8 | yes (schema + routes) | 10, 11 (gate before merge) |
| 7 | [`2026-12-13-07-sync-panel.md`](2026-12-13-07-sync-panel.md) | 7 | no | none |

Feature numbers follow the round-2 brief: 1 edit, 2 delete, 3 attachments, 4 Thai labels, 5 import, 6 holidays, 7 sync panel, 8 self-development, 9 Bangkok time. The spec's own goal list differs: its item 8 is the cancelled React rewrite, its item 9 is self-development, and the time-zone rule sits in its "เวลาและเขตเวลา" section. Live-acceptance numbers are the spec's "Live acceptance" list. The plan order is the spec's "ลำดับงาน".

## Dependency order

1 → 2 → 3 → 4 → 5 → 6 → 7, strictly.

- Plan 2 reuses plan 1's edit route and edit-page parser (`parseEditForm`) and replaces its body reader.
- Plan 3 is independent of 1–2 in code but changes `js/domain/mpp-form.js`, which plans 1, 2, 4 and 6 also touch; keep the order to avoid merge churn.
- Plan 4 needs plan 1's `parseEditForm` (import reads edit pages) and plan 2's `parseAttachmentUrls` (import reads detail pages). It adds the Bangkok-time module every later plan uses.
- Plan 5 extends plan 4's import with holidays.
- Plan 6 extends plan 4's import with self-development and reuses plans 1–2 for edit, delete and files.
- Plan 7 finishes the panel plan 4 started and removes the `mpp-data.json` read-only rows only after plans 4–6 import every section into Firestore.

## Cross-cutting rules (every task includes these)

- **Prerequisite before plan 1 starts:** the spec, `gotchas.md`, `README.md`, `docs/mpp-api.md` and the 2026-12-04 plan/spec carry uncommitted owner edits, and the spec file is untracked. A worktree made from `main` will not contain them. Ask นายท่านชาโดว์ to commit them (or say how to proceed) before creating the first worktree. Never stage, stash or overwrite those files on the owner's behalf.
- Work in a git worktree on a task branch per plan; merge via PR or explicit merge (CLAUDE.md).
- Canonical check: `npm run check` (`scripts/check`: eslint, unit, rules emulator, e2e emulator). Every task ends green on it.
- **E2E never hits real MPP.** Every e2e test installs `stubRelay` (`tests/e2e/helpers.js:137`) before the first relay call; Worker unit tests use the queued `fakeFetch` pattern of `tests/unit/mpp-worker-client.test.js:59`. MPP is a production government system.
- **Worker deploy:** after any change under `cloudflare/mpp-relay/src/` or to `js/domain/mpp-form.js` (the Worker bundles the schema, gotcha 2026-12-04), run `npx wrangler deploy` from `cloudflare/mpp-relay/` before live use — only with นายท่านชาโดว์'s explicit go-ahead. Deploy the Worker before merging the planner change that calls the new routes; additive routes are safe for the live app.
- **Firestore first, MPP second.** A relay failure never loses a task or holiday; Firestore writes preserve legacy fields through `mergeTask` (`js/domain/calendar.js:128`, gotcha 2026-11-10).
- **Time zone:** one zone, `Asia/Bangkok`, for "today", fiscal year, holiday matching and formatting, in app and Worker. Never `toISOString().slice(0, 10)` and never a local-zone `Date` to derive a task date (gotcha 2026-12-05). Business dates stay `YYYY-MM-DD` strings, times `HH:mm`.
- **File limits (planner ceiling, spec "แนบไฟล์"):** type 1 PDF, 1 file, ≤ 60 MB; types 2–5 images, 1–2 files, ≤ 10 MB each; type 6 video, 1 file, ≤ 60 MB; self-development `file_cert` PDF ≤ 60 MB and `file_pic` image ≤ 10 MB. 1 MB = 1,048,576 bytes. Checked in the browser and in the Worker.
- **Never send `pic[]` on edit when the target already has files** (gotcha 2026-12-05); the Worker answers 409 `attachment_exists` before touching MPP.
- **Thai option text comes from MPP pages only** — no hand-typed code-to-Thai maps (gotcha 2026-12-05).
- **Every MPP delete is confirmed** in `#confirm-modal` with the record's title and kind.
- `js/app.js` is ~1500 lines: new logic goes into `js/domain/` modules; app.js only wires.
- New source files open with two `ABOUTME:` lines; user text goes through `textContent` (the `el()` helper, `js/app.js:74`).
- MPP credentials never appear in browser code, Firestore, git, tests, fixtures or logs.
- Live MPP writes are manual, run by or with นายท่านชาโดว์ from `http://localhost:4173` against the deployed Worker, and every record created is deleted right after it is checked.

## Shared fixture capture

Spec "การทดสอบ" asks for Worker parser tests on real MPP HTML saved as fixtures without secrets. No such fixtures exist yet (`tests/` holds inline synthetic strings only). Plan 1 Task 1 adds `scripts/mpp-capture.mjs`, a read-only GET tool, and `tests/fixtures/mpp/`. Each later plan lists the pages it needs captured. Capture runs against live MPP, so it needs the owner's go-ahead and credentials; fixtures are trimmed and de-identified by hand (names, phone numbers, ids replaced) before commit. Until a fixture exists, tests use the synthetic structure quoted in the spec and gotchas, and the plan marks that parser as unverified.

## Open risks

1. **Uncommitted owner files** (see prerequisite) — blocks plan 1 until resolved.
2. **60 MB through the Worker** (spec risk 1): plan 2 streams file bytes with `FixedLengthStream`; Cloudflare's request-body cap and PHP's handling of the spliced body are unverified until live acceptance 5–6.
3. **Edit-page shape is unknown** in detail: how values appear (value attributes, `selected`, `checked`, textarea bodies), how a bad id answers, and the stakeholder repeater index base. Plan 1 Task 1 captures these; parsers stay marked unverified until then.
4. **MPP edit may blank fields it does not receive.** Plan 1 fills every edit-page field the planner does not send with the page's current value (Worker side) — an addition to the spec, listed in plan 1's Spec deviations.
5. **Unknown write field names** for `holiday_add` (plan 5) and the not-found signal of `mission<N>_edit`/`_del` (plan 1) — captured or confirmed live before enabling.
6. **`devslf_add` never write-tested** (spec risk 8) — plan 6 gates merge on live acceptance 10–11.
7. **Import volume** — one Worker call per record, each signing in to MPP; slow but correct (spec risk 5). Progress is shown; reruns are idempotent.

## Self-review against the spec

- Features 1–9 (brief numbering) each map to a plan (table above). The spec's React item is cancelled and has no plan.
- Spec live-acceptance items 1–12 each sit in exactly one plan: 1–6 plan 2, 7 and 12 plan 4, 8 plan 5, 9 plan 1, 10–11 plan 6.
- "ไม่อยู่ในขอบเขต" items (per-file delete/replace, holiday detail edits, background sync, offline, multi-user) appear in no task.
- Spec "การทดสอบ": unit (domain + Worker), TZ tests (plan 4), e2e with stubbed relay (all plans), rules tests (plan 4 adds a regression test; rules file unchanged).
