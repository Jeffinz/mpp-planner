// ABOUTME: MPP server-side client for the relay Worker: login, add-form token, mission post and lookup.
// ABOUTME: Credentials arrive as constructor arguments and never appear in thrown messages or output.
import { decodeEntities, parseMissionRows } from "../../../scripts/lib/mpp-parse.mjs";

const LOGIN_PATH = "/api/login/check_login";
const MISSION_TYPES = [1, 2, 3, 4, 5, 6];
const REFERENCE_PATHS = {
  district: "get_district",
  tambon: "get_tambon",
  moo: "get_moo",
  orgs: "get_org_list",
};
const TITLE_FIELDS = ["topic", "prjct_name", "act_name"];
// MPP's own answers to an add post. Anything else (or an unreadable body) is ambiguous:
// the mission may exist, so the caller must check MPP before sending again.
const ADD_STATUSES = new Set(["success", "time_out", "dup_snd", "duplc"]);

const ATTRIBUTE_RE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const INPUT_RE = /<input\b([^>]*)>/gi;
const SELECT_RE = /<select\b([^>]*)>([\s\S]*?)<\/select>/gi;
const OPTION_RE = /<option\b([^>]*)>([\s\S]*?)(?=<option\b|<\/select\b|$)/gi;
const LABEL_RE = /<label\b([^>]*)>([\s\S]*?)<\/label>/gi;

