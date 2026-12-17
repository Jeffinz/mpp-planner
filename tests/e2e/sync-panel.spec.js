// ABOUTME: End-to-end tests for the MPP sync panel and status bar: its contents, the run on open, the lease.
// ABOUTME: The relay is stubbed, so no live MPP request or real credential is used.
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { MISSION_ROW, importRoutes, listDocs, openSyncPanel, resetEmulators, runSyncNow, seedDoc, signInAsOwner, stubRelay, taskDocs } from "./helpers.js";

const FIXED = new Date("2026-11-10T09:00:00+07:00");

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED);
  await resetEmulators();
  await signInAsOwner(page);
});

test("the panel has no year picker, says run now and never offers clear-all", async ({ page }) => {
  await expect(page.locator("#btn-settings")).toHaveText("ซิงก์ MPP");
  await openSyncPanel(page);
  await expect(page.locator("#settings-title")).toHaveText("ซิงก์กับ MPP");
  await expect(page.locator("#sync-year")).toHaveCount(0);
  await expect(page.locator("#sync-import")).toHaveText("รันตอนนี้");
  await expect(page.getByText("ล้างข้อมูลงานทั้งหมด")).toHaveCount(0);
  await expect(page.locator("#btn-clear-all")).toHaveCount(0);
});

test("a failed run on open shows the failure bar and the panel keeps it as the last run", async ({ page }) => {
  await expect(page.locator("#sync-bar")).toHaveText("ซิงก์ล้มเหลว รอบหน้าจะลองใหม่");
  await openSyncPanel(page);
  await expect(page.locator("#sync-last")).toHaveText(/^ซิงก์ล้มเหลว /);
  expect(await taskDocs()).toHaveLength(0);
});

test("after a run the panel shows the sync time in Thai and the bar is hidden", async ({ page }) => {
  const { routes } = importRoutes();
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runSyncNow(page);
  await expect(page.locator("#sync-summary")).toContainText("สร้าง 1");
  await expect(page.locator("#sync-last")).toHaveText(/^ซิงก์ล่าสุด /);
  await expect(page.locator("#sync-last")).not.toContainText("Invalid");
  await expect(page.locator("#sync-bar")).toBeHidden();
});

test("a second page skips while the lease is held", async ({ page }) => {
  let relayCalls = 0;
  const { routes } = importRoutes();
  const counted = { ...routes, missionList: (request) => { relayCalls += 1; return routes.missionList(request); } };
  await stubRelay(page, counted);
  await seedDoc("sync/state", { leaseBy: "another-page", leaseUntil: FIXED.getTime() + 60 * 60 * 1000 });
  await page.reload();
  await expect(page.locator("#sync-bar")).toHaveText("มีอีกหน้าซิงก์อยู่");
  await openSyncPanel(page);
  await expect(page.locator("#sync-last")).toHaveText("ยังไม่เคยซิงก์");
  expect(relayCalls).toBe(0);
});

test("reloading the page mid-run takes back the lease the old page left", async ({ page }) => {
  const second = { ...MISSION_ROW, id: "m-2", title: "ประชุมที่สอง" };
  const { routes } = importRoutes({ missions: [MISSION_ROW, second], gate: new Promise(() => {}) });
  let listCalls = 0;
  const counted = { ...routes, missionList: (request) => { listCalls += 1; return routes.missionList(request); } };
  await stubRelay(page, counted);
  await page.reload();
  await expect(page.locator("#sync-bar")).toContainText("กำลังซิงก์ 1/");
  const afterFirstLoad = listCalls;
  await page.reload();
  // The second load reads the lists only if it took the lease; a refused run reads nothing.
  await expect.poll(() => listCalls).toBeGreaterThan(afterFirstLoad);
  await expect(page.locator("#sync-bar")).not.toHaveText("มีอีกหน้าซิงก์อยู่");
});

test("the planner never asks for mpp-data.json", async ({ page }) => {
  const requested = [];
  page.on("request", (request) => {
    if (request.url().endsWith("mpp-data.json")) requested.push(request.url());
  });
  await page.reload();
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#grid .cell").first()).toBeVisible();
  expect(requested).toEqual([]);
});

