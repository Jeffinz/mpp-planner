// ABOUTME: End-to-end tests that a browser outside Thailand still plans on Bangkok's calendar day.
// ABOUTME: The browser runs in Los Angeles at 00:30 Bangkok time; the relay is stubbed.
import { test, expect } from "@playwright/test";
import {
  resetEmulators,
  signInAsOwner,
  stubRelay,
  missionRoutes,
  openTaskModal,
  fillTaskAndMission,
} from "./helpers.js";

test.use({ timezoneId: "America/Los_Angeles" });

test.beforeEach(async ({ page }) => {
  // 00:30 on 10 Nov in Bangkok is 09:30 on 9 Nov in Los Angeles.
  await page.clock.setFixedTime(new Date("2026-11-09T17:30:00Z"));
  await resetEmulators();
  await signInAsOwner(page);
});

function dayCell(page, day) {
  return page.locator(".cell", { has: page.locator(".daynum", { hasText: new RegExp(`^${day}$`) }) });
}

test("the calendar opens on Bangkok's month and marks Bangkok's day", async ({ page }) => {
  await expect(page.locator("#select-month")).toHaveValue("10");
  await expect(page.locator("#select-year")).toHaveValue("2026");
  await openTaskModal(page);
  await page.locator('[data-pick="task-date"]').click();
  await expect(page.locator(".dp-day.today")).toHaveText("10");
});

test("a task at 00:30 on 10 Nov is sent as 10/11/2569", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success", mppId: "mpp-1" })));
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานตอนเที่ยงคืนครึ่ง", { date: "10/11/2569" });
  await page.locator("#task-time-start-h").selectOption("00");
  await page.locator("#task-time-start-m").selectOption("30");
  await page.locator("#task-time-end-h").selectOption("01");
  await page.locator("#task-time-end-m").selectOption("00");
  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls).toHaveLength(1);
  expect(Object.fromEntries(calls[0].entries)).toMatchObject({
    date_work: "10/11/2569",
    time_b: "00:30",
    yr_bg: "2027",
  });
  await page.locator("#btn-close-task").click();
  await expect(dayCell(page, 10).locator(".badge", { hasText: "งานตอนเที่ยงคืนครึ่ง" })).toBeVisible();
});