function attributes(source) {
  const attrs = {};
  for (const match of source.matchAll(ATTRIBUTE_RE)) {
    const name = match[1].toLowerCase();
    if (Object.hasOwn(attrs, name)) continue;
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

function textOf(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function labelsIn(html) {
  const labels = [];
  for (const match of html.matchAll(LABEL_RE)) {
    labels.push({
      forId: attributes(match[1]).for ?? "",
      text: textOf(match[2]),
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return labels;
}

function selectControls(html) {
  const controls = [];
  for (const match of html.matchAll(SELECT_RE)) {
    const name = attributes(match[1]).name;
    if (!name) continue;
    const options = [];
    for (const option of match[2].matchAll(OPTION_RE)) {
      const label = textOf(option[2]);
      const value = attributes(option[1]).value;
      options.push({ value: value ?? label, label });
    }
    controls.push({ index: match.index, name, options });
  }
  return controls;
}

function inputControls(html, labels) {
  const controls = [];
  for (const match of html.matchAll(INPUT_RE)) {
    const attrs = attributes(match[1]);
    const type = (attrs.type ?? "").toLowerCase();
    if (type !== "checkbox" && type !== "radio") continue;
    if (!attrs.name) continue;
    const value = attrs.value ?? "on";
    const at = match.index;
    const wrapping = labels.find(
      (label) => !label.forId && label.start <= at && at < label.end && label.text
    );
    const byFor = attrs.id ? labels.find((label) => label.forId === attrs.id) : undefined;
    const label =
      (wrapping && wrapping.text) ||
      (byFor && byFor.text) ||
      attrs["data-label"] ||
      attrs.title ||
      value;
    controls.push({ index: at, name: attrs.name, value, label });
  }
  return controls;
}

/** Returns the hidden token from an MPP add page, or null when the page has none. */
export function parseHiddenToken(html) {
  for (const match of String(html ?? "").matchAll(INPUT_RE)) {
    const attrs = attributes(match[1]);
    if (attrs.name === "token" && attrs.value) return attrs.value;
  }
  return null;
}

/**
 * Groups select options and checkbox/radio values by field name.
 * Each group keeps document order and decodes HTML entities in values and labels.
 */
export function parseFormOptions(html) {
  const source = String(html ?? "");
  const labels = labelsIn(source);
  const controls = [...selectControls(source), ...inputControls(source, labels)];
  controls.sort((left, right) => left.index - right.index);

  const fields = {};
  for (const control of controls) {
    if (!Object.hasOwn(fields, control.name)) fields[control.name] = [];
    if (control.options) fields[control.name].push(...control.options);
    else fields[control.name].push({ value: control.value, label: control.label });
  }
  return { fields };
}

function missionType(type) {
  const value = Number(type);
  if (!Number.isInteger(value) || !MISSION_TYPES.includes(value)) {
    throw new Error(`MPP mission type ${type} is not supported`);
  }
  return value;
}

function hasPasswordInput(html) {
  for (const match of String(html ?? "").matchAll(INPUT_RE)) {
    if ((attributes(match[1]).type ?? "").toLowerCase() === "password") return true;
  }
  return false;
}

function sessionCookie(response) {
  const headers = response.headers;
  const cookies =
    typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  const separate = cookies.length > 0 ? cookies : [headers.get("set-cookie") ?? ""];
  return separate
    .map((cookie) => cookie.split(";")[0].trim())
    .filter((pair) => pair.includes("="))
    .join("; ");
}

function entryMap(entries) {
  const map = new Map();
  for (const [name, value] of entries) {
    if (!map.has(name)) map.set(name, String(value ?? ""));
  }
  return map;
}

function dateCandidates(dateWork) {
  const candidates = [dateWork];
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dateWork);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateWork);
  if (dmy) {
    const year = Number(dmy[3]);
    candidates.push(`${dmy[1]}/${dmy[2]}/${year > 2400 ? year - 543 : year + 543}`);
  } else if (iso) {
    candidates.push(`${iso[3]}/${iso[2]}/${Number(iso[1]) + 543}`);
  }
  return [...new Set(candidates)];
}

/**
 * Creates a client bound to one MPP account.
 * Each public call signs in once; a failed sign-in throws before any other work.
 */
export function createMppClient({ baseUrl, user, pass, fetchImpl = fetch }) {
  const root = String(baseUrl ?? "").replace(/\/+$/, "");

  async function request(stage, path, init) {
    let response;
    try {
      response = await fetchImpl(`${root}${path}`, init);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "network error";
      throw new Error(`MPP ${stage} failed: ${detail}`, { cause: error });
    }
    if (!response.ok) throw new Error(`MPP ${stage} failed: HTTP ${response.status}`);
    return response;
  }

  async function signIn() {
    const response = await request("login", LOGIN_PATH, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-requested-with": "XMLHttpRequest",
      },
      body: new URLSearchParams({
        user: String(user ?? "").toLowerCase(),
        pass: String(pass ?? ""),
      }),
    });
    const text = await response.text();
    if (hasPasswordInput(text)) {
      throw new Error("MPP login failed: MPP returned its login page");
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("MPP login failed: response was not JSON");
    }
    if (payload.status !== "success") {
      throw new Error(`MPP login failed: ${payload.status ?? "unknown status"}`);
    }
    const cookie = sessionCookie(response);
    if (!cookie) throw new Error("MPP login failed: no session cookie");
    return cookie;
  }

  async function fetchAddPage(mission, cookie) {
    const response = await request("add form", `/mission/mission${mission}_add`, {
      method: "GET",
      headers: { cookie, "x-requested-with": "XMLHttpRequest" },
    });
    const html = await response.text();
    if (hasPasswordInput(html)) {
      throw new Error("MPP add form failed: MPP returned its login page");
    }
    return html;
  }

  // The id is only for display; every failure here leaves mppId undefined.
  async function lookupId(mission, cookie, entries) {
    const dateWork = entries.get("date_work");
    const title = TITLE_FIELDS.map((field) => entries.get(field)).find(Boolean);
    if (!dateWork || !title) return undefined;
    const wanted = title.trim();

    for (const date of dateCandidates(dateWork)) {
      let html;
      try {
        const response = await request("list lookup", `/api/mission/mission${mission}_list`, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            cookie,
            "x-requested-with": "XMLHttpRequest",
          },
          body: new URLSearchParams({
            yr_bg: entries.get("yr_bg") ?? "",
            topic: title,
            province_id: entries.get("province_id") ?? "",
            district_id: entries.get("district_id") ?? "",
            tambon_id: entries.get("tambon_id") ?? "",
            date_b: date,
            date_e: date,
            page: "1",
          }),
        });
        html = await response.text();
      } catch {
        return undefined;
      }
      const row = parseMissionRows(html).find((candidate) => candidate.topic.trim() === wanted);
      if (row && row.id) return row.id;
    }
    return undefined;
  }

  async function formOptions(type) {
    const mission = missionType(type);
    const cookie = await signIn();
    return parseFormOptions(await fetchAddPage(mission, cookie));
  }

  async function createMission({ type, entries = [] }) {
    const mission = missionType(type);
    const cookie = await signIn();
    const token = parseHiddenToken(await fetchAddPage(mission, cookie));
    if (!token) throw new Error("MPP add form failed: no token on the page");

    const form = new FormData();
    form.append("token", token);
    for (const [name, value] of entries) form.append(name, String(value ?? ""));

    const response = await request("add post", `/api/mission/mission${mission}_add`, {
      method: "POST",
      headers: { cookie, "x-requested-with": "XMLHttpRequest" },
      body: form,
    });
    const text = await response.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return {
        status: "needs_check",
        message: "MPP add post returned a non-JSON response; the result is unconfirmed",
      };
    }

    const status = typeof payload?.status === "string" ? payload.status : null;
    if (!ADD_STATUSES.has(status)) {
      return {
        status: "needs_check",
        message: `MPP add post returned ${status ?? "no status"}; the result is unconfirmed`,
      };
    }
    const result = { status };
    if (typeof payload?.message === "string" && payload.message) result.message = payload.message;
    if (status !== "success") return result;

    try {
      const mppId = await lookupId(mission, cookie, entryMap(entries));
      if (mppId) result.mppId = mppId;
    } catch {
      // Lookup is best-effort; the mission itself was already created.
    }
    return result;
  }

  async function reference(kind, params = {}) {
    if (!Object.hasOwn(REFERENCE_PATHS, kind)) {
      throw new Error(`MPP reference: unknown kind ${kind}`);
    }
    const cookie = await signIn();
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) body.append(key, String(value ?? ""));

    const response = await request(`reference ${kind}`, `/api/api_core/${REFERENCE_PATHS[kind]}`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie,
        "x-requested-with": "XMLHttpRequest",
      },
      body,
    });
    const text = await response.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(`MPP reference ${kind} failed: response was not JSON`);
    }
    return Array.isArray(payload) ? payload : [];
  }

  return { formOptions, createMission, reference };
}
