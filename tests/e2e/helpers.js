// ABOUTME: Shared e2e setup: reset the emulators, create the owner account, sign in through the UI.
// ABOUTME: The owner uid comes from firestore.rules, the one place it lives.
import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { RELAY_URL } from "../../js/mpp-relay-config.js";

const PROJECT = "demo-mpp-planner";
const AUTH = `http://127.0.0.1:4183`;
const FIRESTORE = `http://127.0.0.1:4180`;
const OWNER = readFileSync("firestore.rules", "utf8").match(/request\.auth\.uid == "([^"]+)"/)[1];
const OWNER_EMAIL = "owner@example.com";

async function call(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${url} -> ${res.status} ${await res.text()}`);
  return res;
}

// Wipes both emulators and recreates the owner as a Google-linked account.
export async function resetEmulators() {
  await call(`${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  await call(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  await call(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:batchCreate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({
      users: [{
        localId: OWNER,
        email: OWNER_EMAIL,
        emailVerified: true,
        displayName: "Owner",
        providerUserInfo: [{ providerId: "google.com", rawId: "owner-google-id", email: OWNER_EMAIL, displayName: "Owner" }],
      }],
    }),
  });
}

// Opens the app against the emulators and signs in as the owner via the emulator's Google popup.
//
// Retries because sign-in through the emulator popup sometimes never completes: the popup
// closes, no error toast shows, and #app stays hidden. It happens at random positions in
// a run, more often after tests that write to Firestore; sign-in alone passed 5/5.
// Not popup-closed-by-user: a temporary warn in signIn() never fired across failing runs, so
// signInWithPopup simply never settles. The emulator popup does load apis.google.com (gapi),
// unpkg.com and Google Fonts from the real internet; slow loads there are the likely cause,
// but no failing run's network trace has been captured to prove it.
export async function signInAsOwner(page, attempts = 3) {
  // The page syncs on open. With no stub every relay call aborts, so that run fails fast and writes
  // nothing; a test that stubs the relay afterwards gets a settled page and its own answers.
  await page.route(`${RELAY_URL}/**`, (route) => route.abort());
  await signInOnly(page, attempts);
  await expect(page.locator("#sync-bar")).toContainText("ซิงก์ล้มเหลว");
}

// Signs in without waiting for the run on open, for a test that holds the emulator back on purpose.
export async function signInOnly(page, attempts = 3) {
  await page.goto("/?emulators");
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (attempt > 1) await page.reload();
    if (await page.locator("#app").isVisible()) return;
    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("button", { name: /เข้าสู่ระบบ/ }).click();
    const popup = await popupPromise;
    await popup.getByText(OWNER_EMAIL).click();
    try {
      await expect(page.locator("#app")).toBeVisible({ timeout: 8000 });
      return;
    } catch (err) {
      if (attempt === attempts) throw err;
    }
  }
}

// Stand-in answers for the relay's mission form: the add page's own option lists and the
// reference rows each dependent select asks for, keyed by reference kind.
export const FORM_OPTIONS = {
  fields: {
    province_id: [
      { value: "94", label: "ปัตตานี" },
      { value: "10", label: "กรุงเทพมหานคร" },
    ],
    type_org_id: [
      { value: "1", label: "สำนักงานทดสอบ" },
      { value: "TO-000002", label: "หน่วยงานภายนอก" },
    ],
    "cnflct_axs[]": [
      { value: "TX-000001", label: "ระนาบแนวตั้ง" },
      { value: "TX-000003", label: "ระนาบผู้นำ" },
    ],
    type_cprtn_id: [
      { value: "TC-000001", label: "สร้างพื้นที่กลาง" },
      { value: "TC-000002", label: "ประสานความร่วมมือ" },
    ],
    prtnr_id: [
      { value: "PN-000001", label: "ภาครัฐ" },
      { value: "PN-000002", label: "ภาคประชาสังคม" },
      { value: "PN-000003", label: "ผู้นำท้องถิ่น" },
      { value: "PN-000004", label: "อื่น ๆ" },
    ],
    // The type 1 stakeholder table: MPP's add page names these bare and writes Thai text beside each.
    group_psn_id: [
      { value: "GP-000001", label: "ผู้นำท้องที่" },
      { value: "GP-000002", label: "ผู้นำท้องถิ่น" },
    ],
    pwr_inflnc_id: [{ value: "H", label: "สูง" }, { value: "L", label: "ต่ำ" }],
    type_impct_id: [{ value: "H", label: "สูง" }, { value: "L", label: "ต่ำ" }],
    stkhldr_attd_id: [
      { value: "C", label: "สนับสนุนเต็มที่" },
      { value: "N", label: "เป็นกลาง" },
      { value: "R", label: "ต่อต้าน" },
    ],
    level_pblc_id: [
      { value: "P1", label: "ให้ข้อมูล" },
      { value: "P2", label: "ปรึกษาหารือ" },
      { value: "P3", label: "มีส่วนร่วม" },
      { value: "P4", label: "ร่วมตัดสินใจ" },
    ],
  },
};

