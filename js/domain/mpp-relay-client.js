// ABOUTME: Browser client for the MPP relay Worker: form options, mission create/edit/delete, reference lookups.
// ABOUTME: Token source and fetch are injected, so nothing here stores credentials or retries.
import { RELAY_URL } from "../mpp-relay-config.js";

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
      try {
        const body = await response.json();
        if (body && typeof body.error === "string" && body.error !== "") message = body.error;
      } catch {
        // A non-JSON failure body carries no relay message, so the status message stands.
      }
      const error = new Error(message);
      error.status = response.status;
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

    sendMission({ type, entries }) {
      return request("/missions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, entries }),
      });
    },

    // No content-type header: the browser writes the multipart boundary itself.
    editMission({ type, id, entries }) {
      const body = new FormData();
      body.append("type", String(type));
      body.append("id", id);
      body.append("entries", JSON.stringify(entries));
      return request("/missions/edit", { method: "POST", body });
    },

    deleteMission({ type, id }) {
      return request("/missions/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, id }),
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
