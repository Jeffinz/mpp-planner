// ABOUTME: MPP relay Worker: CORS gate, Firebase token auth, and routes onto the MPP client.
// ABOUTME: Never logs tokens, credentials or request bodies; errors carry a short code and message.
import { MppInputError, createMppClient } from "./mpp.js";
import { createVerifier } from "./auth.js";
import {
  MPP_FIELD_SCHEMA,
  allowedFieldNames,
  isAllowedDevelopmentField,
  isAllowedFieldName,
} from "../../../js/domain/mpp-form.js";
import {
  EDIT_FILE_TYPES,
  developmentFileRules,
  fileProblem,
  matchesAccept,
  missionFileRule,
} from "../../../js/domain/mpp-files.js";
import { MultipartError, readLeadingFields } from "./multipart.js";
import { HOLIDAY_DETAIL } from "../../../js/domain/mpp-holidays.js";

const ALLOWED_ORIGINS = new Set(["https://jeffinz.github.io", "http://localhost:4173"]);
const ALLOWED_METHODS = "GET, POST, OPTIONS";
const ALLOWED_HEADERS = "authorization, content-type";
const FORM_ROUTE = /^\/form\/([^/]+)$/;
const REFERENCE_ROUTE = /^\/reference\/([^/]+)$/;
const MAX_ID_LENGTH = 128;
const MAX_HOLIDAY_DETAIL = 200;
// The import reads at most this many list pages per type, as scripts/mpp-sync.mjs does.
const MAX_LIST_PAGE = 100;
// Room for the multipart headers and delimiters around the declared file bytes.
const UPLOAD_OVERHEAD = 64 * 1024;

function json(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...cors },
  });
}

function bearerToken(request) {
  const match = /^Bearer (.+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  return match ? match[1] : null;
}

// A malformed escape leaves the segment as sent; the MPP client then reports an unknown kind.
function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function routeOf(method, pathname) {
  if (method === "POST" && pathname === "/missions") return { name: "missions" };
  if (method === "POST" && pathname === "/missions/edit") return { name: "edit" };
  if (method === "POST" && pathname === "/missions/delete") return { name: "delete" };
  if (method === "GET" && pathname === "/missions/list") return { name: "list" };
  if (method === "GET" && pathname === "/missions/detail") return { name: "detail" };
  if (method === "POST" && pathname === "/development") return { name: "development" };
  if (method === "POST" && pathname === "/development/edit") return { name: "development-edit" };
  if (method === "POST" && pathname === "/development/delete") return { name: "development-delete" };
  if (method === "GET" && pathname === "/development/list") return { name: "development-list" };
  if (method === "GET" && pathname === "/development/form") return { name: "development-form" };
  if (method === "GET" && pathname === "/holidays") return { name: "holidays" };
  if (method === "POST" && pathname === "/holidays") return { name: "holiday-add" };
  if (method === "POST" && pathname === "/holidays/delete") return { name: "holiday-delete" };
  const form = FORM_ROUTE.exec(pathname);
  if (method === "GET" && form) return { name: "form", type: form[1] };
  const reference = REFERENCE_ROUTE.exec(pathname);
  if (method === "GET" && reference) {
    return { name: "reference", kind: decodeSegment(reference[1]) };
  }
  return null;
}

// Accepts 1..6 as a number or a numeric string; any other JSON type is a client error.
function missionType(value) {
  const type = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (!Number.isInteger(type) || !Object.hasOwn(MPP_FIELD_SCHEMA, type)) return null;
  return type;
}

// A type whose schema is still empty must fail loudly instead of submitting an MPP form blind.
function validateEntries(type, entries) {
  if (!Array.isArray(entries)) return { error: "entries must be an array of [name, value] pairs" };
  const allowed = allowedFieldNames(type);
  if (allowed.size === 0) return { error: `no fields configured for mission type ${type}` };
  const normalized = [];
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string") {
      return { error: "entries must be an array of [name, value] pairs" };
    }
    const [name, value] = entry;
    if (!isAllowedFieldName(type, name)) return { error: `field ${name} is not allowed for mission type ${type}` };
    normalized.push([name, String(value ?? "")]);
  }
  return { entries: normalized };
}