export const REFERENCE_ROWS = {
  district: [{ district_id: "9401", district_name_thai: "เมืองปัตตานี" }],
  // Real get_tambon rows carry their parent's district_id beside the tambon_id.
  tambon: [{ tambon_id: "940101", district_id: "9401", tambon_name_thai: "สะบารัง" }],
  // get_moo and get_org_list answer with MPP's own row shapes, not the form-option shape.
  // MPP sends villages in no particular order, so the stub does too.
  moo: [
    { mcode: "94010110", mno: "10", mname: "บ้านทุ่ง", tcode: "940101", tname: "ตำบลสะบารัง" },
    { mcode: "94010101", mno: "1", mname: "บ้านสะบารัง", tcode: "940101", tname: "ตำบลสะบารัง" },
  ],
  orgs: [{ type_org_list_id: "11", type_org_list_name: "ศูนย์ทดสอบ" }],
  // get_type_psn rows, with the "other" option the Worker appends.
  psn: [
    { group_psn_lst_id: "PL-1", group_psn_lst_name: "กำนัน" },
    { group_psn_lst_id: "OTHR", group_psn_lst_name: "อื่น ๆ (ระบุ)" },
  ],
};

// Relay routes that answer the mission form and record every mission post. `answer()` gets
// the 1-based call number and returns the payload for that post.
export function missionRoutes(calls, answer) {
  return {
    form: () => FORM_OPTIONS,
    reference: ({ url }) => REFERENCE_ROWS[url.pathname.split("/").pop()] ?? [],
    missions: ({ body }) => {
      calls.push(body);
      return answer(calls.length);
    },
  };
}

// Picks an option from a searchable control: clicking the box opens its list, and the
// option is chosen from the list rendered inside that same box.
export async function pickMissionOption(page, name, value) {
  const combo = page.locator(`#task-mpp-fields [data-field="${name}"]`);
  await combo.locator(".mpp-combo-input").click();
  await combo.locator(`li[data-value="${value}"]`).click();
}

// Fills the place and sign-off fields every mission needs, plus the agency pair types 4, 5
// and 6 carry. Each select is a text stand-in until the stubbed relay answers, so these
// locators wait for the option lists to replace them.
export async function fillMissionFields(page, { agency = true } = {}) {
  const field = (name) => page.locator(`#task-mpp-fields [data-field="${name}"]`);
  await pickMissionOption(page, "province_id", "94");
  await pickMissionOption(page, "district_id", "9401");
  await pickMissionOption(page, "tambon_id", "940101");
  await pickMissionOption(page, "mcode", "94010101");
  await field("spvr_name").fill("นายทดสอบ ใจดี");
  await field("spvr_pstn").fill("นักวิชาการคอมพิวเตอร์");
  if (!agency) return;
  await page.locator('#task-mpp-fields select[data-field="type_org_id"]').selectOption("1");
  await pickMissionOption(page, "type_org_list_id", "11");
}

