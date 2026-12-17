// ABOUTME: End-to-end tests that the task form's time fields take 24-hour text, never AM/PM.
// ABOUTME: A bad time blocks the save and sends nothing to the relay.
import { test, expect } from "@playwright/test";
import {
  resetEmulators,
  signInAsOwner,
  stubRelay,
  missionRoutes,
  openTaskModal,
  fillTaskAndMission,
} from "./helpers.js";

test.beforeEach(async ({ page }) => {
  await resetEmulators();
  await signInAsOwner(page);
});

test("the time fields are 24-hour text inputs", async ({ page }) => {
  await openTaskModal(page);
  await expect(page.locator("#task-time-start")).toHaveAttribute("type", "text");
  await expect(page.locator("#task-time-end")).toHaveAttribute("type", "text");
});

test("a time that is not 24-hour is refused and nothing is sent", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success", mppId: "mpp-1" })));
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานเวลาผิด", { date: "10/11/2569" });
  await page.locator("#task-time-start").fill("25:00");
  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-modal")).toBeVisible();
  const message = await page.locator("#task-time-start").evaluate((el) => el.validationMessage);
  expect(message).toBe("กรอกเวลาแบบ 24 ชั่วโมง เช่น 09:00");
  expect(calls).toHaveLength(0);
});
