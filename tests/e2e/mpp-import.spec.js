// ABOUTME: End-to-end tests for importing a fiscal year of MPP missions, courses and holidays into the planner.
// ABOUTME: The relay is stubbed with list, detail and form answers, so no live MPP request or credential is used.
import { test, expect } from "@playwright/test";
import {
  COURSE_ROW,
  MISSION_ROW,
  importRoutes,
  openSyncPanel,
  resetEmulators,
  runSyncNow,
  seedDoc,
  signInAsOwner,
  stubRelay,
  taskDocs,
} from "./helpers.js";

function badgeOf(page, title) {
  return page.locator(".calendar .badge", { hasText: title });
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

test("a run creates bound tasks for the current fiscal year", async ({ page }) => {
  const { routes } = importRoutes();
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runSyncNow(page);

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
  await runSyncNow(page);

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
  await runSyncNow(page);
  await expect(page.locator("#sync-summary")).toContainText("วันหยุดใหม่ 1 · ผูก id 1");
  await expect(page.locator(".cell.rest").filter({ has: page.locator(".daynum", { hasText: /^26$/ }) })).toHaveCount(1);

  await runSyncNow(page);
  await expect(page.locator("#sync-summary")).toContainText("วันหยุดใหม่ 0 · ผูก id 0");
});

test("running the import twice creates nothing new", async ({ page }) => {
  const { routes } = importRoutes();
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runSyncNow(page);
  await expect(page.locator("#sync-summary")).toContainText("สร้าง 1");

  await runSyncNow(page);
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
  await runSyncNow(page);

  await expect(page.locator("#sync-summary")).toContainText("ซิงก์ไม่สำเร็จ ยังไม่ได้บันทึกอะไร");
  await expect(page.locator("#sync-bar")).toHaveText("ซิงก์ล้มเหลว รอบหน้าจะลองใหม่");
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
  await runSyncNow(page);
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
  await runSyncNow(page);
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

const MISSING_TASK = {
  id: "gone-task", date: "2026-11-20", slot: "AFTERNOON", timeStart: "13:00", timeEnd: "16:30", project: "งานที่ MPP ไม่มีแล้ว",
  mpp: { kind: "mission", type: 4, mppId: "gone", status: "sent", values: {} },
};

test("a full run on open mirrors MPP: a bound task MPP lacks is deleted, a missing one is created", async ({ page }) => {
  const { routes } = importRoutes();
  await stubRelay(page, routes);
  await seedDoc(`tasks/${MISSING_TASK.id}`, MISSING_TASK);
  await page.reload();

  await expect.poll(async () => (await taskDocs()).map((doc) => doc.fields.project.stringValue)).toEqual(["ประชุมนำเข้า"]);
  await expect(page.locator("#sync-bar")).toBeHidden();
});

test("a run adds this month's weekends to MPP and not the ones MPP has", async ({ page }) => {
  const { calls, routes } = importRoutes({
    missions: [],
    holidayRows: [{ id: "h-1", holidayDate: "01/11/2569", detail: "วันหยุด" }, { id: "h-7", holidayDate: "07/11/2569", detail: "อื่น" }],
  });
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runSyncNow(page);

  const added = calls.holidayAdds.map((body) => body.date).sort();
  expect(added).toEqual(["2026-11-08", "2026-11-14", "2026-11-15", "2026-11-21", "2026-11-22", "2026-11-28", "2026-11-29"]);
  expect(calls.holidayAdds.every((body) => body.detail === "วันหยุด")).toBe(true);
});