// Fills stakeholder row `index` of the type 1 table. Each cell is a text stand-in until the
// stubbed form options arrive, so selectOption waits for the select that replaces it.
export async function fillStakeholderRow(page, index, cells) {
  const cell = (column) => page.locator(`#task-mpp-fields [data-field="stkhldr[${index}][${column}]"]`);
  for (const [column, value] of Object.entries(cells)) {
    if (column === "group_psn_othr") await cell(column).fill(value);
    else await cell(column).selectOption(value);
  }
}

export const STAKEHOLDER_CELLS = {
  group_psn_id: "GP-000001", group_psn_lst_id: "PL-1", pwr_inflnc_id: "H",
  type_impct_id: "L", stkhldr_attd_id: "C", level_pblc_id: "P4",
};

// Reads the documents of one collection the planner wrote, straight from the Firestore emulator.
export async function listDocs(collection) {
  const res = await fetch(
    `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${collection}`,
    { headers: { Authorization: "Bearer owner" } },
  );
  if (!res.ok) throw new Error(`list ${collection} -> ${res.status} ${await res.text()}`);
  return (await res.json()).documents ?? [];
}

export const taskDocs = () => listDocs("tasks");

// Deletes fields of one stored document (its full `name` from taskDocs), as an older app
// version or an import would have left it. A path segment outside [A-Za-z0-9_] is backtick-quoted.
// Writes one document straight into the Firestore emulator, as a past run or another page left it.
// `fields` holds strings, numbers, booleans, arrays and plain objects.
export async function seedDoc(path, fields) {
  await call(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, typedValue(value)])) }),
  });
}

function typedValue(value) {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "number") return { integerValue: String(value) };
  if (typeof value === "boolean") return { booleanValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(typedValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, typedValue(inner)])) } };
}

export async function deleteDocFields(name, fieldPaths) {
  const query = new URLSearchParams();
  for (const path of fieldPaths) query.append("updateMask.fieldPaths", path);
  await call(`${FIRESTORE}/v1/${name}?${query}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({ fields: {} }),
  });
}

export async function openTaskModal(page) {
  await page.getByRole("button", { name: "เพิ่มงานใหม่" }).click();
  await expect(page.locator("#task-modal")).toBeVisible();
}

// Fills the task fields and the MPP fields a type 4 mission needs from the user.
export async function fillTaskAndMission(page, project, { date = "02/11/2569" } = {}) {
  await page.locator("#task-date").fill(date); // 02/11/2569 is a Monday
  await page.locator("#task-project").fill(project);
  await page.locator("#task-mpp-type").selectOption("4");
  await fillMissionFields(page);
  await page.locator('#task-mpp-fields [data-field="obj_prjct"]').fill("วัตถุประสงค์ทดสอบ");
  await page.locator('#task-mpp-fields [data-field="msn_vlntr"]').fill("ภารกิจทดสอบ");
  await page.locator('#task-mpp-fields [data-field="rslt_act"]').fill("ผลทดสอบ");
  await page.locator('#task-mpp-fields [data-field="num_prtcpnt"]').fill("10");
}

/**
 * Decodes a multipart/form-data body: text parts become `fields`, file parts are described
 * by name, file name, type and size.
 */
export function parseMultipart(buffer, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "");
  if (!boundary) throw new Error(`not a multipart body: ${contentType}`);
  const delimiter = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
  const fields = {};
  const files = [];
  let at = buffer.indexOf(delimiter);
  while (at !== -1) {
    const partStart = at + delimiter.length;
    if (buffer.subarray(partStart, partStart + 2).toString() === "--") break;
    const next = buffer.indexOf(delimiter, partStart);
    if (next === -1) break;
    // Each part sits between the CRLF after its delimiter and the CRLF before the next one.
    const part = buffer.subarray(partStart + 2, next - 2);
    const headerEnd = part.indexOf("\r\n\r\n");
    const headers = part.subarray(0, headerEnd).toString("utf8");
    const content = part.subarray(headerEnd + 4);
    const name = /;\s*name="([^"]*)"/.exec(headers)?.[1];
    const filename = /;\s*filename="([^"]*)"/.exec(headers)?.[1];
    if (filename === undefined) {
      fields[name] = content.toString("utf8");
    } else {
      const type = /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1] ?? "";
      files.push({ name, filename, type, size: content.length });
    }
    at = next;
  }
  return { fields, files };
}

// A multipart mission post reaches handlers in the same shape as a JSON one.
function requestBody(request) {
  const contentType = request.headers()["content-type"] ?? "";
  if (contentType.startsWith("multipart/form-data")) {
    const { fields, files } = parseMultipart(request.postDataBuffer(), contentType);
    if (!("entries" in fields)) return { fields, files };
    return { type: Number(fields.type), id: fields.id, entries: JSON.parse(fields.entries), files };
  }
  const raw = request.postData();
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

// Stubs every request to the relay Worker, so e2e runs never reach the live MPP.
// `routes` may hold `form`, `reference`, `missions`, `missionList`, `missionDetail`, `edit`, `delete`, `holidays`,
// `holidayDelete`, `development`, `developmentList`, `developmentEdit`, `developmentDelete` and `developmentForm` handlers; each
// receives {url, method, body} and returns a JSON value, or {status, body} for a non-200 answer.
export async function stubRelay(page, routes = {}) {
  await page.route(`${RELAY_URL}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const origin = request.headers().origin;
    const cors = origin ? { "access-control-allow-origin": origin } : {};

    if (request.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: { ...cors, "access-control-allow-headers": "authorization, content-type" },
      });
      return;
    }

    const handler = relayRoute(routes, url.pathname);
    if (!handler) {
      await route.fulfill({ status: 404, headers: cors, json: { error: `no relay stub for ${url.pathname}` } });
      return;
    }

    const answer = await handler({ url, method: request.method(), body: requestBody(request) });
    const stubbed = relayAnswer(answer);
    await route.fulfill({ status: stubbed.status, headers: cors, json: stubbed.body });
  });
}

