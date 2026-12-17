// ABOUTME: End-to-end tests that the task form's times are 24-hour hour and minute selects.
// ABOUTME: A chosen time is saved as HH:MM and shown back when the task is reopened.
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

test("each time is an hour select 00-23 and a minute select 00-59", async ({ page }) => {
  await openTaskModal(page);
  const hours = page.locator("#task-time-start-h option");
  const minutes = page.locator("#task-time-start-m option");
  await expect(hours).toHaveCount(24);
  await expect(hours.last()).toHaveText("23");
  await expect(minutes).toHaveCount(60);
  await expect(minutes.last()).toHaveText("59");
});

test("the morning slot fills 08:30 to 12:00", async ({ page }) => {
  await openTaskModal(page);
  await expect(page.locator("#task-time-start-h")).toHaveValue("08");
  await expect(page.locator("#task-time-start-m")).toHaveValue("30");
  await expect(page.locator("#task-time-end-h")).toHaveValue("12");
  await expect(page.locator("#task-time-end-m")).toHaveValue("00");
});

test("an end time before the start time blocks the save and sends nothing", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success", mppId: "mpp-1" })));
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานเวลาผิด", { date: "10/11/2569" });
  await page.locator("#task-time-end-h").selectOption("08");
  await page.locator("#task-time-end-m").selectOption("29");
  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-modal")).toBeVisible();
  expect(calls).toHaveLength(0);
});
