// ABOUTME: End-to-end tests for weekday holidays kept in step with MPP: set, cancel, status, weekends.
// ABOUTME: The relay is stubbed, so no live MPP request or real credential is used.
import { test, expect } from "@playwright/test";
import { resetEmulators, signInAsOwner, stubRelay } from "./helpers.js";

// The planner opens on November 2026; the 11th is a Wednesday, the 14th a Saturday.
const WEEKDAY = "2026-11-11";

function dayCell(page, day) {
  return page.locator(".cell").filter({ has: page.locator(".daynum", { hasText: new RegExp(`^${day}$`) }) });
}

// Relay stubs that record every holiday call; `add` and `del` give each call's answer.
function holidayRoutes({ add = () => ({ status: "success", id: "h-1=" }), del = () => ({ status: "success" }) } = {}) {
  const calls = { adds: [], deletes: [], other: [] };
  const routes = {
    holidays: ({ method, body }) => {
      if (method !== "POST") {
        calls.other.push(method);
        return { rows: [] };
      }
      calls.adds.push(body);
      return add(calls.adds.length);
    },
    holidayDelete: ({ body }) => {
      calls.deletes.push(body);
      return del(calls.deletes.length);
    },
  };
  return { calls, routes };
}

async function openHolidayList(page) {
  await page.locator("#btn-holidays").click();
  await expect(page.locator("#holiday-modal")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

test("setting a weekday holiday adds it to MPP and stores its id", async ({ page }) => {
  const { calls, routes } = holidayRoutes();
  await stubRelay(page, routes);
  await dayCell(page, 11).locator(".daynum").click();
  await expect(dayCell(page, 11)).toHaveClass(/rest/);
  await expect.poll(() => calls.adds).toEqual([{ date: WEEKDAY, detail: "วันหยุด" }]);
  await openHolidayList(page);
  await expect(page.locator(".hol-row", { hasText: "11 พฤศจิกายน 2569" })).toContainText("อยู่ใน MPP แล้ว");
});

test("an id MPP cannot find leaves the holiday set and needing a check", async ({ page }) => {
  const message = "เพิ่มใน MPP แล้วแต่หา id ไม่ได้ (none)";
  const { routes } = holidayRoutes({ add: () => ({ status: "needs_check", message }) });
  await stubRelay(page, routes);
  await dayCell(page, 11).locator(".daynum").click();
  await expect(dayCell(page, 11)).toHaveClass(/rest/);
  await openHolidayList(page);
  await expect(page.locator(".hol-row", { hasText: "11 พฤศจิกายน 2569" })).toContainText(message);
});

test("a relay failure leaves the holiday set with an error status", async ({ page }) => {
  const { routes } = holidayRoutes({ add: () => ({ status: 502, body: { error: "mpp request failed" } }) });
  await stubRelay(page, routes);
  await dayCell(page, 11).locator(".daynum").click();
  await expect(dayCell(page, 11)).toHaveClass(/rest/);
  await openHolidayList(page);
  await expect(page.locator(".hol-row", { hasText: "11 พฤศจิกายน 2569" })).toContainText("ส่งเข้า MPP ไม่สำเร็จ");
});

test("cancelling asks, deletes in MPP, then in the planner", async ({ page }) => {
  const { calls, routes } = holidayRoutes();
  await stubRelay(page, routes);
  await dayCell(page, 11).locator(".daynum").click();
  await expect.poll(() => calls.adds.length).toBe(1);
  await openHolidayList(page);
  await expect(page.locator(".hol-row")).toContainText("อยู่ใน MPP แล้ว"); // the id is stored
  await page.locator("#holiday-close").click();

  await dayCell(page, 11).locator(".daynum").click();
  await expect(page.locator("#confirm-msg")).toHaveText("ยกเลิกวันหยุด 11 พฤศจิกายน 2569 ทั้งใน planner และใน MPP ใช่หรือไม่?");
  await page.locator("#confirm-ok").click();
  await expect(dayCell(page, 11)).not.toHaveClass(/rest/);
  expect(calls.deletes).toEqual([{ id: "h-1=" }]);
});

test("a failed MPP delete keeps the holiday", async ({ page }) => {
  const { calls, routes } = holidayRoutes({ del: () => ({ status: 502, body: { error: "mpp request failed" } }) });
  await stubRelay(page, routes);
  await dayCell(page, 11).locator(".daynum").click();
  await expect.poll(() => calls.adds.length).toBe(1);
  await openHolidayList(page);
  await expect(page.locator(".hol-row")).toContainText("อยู่ใน MPP แล้ว");
  await page.locator("#holiday-close").click();

  await dayCell(page, 11).locator(".daynum").click();
  await page.locator("#confirm-ok").click();
  await expect(page.locator("#toast-msg")).toContainText("ลบวันหยุดใน MPP ไม่สำเร็จ วันหยุดยังอยู่");
  await expect(dayCell(page, 11)).toHaveClass(/rest/);
  await openHolidayList(page);
  await expect(page.locator(".hol-row")).toContainText("อยู่ใน MPP แล้ว"); // still sent
});

test("a holiday without an MPP id is cancelled in the planner with a warning to check MPP", async ({ page }) => {
  const { calls, routes } = holidayRoutes({ add: () => ({ status: "needs_check", message: "ตรวจเอง" }) });
  await stubRelay(page, routes);
  await dayCell(page, 11).locator(".daynum").click();
  await expect.poll(() => calls.adds.length).toBe(1);
  await openHolidayList(page);
  await expect(page.locator(".hol-row")).toContainText("ตรวจเอง");
  await page.locator("#holiday-close").click();

  await dayCell(page, 11).locator(".daynum").click();
  await expect(page.locator("#confirm-msg")).toContainText("ไม่มี id ของวันนี้ใน MPP ให้ตรวจและลบใน MPP เอง");
  await page.locator("#confirm-ok").click();
  await expect(dayCell(page, 11)).not.toHaveClass(/rest/);
  expect(calls.deletes).toEqual([]);
});

test("a weekend working-day toggle never calls the relay", async ({ page }) => {
  const { calls, routes } = holidayRoutes();
  await stubRelay(page, routes);
  await expect(dayCell(page, 14)).toHaveClass(/rest/);
  await dayCell(page, 14).locator(".daynum").click(); // Saturday becomes a working day
  await expect(dayCell(page, 14)).not.toHaveClass(/rest/);
  await dayCell(page, 14).locator(".daynum").click(); // and a rest day again
  await expect(dayCell(page, 14)).toHaveClass(/rest/);
  expect(calls).toEqual({ adds: [], deletes: [], other: [] });
});
