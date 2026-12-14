// ABOUTME: End-to-end tests for the MPP sync panel: its contents, the missing clear-all button, the last import time.
// ABOUTME: The relay is stubbed, so no live MPP request or real credential is used.
import { test, expect } from "@playwright/test";
import { importRoutes, openSyncPanel, resetEmulators, runImport, signInAsOwner, stubRelay } from "./helpers.js";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00+07:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

test("the panel offers import and never clear-all", async ({ page }) => {
  await expect(page.locator("#btn-settings")).toHaveText("ซิงก์ MPP");
  await openSyncPanel(page);
  await expect(page.locator("#settings-title")).toHaveText("ซิงก์กับ MPP");
  await expect(page.locator("#sync-year")).toHaveValue("2570");
  await expect(page.locator("#sync-import")).toBeVisible();
  await expect(page.getByText("ล้างข้อมูลงานทั้งหมด")).toHaveCount(0);
  await expect(page.locator("#btn-clear-all")).toHaveCount(0);
});

test("a fresh planner says it has never imported", async ({ page }) => {
  await openSyncPanel(page);
  await expect(page.locator("#sync-last")).toHaveText("ยังไม่เคยนำเข้า");
});

test("after an import the panel shows the import time in Thai", async ({ page }) => {
  const { routes } = importRoutes();
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runImport(page);
  await expect(page.locator("#sync-summary")).toContainText("สร้าง 1");
  await expect(page.locator("#sync-last")).toHaveText(/^นำเข้าล่าสุด /);
  await expect(page.locator("#sync-last")).not.toContainText("Invalid");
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

test("an MPP holiday from the import is a rest day without an MPP row", async ({ page }) => {
  const { routes } = importRoutes({
    missions: [],
    holidayRows: [{ id: "h-26", holidayDate: "26/11/2569", detail: "วันหยุดจาก MPP" }],
  });
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runImport(page);
  await expect(page.locator("#sync-summary")).toContainText("วันหยุดใหม่ 1");
  await expect(page.locator(".cell.rest").filter({ has: page.locator(".daynum", { hasText: /^26$/ }) })).toHaveCount(1);
  await expect(page.locator(".mpp-item")).toHaveCount(0);
});

test("an import that brings only holidays still shows the import time", async ({ page }) => {
  const { routes } = importRoutes({
    missions: [],
    holidayRows: [{ id: "h-26", holidayDate: "26/11/2569", detail: "วันหยุดจาก MPP" }],
  });
  await stubRelay(page, routes);
  await openSyncPanel(page);
  await runImport(page);
  await expect(page.locator("#sync-last")).toHaveText(/^นำเข้าล่าสุด /);
});

test("reopening the panel keeps the fiscal year the owner chose", async ({ page }) => {
  await openSyncPanel(page);
  await page.locator("#sync-year").selectOption("2568");
  await page.locator("#settings-close").click();
  await openSyncPanel(page);
  await expect(page.locator("#sync-year")).toHaveValue("2568");
});
