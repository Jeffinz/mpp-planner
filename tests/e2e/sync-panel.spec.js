// ABOUTME: End-to-end tests for the MPP sync panel and status bar: its contents, the run on open, the lease.
// ABOUTME: The relay is stubbed, so no live MPP request or real credential is used.
import { test, expect } from "@playwright/test";
import { importRoutes, openSyncPanel, resetEmulators, runSyncNow, seedDoc, signInAsOwner, stubRelay, taskDocs } from "./helpers.js";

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
