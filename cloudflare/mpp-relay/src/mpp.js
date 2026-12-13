// ABOUTME: MPP server-side client for the relay Worker: login, add-form token, mission post and lookup.
// ABOUTME: Credentials arrive as constructor arguments and never appear in thrown messages or output.
import { parseDevelopmentRows, parseHolidayRows, parseMissionRows, parseRowCount } from "../../../scripts/lib/mpp-parse.mjs";
import { INPUT_RE, attributes, parseAttachmentUrls, parseEditForm, textOf } from "./edit-page.js";
import {
  DEVELOPMENT_FIELD_SCHEMA,
  allowedFieldNames,
  formatMppDate,
  isAllowedFieldName,
  titleField,
} from "../../../js/domain/mpp-form.js";
import { listedCourseDate } from "../../../js/domain/development.js";
import { developmentAttachmentsFrom, developmentFileRules } from "../../../js/domain/mpp-files.js";
import { isStakeholderName } from "../../../js/domain/stakeholders.js";
import { fixedLengthBody, spliceMultipart } from "./multipart.js";
import { findHolidayId, holidayListYear } from "../../../js/domain/mpp-holidays.js";

const LOGIN_PATH = "/api/login/check_login";
const MISSION_TYPES = [1, 2, 3, 4, 5, 6];
const REFERENCE_PATHS = {
  district: "get_district",
  tambon: "get_tambon",
  moo: "get_moo",
  orgs: "get_org_list",
  psn: "get_type_psn",
};
// MPP's own JS (js_script/mission/mission1_add.js, loadPsn) appends this option to every
// person list, so no MPP page carries its text. Copied verbatim from that script.
const OTHER_PERSON_OPTION = { group_psn_lst_id: "OTHR", group_psn_lst_name: "อื่น ๆ (ระบุ)" };
const TITLE_FIELDS = ["topic", "prjct_name", "act_name"];
// A course's files sit in /files/devslf_pic/ (seen) and a certificate folder not yet seen, so
// every folder that starts like this counts.
const DEVELOPMENT_FILE_FOLDER = "/files/devslf_";
const DEVELOPMENT_FIELD_NAMES = new Set(DEVELOPMENT_FIELD_SCHEMA.map((field) => field.name));
// Any cell of the edit page's stakeholder table, columns the planner lacks included.
const PAGE_TABLE_CELL_RE = /^stkhldr\[\d+\]\[/;
// MPP's own answers to an add, edit or delete post. Anything else (or an unreadable body) is
// ambiguous: the mission may exist, so the caller must check MPP before sending again.
const MPP_STATUSES = new Set(["success", "time_out", "dup_snd", "duplc"]);
// MPP's edit page for an id it does not have shows this notice and no form.
const NOT_FOUND_NOTICE = "ไม่พบข้อมูลที่ต้องการดำเนินการ";
// As the mission lists: MPP lists 20 rows a page, so 100 pages hold any real year of holidays.
const MAX_HOLIDAY_PAGES = 100;
// An empty mission list has no "จำนวน N รายการ" label, only this row under the table head.
const EMPTY_LIST_NOTICE = "ไม่พบข้อมูล";

/** A caller's request MPP must never receive; `code` says why, `field` names the culprit. */
export class MppInputError extends Error {
  constructor(code, message, { field, attachments } = {}) {
    super(message);
    this.name = "MppInputError";
    this.code = code;
    if (field !== undefined) this.field = field;
    if (attachments !== undefined) this.attachments = attachments;
  }
}

const SELECT_RE = /<select\b([^>]*)>([\s\S]*?)<\/select>/gi;
const OPTION_RE = /<option\b([^>]*)>([\s\S]*?)(?=<option\b|<\/select\b|$)/gi;
const LABEL_RE = /<label\b([^>]*)>([\s\S]*?)<\/label>/gi;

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

// MPP writes a radio's or checkbox's Thai text in the <div> after its <label>, not inside it:
// <label><input .../><span></span></label></div><div><div>TEXT</div>. The search stops at the
// next <input>, so an option with no text of its own never borrows its neighbour's.
const ADJACENT_TEXT_RE =
  /^(?:\s|<span\b[^>]*>\s*<\/span>)*<\/label>\s*<\/div>\s*<div\b[^>]*>\s*<div\b[^>]*>([\s\S]*?)<\/div>/i;
const ADJACENT_TEXT_REACH = 800;

/** Returns the text MPP shows beside the input that ends at `inputEnd`, or "" when there is none. */
export function adjacentOptionText(html, inputEnd) {
  const reach = html.slice(inputEnd, inputEnd + ADJACENT_TEXT_REACH);
  const nextInput = reach.search(/<input\b/i);
  const window = nextInput < 0 ? reach : reach.slice(0, nextInput);
  const match = ADJACENT_TEXT_RE.exec(window);
  return match ? textOf(match[1]) : "";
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
      adjacentOptionText(html, at + match[0].length) ||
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

/**
 * Reads MPP's JSON answer to a post: one of MPP's own statuses, with its message when it has one.
 * Any other status or an unreadable body is needs_check, because MPP may have acted anyway.
 */
function readMppStatus(text, stage) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return {
      status: "needs_check",
      message: `MPP ${stage} returned a non-JSON response; the result is unconfirmed`,
    };
  }
  const status = typeof payload?.status === "string" ? payload.status : null;
  if (!MPP_STATUSES.has(status)) {
    return {
      status: "needs_check",
      message: `MPP ${stage} returned ${status ?? "no status"}; the result is unconfirmed`,
    };
  }
  const result = { status };
  if (typeof payload?.message === "string" && payload.message) result.message = payload.message;
  return result;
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
export function createMppClient({ baseUrl, user, pass, fetchImpl = fetch, fixedLength = fixedLengthBody }) {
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

  // A post body holding `pairs`. With an upload, the planner's file parts follow the pairs byte
  // for byte, streamed and never buffered; without one, a plain FormData is posted.
  function formBody(pairs, upload) {
    if (!upload) {
      const form = new FormData();
      for (const [name, value] of pairs) form.append(name, String(value ?? ""));
      return { body: form, headers: {} };
    }
    const spliced = spliceMultipart({ ...upload, prefix: pairs });
    return { body: fixedLength(spliced.body, spliced.length), headers: { "content-type": spliced.contentType } };
  }

  // The files MPP shows for a mission after a write. Best-effort: the write already succeeded,
  // so a failed read leaves the answer without attachments instead of failing it.
  async function filesAfterWrite(mission, id, cookie) {
    try {
      const page = await fetchEditPage(mission, id, cookie);
      return page ? await existingFiles(mission, id, cookie, page.html) : undefined;
    } catch {
      return undefined;
    }
  }

  async function formOptions(type) {
    const mission = missionType(type);
    const cookie = await signIn();
    return parseFormOptions(await fetchAddPage(mission, cookie));
  }

  async function createMission({ type, entries = [], upload = null }) {
    const mission = missionType(type);
    const cookie = await signIn();
    const token = parseHiddenToken(await fetchAddPage(mission, cookie));
    if (!token) throw new Error("MPP add form failed: no token on the page");

    const { body, headers } = formBody([["token", token], ...entries], upload);
    const response = await request("add post", `/api/mission/mission${mission}_add`, {
      method: "POST",
      headers: { cookie, "x-requested-with": "XMLHttpRequest", ...headers },
      body,
    });
    const result = readMppStatus(await response.text(), "add post");
    if (result.status !== "success") return result;

    try {
      const mppId = await lookupId(mission, cookie, entryMap(entries));
      if (mppId) result.mppId = mppId;
    } catch {
      // Lookup is best-effort; the mission itself was already created.
    }
    if (upload && result.mppId) {
      const attachments = await filesAfterWrite(mission, result.mppId, cookie);
      if (attachments) result.attachments = attachments;
    }
    return result;
  }

  async function fetchPage(stage, path, cookie) {
    const response = await request(stage, path, {
      method: "GET",
      headers: { cookie, "x-requested-with": "XMLHttpRequest" },
    });
    const html = await response.text();
    if (hasPasswordInput(html)) throw new Error(`MPP ${stage} failed: MPP returned its login page`);
    return html;
  }

  // Reads the mission's edit page into its parsed form and its HTML. A page without an id is
  // not_found only when it carries MPP's not-found notice; any other page without an id (login,
  // outage) is a failure, so a lost session never makes the planner drop a mission that still exists.
  async function fetchEditPageAt(path, id, cookie) {
    const html = await fetchPage("edit page", `${path}?id=${encodeURIComponent(id)}`, cookie);
    const form = parseEditForm(html);
    if (form.id) return { form, html };
    if (html.includes(NOT_FOUND_NOTICE)) return null;
    throw new Error("MPP edit page failed: no mission id on the page");
  }

  function fetchEditPage(mission, id, cookie) {
    return fetchEditPageAt(`/mission/mission${mission}_edit`, id, cookie);
  }

  // The mission's file URLs from its edit page or, when that page shows none, from its detail
  // page: the edit page's file signal is proven for images only (spec "แนบไฟล์").
  async function existingFiles(mission, id, cookie, editHtml) {
    const folder = `/files/mission${mission}/`;
    const shown = parseAttachmentUrls(editHtml, folder, root);
    if (shown.length > 0) return shown;
    const detail = await fetchPage(
      "detail page",
      `/iframe/mission/mission${mission}_dt?id=${encodeURIComponent(id)}`,
      cookie
    );
    return parseAttachmentUrls(detail, folder, root);
  }

  // Edit entries come first in the caller's order; every other field on the edit page follows
  // with its current value, so a field the planner does not know is never blanked.
  function editPairs(type, form, id, entries) {
    return pairsForEdit({
      schemaNames: allowedFieldNames(type),
      isTableCell: (name) => isStakeholderName(name) && isAllowedFieldName(type, name),
    }, form, id, entries);
  }

  // `schemaNames` are the fields the planner knows; `isTableCell` tells a stakeholder cell.
  // parseEditForm names the page's stakeholder rows as the repeater submits them,
  // stkhldr[<row>][<column>]. Cells the planner sends replace the whole table, so no page row
  // is posted beside them; with no cell sent, the page's rows are posted as they are.
  function pairsForEdit({ schemaNames, isTableCell }, form, id, entries) {
    const sent = new Set();
    const pairs = [["id", id]];
    const sendsTable = entries.some(([name]) => isTableCell(name));
    const isPageTableCell = (name) => PAGE_TABLE_CELL_RE.test(name);
    for (const [name, value] of entries) {
      if (isTableCell(name)) {
        sent.add(name);
        pairs.push([name, String(value ?? "")]);
        continue;
      }
      if (!form.fieldNames.has(name)) {
        // A schema field MPP's edit page lacks cannot be stored; anything else is refused.
        if (schemaNames.has(name)) continue;
        throw new MppInputError("field_not_allowed", `field ${name} is not on the MPP edit form`, { field: name });
      }
      sent.add(name);
      pairs.push([name, String(value ?? "")]);
    }
    for (const name of form.fieldNames) {
      if (sent.has(name) || !Object.hasOwn(form.values, name)) continue;
      if (sendsTable && isPageTableCell(name)) continue;
      const current = form.values[name];
      for (const value of Array.isArray(current) ? current : [current]) pairs.push([name, value]);
    }
    return pairs;
  }

  // MPP loses images when an edit uploads to a mission that already has files (gotcha
  // 2026-12-05), so an upload is refused before any post when MPP shows a file.
  async function editMission({ type, id, entries = [], upload = null }) {
    const mission = missionType(type);
    const cookie = await signIn();
    const page = await fetchEditPage(mission, id, cookie);
    if (!page) return { status: "not_found" };
    const pairs = editPairs(mission, page.form, id, entries);
    if (upload) {
      const existing = await existingFiles(mission, id, cookie, page.html);
      if (existing.length > 0) throw new MppInputError("attachment_exists", "attachment_exists", { attachments: existing });
    }
    const { body, headers } = formBody(pairs, upload);
    const response = await request("edit post", `/api/mission/mission${mission}_edit`, {
      method: "POST",
      headers: { cookie, "x-requested-with": "XMLHttpRequest", ...headers },
      body,
    });
    const result = readMppStatus(await response.text(), "edit post");
    if (upload && result.status === "success") {
      const attachments = await filesAfterWrite(mission, id, cookie);
      if (attachments) result.attachments = attachments;
    }
    return result;
  }

  // MPP's delete takes only the id, with no token. The edit page read first proves the id
  // exists, so an unknown id is answered without posting a delete.
  async function deleteMission({ type, id }) {
    const mission = missionType(type);
    const cookie = await signIn();
    const page = await fetchEditPage(mission, id, cookie);
    if (!page) return { status: "not_found" };
    const response = await request("delete post", `/api/mission/mission${mission}_del`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie,
        "x-requested-with": "XMLHttpRequest",
      },
      body: new URLSearchParams({ id }),
    });
    return readMppStatus(await response.text(), "delete post");
  }

  // The URLs of a mission's files on MPP, or null when MPP has no mission with this id.
  async function missionFiles({ type, id }) {
    const mission = missionType(type);
    const cookie = await signIn();
    const page = await fetchEditPage(mission, id, cookie);
    if (!page) return null;
    return existingFiles(mission, id, cookie, page.html);
  }

  // One page of a fiscal year's missions of one type. `yr` is MPP's yr_bg, a CE year (gotcha
  // 2026-12-03). A page that is neither a counted list nor MPP's empty list is a failure, so an
  // outage never reads as "MPP has no missions".
  async function listMissions({ type, yr, page }) {
    const mission = missionType(type);
    const cookie = await signIn();
    const response = await request("list", `/api/mission/mission${mission}_list`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie,
        "x-requested-with": "XMLHttpRequest",
      },
      body: new URLSearchParams({
        yr_bg: String(yr),
        topic: "",
        province_id: "",
        district_id: "",
        tambon_id: "",
        date_b: "",
        date_e: "",
        page: String(page),
      }),
    });
    const html = await response.text();
    if (hasPasswordInput(html)) throw new Error("MPP list failed: MPP returned its login page");
    const rows = parseMissionRows(html).map((row) => ({ id: row.id, title: row.topic, dateText: row.workDate }));
    const count = parseRowCount(html);
    if (count !== null) return { count, rows };
    if (rows.length === 0 && html.includes(EMPTY_LIST_NOTICE) && /<th\b/i.test(html)) return { count: 0, rows };
    throw new Error("MPP list failed: the answer is not a mission list");
  }

  // Everything the import keeps of one mission: the edit page's values (all of them, so a later
  // edit never blanks a field) and MPP's file URLs.
  async function missionDetail({ type, id }) {
    const mission = missionType(type);
    const cookie = await signIn();
    const page = await fetchEditPage(mission, id, cookie);
    if (!page) return { status: "not_found" };
    const attachments = await existingFiles(mission, id, cookie, page.html);
    const values = page.form.values;
    return { status: "success", title: values[titleField(mission)] ?? "", values, attachments };
  }

  // Every holiday row of one CE year. A list that ends short of MPP's own count fails, so a
  // partial list never reads as "this date has no holiday".
  async function holidayRows(cookie, yr) {
    const rows = [];
    const seen = new Set();
    let count = null;
    for (let page = 1; page <= MAX_HOLIDAY_PAGES; page += 1) {
      const response = await request("holiday list", "/api/mission/holiday_list", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie,
          "x-requested-with": "XMLHttpRequest",
        },
        body: new URLSearchParams({ yr: String(yr), holiday_dt: "", page: String(page) }),
      });
      const html = await response.text();
      if (hasPasswordInput(html)) throw new Error("MPP holiday list failed: MPP returned its login page");
      const pageRows = parseHolidayRows(html);
      count = parseRowCount(html);
      // A year without holidays has no count label, as an empty mission list has none.
      if (count === null && pageRows.length === 0 && html.includes(EMPTY_LIST_NOTICE) && /<th\b/i.test(html)) count = 0;
      if (count === null) throw new Error("MPP holiday list failed: the answer is not a holiday list");
      for (const row of pageRows) {
        if (!row.id) throw new Error("MPP holiday list has a row without an id");
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        rows.push({ id: row.id, holidayDate: row.holidayDate, detail: row.detail });
      }
      if (pageRows.length === 0 || rows.length >= count) break;
    }
    if (rows.length < count) throw new Error(`MPP holiday list failed: ${rows.length} of ${count} rows`);
    return rows;
  }

  async function listHolidays({ yr }) {
    return holidayRows(await signIn(), yr);
  }

  // MPP's add answers no id, so the id is the one list row of that CE year with the date.
  async function addHoliday({ date, detail }) {
    const mppDate = formatMppDate(date);
    if (!mppDate) throw new MppInputError("bad_date", `holiday date ${date} is not a YYYY-MM-DD date`, { field: "date" });
    const cookie = await signIn();
    const form = new FormData();
    form.set("holiday_date", mppDate);
    form.set("holiday_dt", detail);
    const response = await request("holiday add", "/api/mission/holiday_add", {
      method: "POST",
      headers: { cookie, "x-requested-with": "XMLHttpRequest" },
      body: form,
    });
    const result = readMppStatus(await response.text(), "holiday add");
    if (result.status === "duplc" || result.status === "dup_snd") {
      return { status: "needs_check", message: "MPP มีวันหยุดวันนี้อยู่แล้ว ให้ตรวจ id ใน MPP" };
    }
    if (result.status !== "success") return result;
    const found = findHolidayId(await holidayRows(cookie, holidayListYear(date)), date);
    if (found.problem) return { status: "needs_check", message: `เพิ่มใน MPP แล้วแต่หา id ไม่ได้ (${found.problem})` };
    return { status: "success", id: found.id };
  }

  async function deleteHoliday({ id }) {
    const cookie = await signIn();
    const response = await request("holiday delete", "/api/mission/holiday_del", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie,
        "x-requested-with": "XMLHttpRequest",
      },
      body: new URLSearchParams({ id }),
    });
    return readMppStatus(await response.text(), "holiday delete");
  }

  // The form a course takes: the add page's options, or the edit page's options, current values
  // and files for a saved course. A null id reads the add page.
  async function developmentForm({ id = null } = {}) {
    const cookie = await signIn();
    if (id === null) {
      const html = await fetchPage("add form", "/devlp/devslf_add", cookie);
      return { status: "success", ...parseFormOptions(html), values: {}, attachments: [] };
    }
    const page = await fetchEditPageAt("/devlp/devslf_edit", id, cookie);
    if (!page) return { status: "not_found" };
    return {
      status: "success",
      ...parseFormOptions(page.html),
      values: page.form.values,
      attachments: courseFiles(page.html),
    };
  }

  function courseFiles(html) {
    return parseAttachmentUrls(html, DEVELOPMENT_FILE_FOLDER, root);
  }

  // The files MPP shows for a course after a write; best-effort like filesAfterWrite.
  async function courseFilesAfterWrite(id, cookie) {
    try {
      const page = await fetchEditPageAt("/devlp/devslf_edit", id, cookie);
      return page ? courseFiles(page.html) : undefined;
    } catch {
      return undefined;
    }
  }

  // MPP's add answers no id: it is the one listed course of that year with this title that
  // starts on this date. Best-effort, like lookupId.
  async function lookupCourseId(cookie, entries) {
    const title = entries.get("dev_name")?.trim();
    const listed = listedCourseDate(entries.get("start_date"));
    if (!title || !listed) return undefined;
    const html = await courseListHtml(cookie, { yr: entries.get("yr_bg") ?? "", title, page: 1 });
    const rows = parseDevelopmentRows(html).filter((row) => row.title.trim() === title && listed(row.date));
    return rows.length === 1 && rows[0].id ? rows[0].id : undefined;
  }

  async function courseListHtml(cookie, { yr, title = "", page }) {
    const response = await request("course list", "/api/devlp/devslf_list", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie,
        "x-requested-with": "XMLHttpRequest",
      },
      body: new URLSearchParams({ dev_type_id: "", dev_name: title, yr_bg: String(yr), page: String(page) }),
    });
    const html = await response.text();
    if (hasPasswordInput(html)) throw new Error("MPP course list failed: MPP returned its login page");
    return html;
  }

  // The add form posts no token (js_script/devlp/devslf_add.js), so the add page is read only to
  // prove the session.
  async function createDevelopment({ entries = [], upload = null }) {
    const cookie = await signIn();
    await fetchPage("add form", "/devlp/devslf_add", cookie);
    const { body, headers } = formBody(entries, upload);
    const response = await request("add post", "/api/devlp/devslf_add", {
      method: "POST",
      headers: { cookie, "x-requested-with": "XMLHttpRequest", ...headers },
      body,
    });
    const result = readMppStatus(await response.text(), "add post");
    if (result.status !== "success") return result;

    try {
      const mppId = await lookupCourseId(cookie, entryMap(entries));
      if (mppId) result.mppId = mppId;
    } catch {
      // Lookup is best-effort; the course itself was already created.
    }
    if (upload && result.mppId) {
      const attachments = await courseFilesAfterWrite(result.mppId, cookie);
      if (attachments) result.attachments = attachments;
    }
    return result;
  }

  // As editMission: an upload is refused before any post when MPP shows a file on the course.
  async function editDevelopment({ id, entries = [], upload = null }) {
    const cookie = await signIn();
    const page = await fetchEditPageAt("/devlp/devslf_edit", id, cookie);
    if (!page) return { status: "not_found" };
    const pairs = pairsForEdit(
      { schemaNames: DEVELOPMENT_FIELD_NAMES, isTableCell: () => false }, page.form, id, entries,
    );
    if (upload) {
      // MPP's edit loses or swaps a file it already holds, so only a kind it lacks may be added.
      const existing = courseFiles(page.html);
      const held = new Set(developmentAttachmentsFrom(existing).map((file) => file.kind));
      const uploaded = (upload.fields ?? developmentFileRules().map((rule) => rule.field))
        .map((field) => developmentFileRules().find((rule) => rule.field === field)?.kind);
      if (uploaded.some((kind) => held.has(kind))) {
        throw new MppInputError("attachment_exists", "attachment_exists", { attachments: existing });
      }
    }
    const { body, headers } = formBody(pairs, upload);
    const response = await request("edit post", "/api/devlp/devslf_edit", {
      method: "POST",
      headers: { cookie, "x-requested-with": "XMLHttpRequest", ...headers },
      body,
    });
    const result = readMppStatus(await response.text(), "edit post");
    if (upload && result.status === "success") {
      const attachments = await courseFilesAfterWrite(id, cookie);
      if (attachments) result.attachments = attachments;
    }
    return result;
  }

  // The edit page read first proves the id exists, as in deleteMission.
  async function deleteDevelopment({ id }) {
    const cookie = await signIn();
    const page = await fetchEditPageAt("/devlp/devslf_edit", id, cookie);
    if (!page) return { status: "not_found" };
    const response = await request("delete post", "/api/devlp/devslf_del", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie,
        "x-requested-with": "XMLHttpRequest",
      },
      body: new URLSearchParams({ id }),
    });
    return readMppStatus(await response.text(), "delete post");
  }

  // One page of a fiscal year's courses; `yr` is MPP's yr_bg, a CE year. As listMissions, a page
  // that is neither a counted list nor MPP's empty list is a failure.
  async function listDevelopment({ yr, page }) {
    const cookie = await signIn();
    const html = await courseListHtml(cookie, { yr, page });
    const rows = parseDevelopmentRows(html).map((row) => ({
      id: row.id, title: row.title, dateText: row.date, typeText: row.category,
    }));
    const count = parseRowCount(html);
    if (count !== null) return { count, rows };
    if (rows.length === 0 && html.includes(EMPTY_LIST_NOTICE) && /<th\b/i.test(html)) return { count: 0, rows };
    throw new Error("MPP course list failed: the answer is not a course list");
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
    const rows = Array.isArray(payload) ? payload : [];
    return kind === "psn" ? [...rows, OTHER_PERSON_OPTION] : rows;
  }

  return {
    formOptions, createMission, editMission, deleteMission, missionFiles, listMissions, missionDetail,
    listHolidays, addHoliday, deleteHoliday, developmentForm, createDevelopment, editDevelopment,
    deleteDevelopment, listDevelopment, reference,
  };
}