// A course's entries must all name fields of its own schema.
function validateDevelopmentEntries(entries) {
  if (!Array.isArray(entries)) return { error: "entries must be an array of [name, value] pairs" };
  const normalized = [];
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string") {
      return { error: "entries must be an array of [name, value] pairs" };
    }
    const [name, value] = entry;
    if (!isAllowedDevelopmentField(name)) return { error: `field ${name} is not allowed for a course` };
    normalized.push([name, String(value ?? "")]);
  }
  return { entries: normalized };
}

// Edit entries are checked against MPP's edit page by the MPP client; here only their shape.
function entryPairs(entries) {
  if (!Array.isArray(entries)) return null;
  const pairs = [];
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string") return null;
    pairs.push([entry[0], String(entry[1] ?? "")]);
  }
  return pairs;
}

function parsedEntries(text) {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return undefined;
  }
}

function isManifestItem(item) {
  return item !== null && typeof item === "object" && typeof item.field === "string"
    && typeof item.name === "string" && typeof item.type === "string"
    && Number.isSafeInteger(item.size) && item.size >= 0;
}

/**
 * Checks the files a request carries against MPP's rules, from the browser's manifest
 * ({field, name, type, size} per file): a streamed body cannot be measured before it is forwarded,
 * so the request's own length is held to the declared sizes instead. `rules` are the file rules
 * that apply (one per part name); `refusal` is the 400 message when files are not allowed at all.
 * Returns {upload} (null when there are no files) or {status, error}.
 */
function uploadOf(rules, read, { refusal = null } = {}) {
  const text = read.fields.get("manifest");
  const manifest = text === undefined ? [] : parsedEntries(text);
  if (!Array.isArray(manifest) || !manifest.every(isManifestItem)) {
    return { status: 400, error: "manifest must be a JSON array of {field, name, type, size}" };
  }
  if (manifest.length === 0) {
    if (read.fileField !== null) return { status: 400, error: "files must be listed in the manifest" };
    return { upload: null };
  }
  if (read.fileField === null) return { status: 400, error: "the manifest lists files the body does not carry" };
  if (refusal) return { status: 400, error: refusal };
  const fields = rules.map((rule) => rule.field);
  if (!fields.includes(read.fileField) || manifest.some((item) => !fields.includes(item.field))) {
    return { status: 400, error: `files must be sent as ${fields.join(" or ")}` };
  }
  for (const rule of rules) {
    const problem = fileProblem(rule, manifest.filter((item) => item.field === rule.field));
    if (problem) return { status: 400, error: problem };
  }
  // The first file part's own header is the only file header read before the body is forwarded.
  const first = rules.find((rule) => rule.field === read.fileField);
  if (!matchesAccept(first.accept, read.fileType)) {
    return { status: 400, error: `the first file part must be ${first.accept}` };
  }
  const declared = manifest.reduce((sum, item) => sum + item.size, 0);
  if (read.restLength > declared + UPLOAD_OVERHEAD) return { status: 413, error: "upload larger than declared" };
  const named = [...new Set(manifest.map((item) => item.field))];
  return { upload: { boundary: read.boundary, rest: read.rest, restLength: read.restLength, fields: named } };
}

// The message for files on an edit of a type whose edit upload is unproven.
function missionEditFileRefusal(type) {
  return EDIT_FILE_TYPES.has(type) ? null : "files can only be added when the mission is created for this type";
}