function relayRoute(routes, pathname) {
  if (pathname === "/missions") return routes.missions;
  if (pathname === "/missions/list") return routes.missionList;
  if (pathname === "/missions/detail") return routes.missionDetail;
  if (pathname === "/missions/edit") return routes.edit;
  if (pathname === "/missions/delete") return routes.delete;
  if (pathname === "/holidays") return routes.holidays;
  if (pathname === "/holidays/delete") return routes.holidayDelete;
  if (pathname === "/development") return routes.development;
  if (pathname === "/development/list") return routes.developmentList;
  if (pathname === "/development/edit") return routes.developmentEdit;
  if (pathname === "/development/delete") return routes.developmentDelete;
  if (pathname === "/development/form") return routes.developmentForm;
  if (pathname.startsWith("/form/")) return routes.form;
  if (pathname.startsWith("/reference/")) return routes.reference;
  return undefined;
}

// A numeric `status` marks an explicit {status, body} answer; mission payloads carry
// a string status, so they pass through as plain JSON.
function relayAnswer(answer) {
  if (answer !== null && typeof answer === "object" && typeof answer.status === "number" && "body" in answer) {
    return { status: answer.status, body: answer.body };
  }
  return { status: 200, body: answer };
}

// Every value a type 4 mission needs besides its schedule and title, so the import marks it sent.
const TYPE4_VALUES = {
  province_id: "94",
  district_id: "9401",
  tambon_id: "940101",
  mcode: "94010101",
  spvr_name: "ผู้รับรอง ทดสอบ",
  spvr_pstn: "ตำแหน่งทดสอบ",
  type_org_id: "1",
  obj_prjct: "วัตถุประสงค์",
  msn_vlntr: "ภารกิจ",
  rslt_act: "ผล",
  num_prtcpnt: "10",
  yr_bg: "2027",
};

