// ABOUTME: End-to-end tests that MPP rows from mpp-data.json appear read-only in the planner.
// ABOUTME: The file is fulfilled from a fixture, so no live MPP access or real names are used.
import { test, expect } from "@playwright/test";
import { resetEmulators, signInAsOwner } from "./helpers.js";

const DUMP = {
  generatedAt: "2026-11-01T00:00:00.000Z",
  year: 2570,
  apiYear: 2027,
  holidays: [{ seq: 1, holidayDate: "26/11/2569", detail: "วันหยุดทดสอบ", id: "h1" }],
  development: [
    { seq: 1, year: 2570, title: "อบรมทดสอบ", category: "อบรม", date: "12 พ.ย. 2569", id: "dv1" },
  ],
  missions: {
    mission1: [
      {
        seq: 1,
        year: 2570,
        workDate: "5 พ.ย. 2569",
        topic: "ทดสอบภารกิจ",
        conflictType: "ประเภททดสอบ",
        status: "อยู่ระหว่างดำเนินการ",
        id: "m1",
      },
    ],
  },
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await page.route("**/mpp-data.json", (route) => route.fulfill({ json: DUMP }));
  await signInAsOwner(page);
});

test("shows MPP missions, holidays and self-development on the calendar", async ({ page }) => {
  await expect(
    page.locator(".calendar .mpp-item", { hasText: "ทดสอบภารกิจ" }),
  ).toBeVisible();
  await expect(
    page.locator(".calendar .mpp-item.holiday", { hasText: "วันหยุดทดสอบ" }),
  ).toBeVisible();
  await expect(
    page.locator(".calendar .mpp-item", { hasText: "อบรมทดสอบ" }),
  ).toBeVisible();
});

test("MPP rows are read-only and do not open the task modal", async ({ page }) => {
  await page.locator(".calendar .mpp-item", { hasText: "ทดสอบภารกิจ" }).click();
  await expect(page.locator("#task-modal")).toBeHidden();
});
