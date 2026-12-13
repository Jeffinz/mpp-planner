// ABOUTME: End-to-end tests for importing a fiscal year of MPP missions, courses and holidays into the planner.
// ABOUTME: The relay is stubbed with list, detail and form answers, so no live MPP request or credential is used.
import { test, expect } from "@playwright/test";
import { resetEmulators, signInAsOwner, stubRelay, missionRoutes, taskDocs } from "./helpers.js";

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

const MISSION_ROW = { id: "m-1", title: "ประชุมนำเข้า", dateText: "5 พ.ย. 2569" };
const COURSE_ROW = { id: "c-1", title: "อบรมนำเข้า", dateText: "3 พ.ย. 2569" };
const ATTACHMENT_URL = "https://mpp.example/files/pic/M-1.jpg";

function missionValues(title) {
  return { prjct_name: title, date_work: "05/11/2569", time_b: "13:00:00", time_e: "16:30:00", ...TYPE4_VALUES };
}

// Relay stubs for one import: `missions` and `courses` are the list rows (type 4 only), `holidayRows` the
// holiday list. `failDetailOn` makes the nth mission detail answer 502; `gate` holds every detail after the
// first until it settles, so the first one's progress shows while the import is still running.
function importRoutes({ missions = [MISSION_ROW], courses = [], holidayRows = [], failDetailOn = 0, gate } = {}) {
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

async function openSyncPanel(page) {
  await page.locator("#btn-settings").click();
  await expect(page.locator("#settings-modal")).toBeVisible();
}

// Starts an import from the panel and waits for the button to come back.
async function runImport(page) {
  await page.locator("#sync-import").click();
  await expect(page.locator("#sync-import")).toBeEnabled();
}

function badgeOf(page, title) {
  return page.locator(".calendar .badge", { hasText: title });
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

test("import creates bound tasks for the chosen fiscal year", async ({ page }) => {
  const { routes } = importRoutes();
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await expect(page.locator("#sync-year")).toHaveValue("2570");
  await runImport(page);

  await expect(page.locator("#sync-summary")).toContainText(/^พบ 1 · อัปเดต 0 · สร้าง 1 /);
  await expect(badgeOf(page, "ประชุมนำเข้า")).toHaveClass(/mpp-sent/);
  const docs = await taskDocs();
  expect(docs).toHaveLength(1);
  expect(docs[0].fields.date.stringValue).toBe("2026-11-05");
});

test("import creates a band for a multi-day course", async ({ page }) => {
  const { routes } = importRoutes({ missions: [], courses: [COURSE_ROW] });
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runImport(page);

  await expect(page.locator("#sync-summary")).toContainText("สร้าง 1");
  await expect(page.locator("#course-bands .course-band")).toHaveCount(1);
  await expect(page.locator("#course-bands .course-band")).toContainText("อบรมนำเข้า");
});

test("import adds MPP holidays and binds the planner's own", async ({ page }) => {
  const { routes } = importRoutes({
    missions: [],
    holidayRows: [
      { id: "h-11", holidayDate: "11/11/2569", detail: "วันหยุด" },
      { id: "h-26", holidayDate: "26/11/2569", detail: "วันหยุดจาก MPP" },
    ],
  });
  await stubRelay(page, routes);
  // The planner's own holiday: MPP's add answers without an id, so it stays unbound until the import.
  await page.locator(".cell").filter({ has: page.locator(".daynum", { hasText: /^11$/ }) }).locator(".daynum").click();
  await expect(page.locator(".cell.rest").filter({ has: page.locator(".daynum", { hasText: /^11$/ }) })).toHaveCount(1);

  await openSyncPanel(page);
  await runImport(page);
  await expect(page.locator("#sync-summary")).toContainText("วันหยุดใหม่ 1 · ผูก id 1");
  await expect(page.locator(".cell.rest").filter({ has: page.locator(".daynum", { hasText: /^26$/ }) })).toHaveCount(1);

  await runImport(page);
  await expect(page.locator("#sync-summary")).toContainText("วันหยุดใหม่ 0 · ผูก id 0");
});

test("running the import twice creates nothing new", async ({ page }) => {
  const { routes } = importRoutes();
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runImport(page);
  await expect(page.locator("#sync-summary")).toContainText("สร้าง 1");

  await runImport(page);
  await expect(page.locator("#sync-summary")).toContainText(/^พบ 1 · อัปเดต 1 · สร้าง 0 /);
  expect(await taskDocs()).toHaveLength(1);
});

test("a relay failure mid-import writes nothing", async ({ page }) => {
  const { routes } = importRoutes({
    missions: [MISSION_ROW, { id: "m-2", title: "ประชุมที่สอง", dateText: "6 พ.ย. 2569" }],
    failDetailOn: 2,
  });
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runImport(page);

  await expect(page.locator("#sync-summary")).toContainText("นำเข้าไม่สำเร็จ ยังไม่ได้บันทึกอะไร");
  expect(await taskDocs()).toHaveLength(0);
  await expect(page.locator("#sync-import")).toBeEnabled();
});

test("the import button stays disabled while an import runs", async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { routes } = importRoutes({
    missions: [MISSION_ROW, { id: "m-2", title: "ประชุมที่สอง", dateText: "6 พ.ย. 2569" }],
    gate,
  });
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await page.locator("#sync-import").click();

  await expect(page.locator("#sync-import")).toBeDisabled();
  await expect(page.locator("#sync-progress")).toHaveText("กำลังอ่าน MPP ประเภท 4: 1/2");
  release();
  await expect(page.locator("#sync-import")).toBeEnabled();
  await expect(page.locator("#sync-summary")).toContainText("สร้าง 2");
});

test("an imported task on a holiday is written and marked", async ({ page }) => {
  const { routes } = importRoutes();
  await stubRelay(page, routes);
  // 5 November is a Thursday; make it a holiday before the import.
  await page.locator(".cell").filter({ has: page.locator(".daynum", { hasText: /^5$/ }) }).locator(".daynum").click();
  await expect(page.locator(".cell.rest").filter({ has: page.locator(".daynum", { hasText: /^5$/ }) })).toHaveCount(1);

  await openSyncPanel(page);
  await runImport(page);
  await expect(page.locator("#sync-summary")).toContainText("สร้าง 1");
  expect(await taskDocs()).toHaveLength(1);
  const badge = badgeOf(page, "ประชุมนำเข้า");
  await expect(badge).toHaveClass(/conflict/);
  await expect(badge).toHaveAttribute("title", /วันหยุด/);
});

test("an imported task opens for editing and a later edit goes to /missions/edit", async ({ page }) => {
  const { calls, routes } = importRoutes();
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runImport(page);
  await expect(page.locator("#sync-summary")).toContainText("สร้าง 1");
  await page.locator("#settings-close").click();

  await badgeOf(page, "ประชุมนำเข้า").click();
  await expect(page.locator("#task-modal")).toBeVisible();
  await expect(page.locator("#task-project")).toHaveValue("ประชุมนำเข้า");
  await page.locator("#task-project").fill("ประชุมนำเข้า แก้ไข");
  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect.poll(() => calls.edits.length).toBe(1);
  expect(calls.edits[0]).toMatchObject({ type: 4, id: "m-1" });
});