test("an MPP holiday from a run is a rest day without an MPP row", async ({ page }) => {
  const { routes } = importRoutes({
    missions: [],
    holidayRows: [{ id: "h-26", holidayDate: "26/11/2569", detail: "วันหยุดจาก MPP" }],
  });
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runSyncNow(page);
  await expect(page.locator("#sync-summary")).toContainText("วันหยุดใหม่ 1");
  await expect(page.locator(".cell.rest").filter({ has: page.locator(".daynum", { hasText: /^26$/ }) })).toHaveCount(1);
  await expect(page.locator(".mpp-item")).toHaveCount(0);
});

test("a run that brings only holidays still shows the sync time", async ({ page }) => {
  const { routes } = importRoutes({
    missions: [],
    holidayRows: [{ id: "h-26", holidayDate: "26/11/2569", detail: "วันหยุดจาก MPP" }],
  });
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runSyncNow(page);
  await expect(page.locator("#sync-last")).toHaveText(/^ซิงก์ล่าสุด /);
});

const PLANNER_TASK = (id, project) => ({ id, date: "2026-11-12", slot: "MORNING", timeStart: "08:30", timeEnd: "12:00", project });

async function seedOldPlanner(page) {
  await seedDoc("tasks/old-1", PLANNER_TASK("old-1", "งานเก่า หนึ่ง"));
  await seedDoc("tasks/old-2", PLANNER_TASK("old-2", "งานเก่า สอง"));
  await seedDoc("holidays/2026-11-11", { date: "2026-11-11", source: "planner" });
  await seedDoc("workdays/2026-11-14", {});
  await page.reload();
  await expect(page.locator("#sync-last")).toHaveText(/^ซิงก์ล่าสุด /);
}

async function downloadBackup(page) {
  const download = page.waitForEvent("download");
  await page.locator("#sync-backup").click();
  return download;
}

test("the wipe button is disabled until a backup is downloaded, and the backup holds the old data", async ({ page }) => {
  const { routes } = importRoutes({ missions: [] });
  await stubRelay(page, routes);
  await seedOldPlanner(page);
  await openSyncPanel(page);
  await expect(page.locator("#sync-wipe")).toBeDisabled();

  const download = await downloadBackup(page);
  expect(download.suggestedFilename()).toBe("mpp-planner-backup-2026-11-10-0900.json");
  const backup = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(backup.tasks.map((task) => task.id).sort()).toEqual(["old-1", "old-2"]);
  expect(backup.holidays.map((holiday) => holiday.date)).toEqual(["2026-11-11"]);
  expect(backup.workdays).toEqual(["2026-11-14"]);
  await expect(page.locator("#sync-wipe")).toBeEnabled();
});

test("the wipe deletes tasks and holidays but keeps workdays, then syncs from MPP", async ({ page }) => {
  const { routes } = importRoutes();
  await stubRelay(page, routes);
  await seedOldPlanner(page);
  await openSyncPanel(page);
  await downloadBackup(page);
  await page.locator("#sync-wipe").click();
  await expect(page.locator("#confirm-msg")).toHaveText(/จะลบ 3 งาน และ 1 วันหยุด/);
  await page.locator("#confirm-ok").click();

  await expect.poll(async () => (await taskDocs()).map((doc) => doc.fields.project.stringValue)).toEqual(["ประชุมนำเข้า"]);
  expect(await listDocs("holidays")).toHaveLength(0);
  expect(await listDocs("workdays")).toHaveLength(1);
  await expect(page.locator("#sync-last")).toHaveText(/^ซิงก์ล่าสุด /);
});

test("the wipe button disappears after the wipe and stays gone after a reload", async ({ page }) => {
  const { routes } = importRoutes({ missions: [] });
  await stubRelay(page, routes);
  await seedOldPlanner(page);
  await openSyncPanel(page);
  await downloadBackup(page);
  await page.locator("#sync-wipe").click();
  await page.locator("#confirm-ok").click();
  await expect(page.locator("#sync-wipe")).toBeHidden();

  await page.reload();
  await openSyncPanel(page);
  await expect(page.locator("#sync-wipe")).toBeHidden();
});