// A query value that is all digits in `shape` and within min..max, as a number; otherwise null.
function boundedInteger(text, min, max, shape) {
  if (typeof text !== "string" || !shape.test(text)) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

// A real calendar day in ISO form: "2026-02-30" is not one.
function isRealIsoDate(text) {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  return new Date(`${text}T00:00:00Z`).toISOString().startsWith(text);
}

// The request's JSON object, or null when the body is not one.
async function jsonBody(request) {
  try {
    const body = await request.json();
    return body !== null && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

function missionIdError(id) {
  if (typeof id !== "string" || id === "") return "id is required";
  if (id.length > MAX_ID_LENGTH) return "id is too long";
  return null;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : "unknown error";
}

/**
 * Builds the Worker request handler.
 * Token verification runs before body parsing and before any MPP call.
 */
export function createApp({ verifyToken, mpp }) {
  async function handle(request) {
    const origin = request.headers.get("origin");
    const allowedOrigin = origin && ALLOWED_ORIGINS.has(origin) ? origin : null;
    const cors = allowedOrigin
      ? { "access-control-allow-origin": allowedOrigin, vary: "Origin" }
      : {};

    if (origin && !allowedOrigin) return json({ error: "origin not allowed" }, 403, {});

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          "access-control-allow-methods": ALLOWED_METHODS,
          "access-control-allow-headers": ALLOWED_HEADERS,
          "access-control-max-age": "86400",
        },
      });
    }

    const url = new URL(request.url);
    const route = routeOf(request.method, url.pathname);
    if (!route) return json({ error: "not found" }, 404, cors);

    const token = bearerToken(request);
    if (!token) return json({ error: "missing bearer token" }, 401, cors);
    if (!(await verifyToken(token))) return json({ error: "invalid token" }, 401, cors);

    try {
      if (route.name === "missions" || route.name === "edit") {
        const read = await readLeadingFields(request);
        return route.name === "missions" ? await handleMission(read, cors) : await handleEdit(read, cors);
      }
      if (route.name === "development" || route.name === "development-edit") {
        const read = await readLeadingFields(request);
        return route.name === "development"
          ? await handleDevelopment(read, cors)
          : await handleDevelopmentEdit(read, cors);
      }
      if (route.name === "development-delete") return await handleDevelopmentDelete(request, cors);
      if (route.name === "development-list") return await handleDevelopmentList(url, cors);
      if (route.name === "development-form") return await handleDevelopmentForm(url, cors);
      if (route.name === "delete") return await handleDelete(request, cors);
      if (route.name === "list") return await handleList(url, cors);
      if (route.name === "detail") return await handleDetail(url, cors);
      if (route.name === "holidays") return await handleHolidays(url, cors);
      if (route.name === "holiday-add") return await handleHolidayAdd(request, cors);
      if (route.name === "holiday-delete") return await handleHolidayDelete(request, cors);
      if (route.name === "form") return await handleForm(route.type, cors);
      return await handleReference(route.kind, url, cors);
    } catch (error) {
      // A body the relay cannot read or re-encode (including a field value that holds the
      // boundary, found while splicing) is the caller's error, raised before MPP gets a post.
      if (error instanceof MultipartError) return json({ error: error.message }, error.status, cors);
      return json({ error: "mpp request failed", message: errorMessage(error) }, 502, cors);
    }
  }

  // The body is multipart: leading text parts type, entries (JSON) and manifest, then pic[] files.
  async function handleMission(read, cors) {
    const fields = read.fields;
    if (!fields.get("type")) return json({ error: "type is required" }, 400, cors);
    if (!fields.has("entries")) return json({ error: "entries is required" }, 400, cors);

    const type = missionType(fields.get("type"));
    if (type === null) return json({ error: `unsupported mission type ${fields.get("type")}` }, 400, cors);

    const entries = parsedEntries(fields.get("entries"));
    if (entries === undefined) return json({ error: "entries must be a JSON array of [name, value] pairs" }, 400, cors);
    const checked = validateEntries(type, entries);
    if (checked.error) return json({ error: checked.error }, 400, cors);

    const files = uploadOf([missionFileRule(type)], read);
    if (files.error) return json({ error: files.error }, files.status, cors);

    const result = await mpp.createMission({ type, entries: checked.entries, upload: files.upload });
    return json(result, 200, cors);
  }

  // Same body as a create plus a leading id part. Entries are checked against MPP's edit page by
  // the MPP client; files only for types whose edit upload is proven (EDIT_FILE_TYPES).
  async function handleEdit(read, cors) {
    const fields = read.fields;
    const type = missionType(fields.get("type"));
    if (type === null) return json({ error: `unsupported mission type ${fields.get("type")}` }, 400, cors);
    const id = fields.get("id");
    const idError = missionIdError(id);
    if (idError) return json({ error: idError }, 400, cors);
    const entries = entryPairs(parsedEntries(fields.get("entries")));
    if (!entries) return json({ error: "entries must be a JSON array of [name, value] pairs" }, 400, cors);

    const files = uploadOf([missionFileRule(type)], read, { refusal: missionEditFileRefusal(type) });
    if (files.error) return json({ error: files.error }, files.status, cors);

    try {
      return json(await mpp.editMission({ type, id, entries, upload: files.upload }), 200, cors);
    } catch (error) {
      return editFailure(error, cors);
    }
  }

  // A refused edit is the caller's error. MPP's file URLs on a 409 let the planner show the files
  // and stop offering an upload.
  function editFailure(error, cors) {
    if (error instanceof MppInputError && error.code === "attachment_exists") {
      return json({ error: "attachment_exists", attachments: error.attachments ?? [] }, 409, cors);
    }
    if (error instanceof MppInputError) return json({ error: error.message }, 400, cors);
    throw error;
  }

  // The body is multipart: leading text parts entries (JSON) and manifest, then file_cert and
  // file_pic files, under MPP's own part names.
  async function handleDevelopment(read, cors) {
    if (!read.fields.has("entries")) return json({ error: "entries is required" }, 400, cors);
    const entries = parsedEntries(read.fields.get("entries"));
    if (entries === undefined) return json({ error: "entries must be a JSON array of [name, value] pairs" }, 400, cors);
    const checked = validateDevelopmentEntries(entries);
    if (checked.error) return json({ error: checked.error }, 400, cors);
    const files = uploadOf(developmentFileRules(), read);
    if (files.error) return json({ error: files.error }, files.status, cors);
    return json(await mpp.createDevelopment({ entries: checked.entries, upload: files.upload }), 200, cors);
  }

  async function handleDevelopmentEdit(read, cors) {
    const id = read.fields.get("id");
    const idError = missionIdError(id);
    if (idError) return json({ error: idError }, 400, cors);
    const entries = entryPairs(parsedEntries(read.fields.get("entries")));
    if (!entries) return json({ error: "entries must be a JSON array of [name, value] pairs" }, 400, cors);
    const files = uploadOf(developmentFileRules(), read);
    if (files.error) return json({ error: files.error }, files.status, cors);
    try {
      return json(await mpp.editDevelopment({ id, entries, upload: files.upload }), 200, cors);
    } catch (error) {
      return editFailure(error, cors);
    }
  }

  async function handleDevelopmentDelete(request, cors) {
    const body = await jsonBody(request);
    if (body === null) return json({ error: "body must be JSON" }, 400, cors);
    const idError = missionIdError(body.id);
    if (idError) return json({ error: idError }, 400, cors);
    return json(await mpp.deleteDevelopment({ id: body.id }), 200, cors);
  }

  // As handleList: `yr` is MPP's yr_bg, a CE year.
  async function handleDevelopmentList(url, cors) {
    const params = url.searchParams;
    const yr = boundedInteger(params.get("yr"), 2000, 2100, /^\d{4}$/);
    if (yr === null) return json({ error: "yr must be a CE year from 2000 to 2100" }, 400, cors);
    const page = boundedInteger(params.get("page"), 1, MAX_LIST_PAGE, /^\d{1,3}$/);
    if (page === null) return json({ error: `page must be 1 to ${MAX_LIST_PAGE}` }, 400, cors);
    return json(await mpp.listDevelopment({ yr, page }), 200, cors);
  }

  // Without an id, the add form's options; with one, the saved course's values and files.
  async function handleDevelopmentForm(url, cors) {
    const id = url.searchParams.get("id");
    if (id !== null) {
      const idError = missionIdError(id);
      if (idError) return json({ error: idError }, 400, cors);
    }
    const result = await mpp.developmentForm({ id });
    if (result.status === "not_found") return json({ error: "not_found" }, 404, cors);
    return json(result, 200, cors);
  }

  async function handleDelete(request, cors) {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "body must be JSON" }, 400, cors);
    }
    const type = missionType(body?.type);
    if (type === null) return json({ error: `unsupported mission type ${body?.type}` }, 400, cors);
    const idError = missionIdError(body.id);
    if (idError) return json({ error: idError }, 400, cors);
    return json(await mpp.deleteMission({ type, id: body.id }), 200, cors);
  }

  // `yr` is MPP's yr_bg, a CE year; a BE year would read 0 rows (gotcha 2026-12-03), so it is refused.
  async function handleList(url, cors) {
    const params = url.searchParams;
    const type = missionType(params.get("type"));
    if (type === null) return json({ error: `unsupported mission type ${params.get("type")}` }, 400, cors);
    const yr = boundedInteger(params.get("yr"), 2000, 2100, /^\d{4}$/);
    if (yr === null) return json({ error: "yr must be a CE year from 2000 to 2100" }, 400, cors);
    const page = boundedInteger(params.get("page"), 1, MAX_LIST_PAGE, /^\d{1,3}$/);
    if (page === null) return json({ error: `page must be 1 to ${MAX_LIST_PAGE}` }, 400, cors);
    return json(await mpp.listMissions({ type, yr, page }), 200, cors);
  }

  async function handleDetail(url, cors) {
    const params = url.searchParams;
    const type = missionType(params.get("type"));
    if (type === null) return json({ error: `unsupported mission type ${params.get("type")}` }, 400, cors);
    const id = params.get("id");
    const idError = missionIdError(id);
    if (idError) return json({ error: idError }, 400, cors);
    const result = await mpp.missionDetail({ type, id });
    if (result.status === "not_found") return json({ error: "not_found" }, 404, cors);
    return json(result, 200, cors);
  }

  async function handleHolidays(url, cors) {
    const yr = url.searchParams.get("yr");
    if (boundedInteger(yr, 2000, 2100, /^\d{4}$/) === null) {
      return json({ error: "yr must be a CE year from 2000 to 2100" }, 400, cors);
    }
    return json({ rows: await mpp.listHolidays({ yr }) }, 200, cors);
  }

  async function handleHolidayAdd(request, cors) {
    const body = await jsonBody(request);
    if (body === null) return json({ error: "body must be JSON" }, 400, cors);
    // MPP's page sends a Buddhist-era date; the relay takes ISO and writes it for MPP itself.
    if (!isRealIsoDate(body.date)) return json({ error: "date must be a real YYYY-MM-DD date" }, 400, cors);
    const detail = body.detail ?? HOLIDAY_DETAIL;
    if (typeof detail !== "string" || detail === "" || detail.length > MAX_HOLIDAY_DETAIL) {
      return json({ error: `detail must be 1 to ${MAX_HOLIDAY_DETAIL} characters` }, 400, cors);
    }
    return json(await mpp.addHoliday({ date: body.date, detail }), 200, cors);
  }

  async function handleHolidayDelete(request, cors) {
    const body = await jsonBody(request);
    if (body === null) return json({ error: "body must be JSON" }, 400, cors);
    const idError = missionIdError(body.id);
    if (idError) return json({ error: idError }, 400, cors);
    return json(await mpp.deleteHoliday({ id: body.id }), 200, cors);
  }

  async function handleForm(typeValue, cors) {
    const type = missionType(typeValue);
    if (type === null) {
      return json({ error: `unsupported mission type ${typeValue}` }, 400, cors);
    }
    return json(await mpp.formOptions(type), 200, cors);
  }

  async function handleReference(kind, url, cors) {
    // mpp.reference owns the kind list; its unknown-kind error is a caller mistake, not an outage.
    try {
      return json(await mpp.reference(kind, Object.fromEntries(url.searchParams)), 200, cors);
    } catch (error) {
      if (/unknown kind/i.test(errorMessage(error))) {
        return json({ error: `unknown reference kind ${kind}` }, 400, cors);
      }
      throw error;
    }
  }

  return handle;
}

export default {
  async fetch(request, env) {
    const app = createApp({
      verifyToken: createVerifier({
        projectId: env.PROJECT_ID,
        allowedUid: env.ALLOWED_UID,
      }),
      mpp: createMppClient({
        baseUrl: env.MPP_BASE_URL,
        user: env.MPP_USER,
        pass: env.MPP_PASS,
      }),
    });
    return app(request);
  },
};
