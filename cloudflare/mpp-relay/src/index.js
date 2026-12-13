// ABOUTME: MPP relay Worker: CORS gate, Firebase token auth, and routes onto the MPP client.
// ABOUTME: Never logs tokens, credentials or request bodies; errors carry a short code and message.
import { MppInputError, createMppClient } from "./mpp.js";
import { createVerifier } from "./auth.js";
import { MPP_FIELD_SCHEMA, allowedFieldNames, isAllowedFieldName } from "../../../js/domain/mpp-form.js";

const ALLOWED_ORIGINS = new Set(["https://jeffinz.github.io", "http://localhost:4173"]);
const ALLOWED_METHODS = "GET, POST, OPTIONS";
const ALLOWED_HEADERS = "authorization, content-type";
const FORM_ROUTE = /^\/form\/([^/]+)$/;
const REFERENCE_ROUTE = /^\/reference\/([^/]+)$/;
const MAX_ID_LENGTH = 128;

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
      if (route.name === "missions") return await handleMission(request, cors);
      if (route.name === "edit") return await handleEdit(request, cors);
      if (route.name === "delete") return await handleDelete(request, cors);
      if (route.name === "form") return await handleForm(route.type, cors);
      return await handleReference(route.kind, url, cors);
    } catch (error) {
      return json({ error: "mpp request failed", message: errorMessage(error) }, 502, cors);
    }
  }

  async function handleMission(request, cors) {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "body must be JSON" }, 400, cors);
    }
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "body must be a JSON object" }, 400, cors);
    }
    if (body.type === undefined || body.type === null || body.type === "") {
      return json({ error: "type is required" }, 400, cors);
    }
    if (body.entries === undefined || body.entries === null) {
      return json({ error: "entries is required" }, 400, cors);
    }

    const type = missionType(body.type);
    if (type === null) return json({ error: `unsupported mission type ${body.type}` }, 400, cors);

    const checked = validateEntries(type, body.entries);
    if (checked.error) return json({ error: checked.error }, 400, cors);

    const result = await mpp.createMission({ type, entries: checked.entries });
    return json(result, 200, cors);
  }

  async function handleEdit(request, cors) {
    let form;
    try {
      form = await request.formData();
    } catch {
      return json({ error: "body must be multipart form data" }, 400, cors);
    }
    for (const value of form.values()) {
      if (typeof value !== "string") {
        return json({ error: "files are not accepted on this route yet" }, 400, cors);
      }
    }
    const type = missionType(form.get("type"));
    if (type === null) return json({ error: `unsupported mission type ${form.get("type")}` }, 400, cors);
    const id = form.get("id");
    const idError = missionIdError(id);
    if (idError) return json({ error: idError }, 400, cors);
    let entries;
    try {
      entries = entryPairs(JSON.parse(form.get("entries") ?? ""));
    } catch {
      entries = null;
    }
    if (!entries) return json({ error: "entries must be a JSON array of [name, value] pairs" }, 400, cors);

    try {
      return json(await mpp.editMission({ type, id, entries }), 200, cors);
    } catch (error) {
      if (error instanceof MppInputError) return json({ error: error.message }, 400, cors);
      throw error;
    }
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