// A saved course as MPP's edit page reads it: 3 to 5 November 2569, dates in Buddhist-era dd/mm/yyyy.
const COURSE_VALUES = {
  yr_bg: "2027",
  dev_name: "อบรมนำเข้า",
  time_b: "08:30:00",
  time_e: "16:30:00",
  agncy: "หน่วยงานทดสอบ",
  dev_type_id: "1",
  start_date: "03/11/2569",
  end_date: "05/11/2569",
  location: "สถานที่ทดสอบ",
  benefit: "ประโยชน์",
  spvr_name: "ผู้รับรอง ทดสอบ",
  spvr_pstn: "ตำแหน่งทดสอบ",
};

export const MISSION_ROW = { id: "m-1", title: "ประชุมนำเข้า", dateText: "5 พ.ย. 2569" };
export const COURSE_ROW = { id: "c-1", title: "อบรมนำเข้า", dateText: "3 พ.ย. 2569" };
const ATTACHMENT_URL = "https://mpp.example/files/pic/M-1.jpg";

function missionValues(title) {
  return { prjct_name: title, date_work: "05/11/2569", time_b: "13:00:00", time_e: "16:30:00", ...TYPE4_VALUES };
}

// Relay stubs for one import: `missions` and `courses` are the list rows (type 4 only), `holidayRows` the
// holiday list. `failDetailOn` makes the nth mission detail answer 502; `gate` holds every detail after the
// first until it settles, so the first one's progress shows while the import is still running.
export function importRoutes({ missions = [MISSION_ROW], courses = [], holidayRows = [], failDetailOn = 0, gate } = {}) {
  const calls = { details: 0, edits: [], holidayAdds: [] };
  const base = missionRoutes([], () => ({ status: "success", mppId: "unused" }));
  const routes = {
    form: base.form,
    reference: base.reference,
    missionList: ({ url }) => {
      const rows = url.searchParams.get("type") === "4" && url.searchParams.get("page") === "1" ? missions : [];
      return { count: url.searchParams.get("type") === "4" ? missions.length : 0, rows };
    },
    missionDetail: async ({ url }) => {
      calls.details += 1;
      if (calls.details > 1) await gate;
      if (calls.details === failDetailOn) return { status: 502, body: { error: "mpp request failed" } };
      const row = missions.find((candidate) => candidate.id === url.searchParams.get("id"));
      return { status: "success", title: row.title, values: missionValues(row.title), attachments: [ATTACHMENT_URL] };
    },
    developmentList: ({ url }) => ({
      count: courses.length,
      rows: url.searchParams.get("page") === "1" ? courses : [],
    }),
    developmentForm: () => ({ status: "success", values: COURSE_VALUES, attachments: [] }),
    holidays: ({ method, body }) => {
      if (method === "POST") {
        calls.holidayAdds.push(body);
        return { status: "needs_check", message: "เพิ่มใน MPP แล้วแต่หา id ไม่ได้ (none)" };
      }
      return { rows: holidayRows };
    },
    edit: ({ body }) => {
      calls.edits.push(body);
      return { status: "success" };
    },
  };
  return { calls, routes };
}

export async function openSyncPanel(page) {
  await page.locator("#btn-settings").click();
  await expect(page.locator("#settings-modal")).toBeVisible();
}

// Starts a full run from the panel and waits for the button to come back.
export async function runSyncNow(page) {
  await page.locator("#sync-import").click();
  await expect(page.locator("#sync-import")).toBeEnabled();
}

// Opens the day panel for `day` of the shown month (if it is not open yet) and presses its
// rest-day button: a weekday becomes a holiday, a holiday is cancelled, a weekend flips.
export async function toggleRestDay(page, day) {
  const cell = page.locator(".cell").filter({ has: page.locator(".daynum", { hasText: new RegExp(`^${day}$`) }) });
  if (!(await cell.evaluate((node) => node.classList.contains("selected")))) await cell.locator(".daynum").click();
  await page.locator("#day-toggle-rest").click();
}
