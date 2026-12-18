// ABOUTME: End-to-end tests for the planner page shell: month hero, day panel, sidebar rail, festive backdrop.
// ABOUTME: Tasks are written straight into the emulator; no MPP relay is involved.
import { test, expect } from "@playwright/test";
import { resetEmulators, seedDoc, signInAsOwner } from "./helpers.js";

const task = (id, date, slot, project, timeStart, timeEnd) => ({ id, date, slot, project, timeStart, timeEnd });

function dayCell(page, day) {
  return page.locator(".cell").filter({ has: page.locator(".daynum", { hasText: new RegExp(`^${day}$`) }) });
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await seedDoc("tasks/t1", task("t1", "2026-11-11", "MORNING", "ประชุมเช้า", "08:30", "12:00"));
  await seedDoc("tasks/t2", task("t2", "2026-11-11", "AFTERNOON", "ลงพื้นที่บ่าย", "13:00", "16:30"));
  await seedDoc("tasks/t3", task("t3", "2026-11-12", "MORNING", "งานเช้าอย่างเดียว", "08:30", "12:00"));
  await signInAsOwner(page);
});

test("the hero counts full days and days that can still take work", async ({ page }) => {
  // November 2026 has 21 working days; the 11th is full (morning and afternoon), the 12th is half.
  await expect(page.locator(".hero-n").first()).toContainText("1");
  await expect(page.locator(".hero-n").first()).toContainText("วันเต็มแล้ว");
  await expect(page.locator(".hero-free b")).toHaveText("20");
  await expect(page.locator(".hero-seg.full")).toHaveCount(1);
  await expect(page.locator(".hero-seg.half")).toHaveCount(1);
});

test("selecting a day opens the day panel; Escape closes it", async ({ page }) => {
  await expect(page.locator("#day-panel")).toBeHidden();
  await dayCell(page, 11).locator(".daynum").click();
  await expect(page.locator("#day-panel")).toBeVisible();
  await expect(page.locator("#day-panel")).toContainText("ประชุมเช้า");
  await expect(page.locator("#day-panel")).toContainText("ลงพื้นที่บ่าย");
  await expect(dayCell(page, 11)).toHaveClass(/selected/);
  await page.keyboard.press("Escape");
  await expect(page.locator("#day-panel")).toBeHidden();
});

test("a task card in the panel opens the task, and add opens a new one on that day", async ({ page }) => {
  await dayCell(page, 12).locator(".daynum").click();
  await page.locator(".panel-card", { hasText: "งานเช้าอย่างเดียว" }).click();
  await expect(page.locator("#task-modal")).toBeVisible();
  await expect(page.locator("#task-project")).toHaveValue("งานเช้าอย่างเดียว");
  await page.locator("#btn-close-task").click();
  await page.getByRole("button", { name: "+ เพิ่มงานช่วงบ่าย" }).click();
  await expect(page.locator("#task-date")).toHaveValue("12/11/2569");
});

test("the sidebar collapses to a rail with [ and remembers it after a reload", async ({ page }) => {
  await expect(page.locator("#shell")).not.toHaveClass(/rail/);
  await page.keyboard.press("[");
  await expect(page.locator("#shell")).toHaveClass(/rail/);
  await page.reload();
  await expect(page.locator("#shell")).toHaveClass(/rail/);
  await page.locator("#side-toggle").click();
  await expect(page.locator("#shell")).not.toHaveClass(/rail/);
});

test("below 900 px the sidebar starts as a rail until the owner expands it", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 900 });
  await page.reload();
  await expect(page.locator("#shell")).toHaveClass(/rail/);
  await page.locator("#side-toggle").click();
  await expect(page.locator("#shell")).not.toHaveClass(/rail/);
  await page.reload();
  await expect(page.locator("#shell")).not.toHaveClass(/rail/);
});

test("the festive backdrop shows only in December and January", async ({ page }) => {
  await expect(page.locator(".stage")).not.toHaveClass(/fest/);
  await page.locator("#select-month").selectOption("11");
  await expect(page.locator(".stage")).toHaveClass(/fest/);
  await page.locator("#select-month").selectOption("0");
  await expect(page.locator(".stage")).toHaveClass(/fest/);
  await page.locator("#select-month").selectOption("1");
  await expect(page.locator(".stage")).not.toHaveClass(/fest/);
});

test("the type filter dims other tasks instead of hiding them; the unsent filter dims sent ones", async ({ page }) => {
  await seedDoc("tasks/t4", { ...task("t4", "2026-11-13", "MORNING", "ส่งแล้ว", "08:30", "12:00"), mpp: { type: 2, status: "sent" } });
  await seedDoc("tasks/t5", { ...task("t5", "2026-11-13", "AFTERNOON", "งานประเภทสาม", "13:00", "16:30"), mpp: { type: 3, status: "error" } });
  await page.reload();
  const sentBadge = page.locator(".calendar .badge", { hasText: "ส่งแล้ว" });
  const threeBadge = page.locator(".calendar .badge", { hasText: "งานประเภทสาม" });
  await expect(sentBadge).not.toHaveClass(/dim/);
  await page.locator(".filter-row", { hasText: "ประสานความร่วมมือ" }).click();
  await expect(threeBadge).not.toHaveClass(/dim/);
  await expect(sentBadge).toHaveClass(/dim/);
  await expect(page.locator(".calendar .badge")).toHaveCount(5);
  await page.locator(".filter-row", { hasText: "ประสานความร่วมมือ" }).click();
  await page.locator(".unsent-row").click();
  await expect(sentBadge).toHaveClass(/dim/);
  await expect(threeBadge).not.toHaveClass(/dim/);
});

test("keyboard focus stays on the day number after the day is selected and closed", async ({ page }) => {
  const number = dayCell(page, 11).locator(".daynum");
  await number.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#day-panel")).toBeVisible();
  await expect(number).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#day-panel")).toBeHidden();
  await expect(number).toBeFocused();
});
