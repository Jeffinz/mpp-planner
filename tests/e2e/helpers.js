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

// Stubs every request to the relay Worker, so e2e runs never reach the live MPP.
// `routes` may hold `form`, `reference` and `missions` handlers; each receives
// {url, method, body} and returns a JSON value, or {status, body} for a non-200 answer.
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

    const raw = request.postData();
    let body = null;
    if (raw !== null) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }

    const answer = await handler({ url, method: request.method(), body });
    const stubbed = relayAnswer(answer);
    await route.fulfill({ status: stubbed.status, headers: cors, json: stubbed.body });
  });
}

function relayRoute(routes, pathname) {
  if (pathname === "/missions") return routes.missions;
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
