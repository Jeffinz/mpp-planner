// ABOUTME: Browser client for the MPP relay Worker: form options, mission and course create/edit/delete/list/detail, holidays, reference lookups.
// ABOUTME: Token source and fetch are injected, so nothing here stores credentials or retries.
import { RELAY_URL } from "../mpp-relay-config.js";

// The relay's mission body: leading text parts, then each file as pic[], the name MPP's own form
// posts. The manifest lets the Worker check the files without reading them. No content-type header
// is set: the browser writes the multipart boundary itself.
function missionBody({ type, id, entries, files }) {
  const body = new FormData();
  body.append("type", String(type));
  if (id !== undefined) body.append("id", id);
  body.append("entries", JSON.stringify(entries));
  if (files.length > 0) {
    const manifest = files.map((file) => ({ field: "pic[]", name: file.name, type: file.type, size: file.size }));
    body.append("manifest", JSON.stringify(manifest));
    for (const file of files) body.append("pic[]", file);
  }
  return body;
}

// The relay's course body: leading text parts, then each file under MPP's own part name
// (file_cert, file_pic). `files` items are { field, file }.
function developmentBody({ id, entries, files }) {
  const body = new FormData();
  if (id !== undefined) body.append("id", id);
  body.append("entries", JSON.stringify(entries));
  if (files.length > 0) {
    const manifest = files.map(({ field, file }) => ({ field, name: file.name, type: file.type, size: file.size }));
    body.append("manifest", JSON.stringify(manifest));
    for (const { field, file } of files) body.append(field, file);
  }
  return body;
}

// getIdToken may return a token string or a wrapper object; either way the request needs a string.
function tokenOf(issued) {
  if (issued !== null && typeof issued === "object" && "token" in issued) return issued.token;
  return issued;
}

/**
 * Builds a relay client bound to one relay origin and one token source.
 * createRelayClient({baseUrl, getIdToken, fetchImpl})
 */
export function createRelayClient({
  baseUrl = RELAY_URL,
  getIdToken,
  fetchImpl = globalThis.fetch,
} = {}) {
  async function parsedJson(response) {
    if (!response.ok) {
      let message = `relay request failed with status ${response.status}`;
      let attachments;
      try {
        const body = await response.json();
        if (body && typeof body.error === "string" && body.error !== "") message = body.error;
        // A 409 attachment_exists lists the files MPP already holds for the mission.
        if (Array.isArray(body?.attachments)) attachments = body.attachments;
      } catch {
        // A non-JSON failure body carries no relay message, so the status message stands.
      }
      const error = new Error(message);
      error.status = response.status;
      if (attachments) error.attachments = attachments;
      throw error;
    }
    try {
      return await response.json();
    } catch {
      throw new Error("relay returned invalid JSON");
    }
  }

  // The token is read per request, right before sending, so an expired token gets refreshed.
  async function request(path, init = {}) {
    const token = tokenOf(await getIdToken());
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: "GET",
      ...init,
      headers: { authorization: `Bearer ${token}`, ...init.headers },
    });
    return parsedJson(response);
  }

  return {
    formOptions(type) {
      return request(`/form/${type}`);
    },

    sendMission({ type, entries, files = [] }) {
      return request("/missions", { method: "POST", body: missionBody({ type, entries, files }) });
    },

    editMission({ type, id, entries, files = [] }) {
      return request("/missions/edit", { method: "POST", body: missionBody({ type, id, entries, files }) });
    },

    deleteMission({ type, id }) {
      return request("/missions/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, id }),
      });
    },

    // `yr` is MPP's yr_bg, a CE year.
    listMissions({ type, yr, page }) {
      const query = new URLSearchParams({ type: String(type), yr: String(yr), page: String(page) });
      return request(`/missions/list?${query}`);
    },

    // A mission MPP no longer holds answers {status: "not_found"}; any other failure throws.
    async missionDetail({ type, id }) {
      const query = new URLSearchParams({ type: String(type), id });
      try {
        return await request(`/missions/detail?${query}`);
      } catch (error) {
        if (error.status === 404 && error.message === "not_found") return { status: "not_found" };
        throw error;
      }
    },

    sendDevelopment({ entries, files = [] }) {
      return request("/development", { method: "POST", body: developmentBody({ entries, files }) });
    },

    editDevelopment({ id, entries, files = [] }) {
      return request("/development/edit", { method: "POST", body: developmentBody({ id, entries, files }) });
    },

    deleteDevelopment({ id }) {
      return request("/development/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
    },

    // `yr` is MPP's yr_bg, a CE year.
    listDevelopment({ yr, page }) {
      return request(`/development/list?${new URLSearchParams({ yr: String(yr), page: String(page) })}`);
    },

    // No id reads the add form's options; an id reads the saved course. A course MPP no longer
    // holds answers {status: "not_found"}.
    async developmentForm({ id } = {}) {
      const query = id === undefined ? "" : `?${new URLSearchParams({ id })}`;
      try {
        return await request(`/development/form${query}`);
      } catch (error) {
        if (error.status === 404 && error.message === "not_found") return { status: "not_found" };
        throw error;
      }
    },

    // `yr` is the CE year; the answer is {rows: [{id, holidayDate, detail}]}.
    listHolidays({ yr }) {
      return request(`/holidays?${new URLSearchParams({ yr: String(yr) })}`);
    },

    // `date` is ISO; the answer is {status: "success", id} or {status: "needs_check", message}.
    addHoliday({ date, detail }) {
      return request("/holidays", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ date, detail }),
      });
    },

    deleteHoliday({ id }) {
      return request("/holidays/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
    },

    reference(kind, params = {}) {
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(params)) {
        if (value === null || value === undefined) continue;
        query.set(name, value);
      }
      const search = query.toString();
      return request(`/reference/${encodeURIComponent(kind)}${search ? `?${search}` : ""}`);
    },
  };
}
