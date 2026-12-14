// ABOUTME: End-to-end test for the 30-minute light run: it lists MPP again but reads no unchanged detail.
// ABOUTME: Runs on an installed fake clock so the test can move time forward without waiting.
import { test, expect } from "@playwright/test";
import { importRoutes, resetEmulators, signInAsOwner, stubRelay } from "./helpers.js";

test("a light run 30 minutes later lists MPP again and reads no detail of an unchanged row", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-10T09:00:00+07:00") });
  await resetEmulators();
  await signInAsOwner(page);

  let lists = 0;
  const { calls, routes } = importRoutes();
  await stubRelay(page, { ...routes, missionList: (request) => { lists += 1; return routes.missionList(request); } });
  await page.reload();
  // The run on open must be over, or the timer's light run finds a run active and skips.
  await expect(page.locator("#sync-last")).toHaveText(/^ซิงก์ล่าสุด /);
  expect(calls.details).toBe(1);
  const listsAfterOpen = lists;

  await page.clock.fastForward("30:05");
  await expect.poll(() => lists, { timeout: 15000 }).toBeGreaterThan(listsAfterOpen);
  expect(calls.details).toBe(1);
});
