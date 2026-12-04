// ABOUTME: End-to-end tests for creating and deleting tasks through the real UI.
// ABOUTME: Runs against the Auth and Firestore emulators; see tests/e2e/helpers.js.
import { test, expect } from "@playwright/test";
import { resetEmulators, signInAsOwner, stubRelay } from "./helpers.js";

const FIRESTORE = "http://127.0.0.1:4180";

// The add-task form is the MPP mission form, so every save needs a saved MPP profile.
// Writes mppProfile/default through the emulator REST API; the app sees it in its snapshot.
async function seedProfile() {
  const profile = {
    provinceId: "94",
    districtId: "9401",
    tambonId: "940101",
    mcode: "94010101",
    supervisorName: "นายทดสอบ ใจดี",
    supervisorPstn: "นักวิชาการคอมพิวเตอร์",
    typeOrgId: "1",
    orgListId: "11",
  };
  const body = {
    fields: Object.fromEntries(
      Object.entries(profile).map(([key, value]) => [key, { stringValue: value }]),
    ),
  };
  const res = await fetch(
    `${FIRESTORE}/v1/projects/demo-mpp-planner/databases/(default)/documents/mppProfile/default`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) throw new Error(`seed profile -> ${res.status} ${await res.text()}`);
}

// Fills the task fields and the type 4 mission fields the form asks for.
async function fillTask(page, project) {
  await page.locator("#task-date").fill("02/11/2569"); // a Monday; the default 1st is a Sunday
  await page.locator("#task-project").fill(project);
  await page.locator('#task-mpp-fields [data-field="obj_prjct"]').fill("วัตถุประสงค์ทดสอบ");
  await page.locator('#task-mpp-fields [data-field="msn_vlntr"]').fill("ภารกิจทดสอบ");
  await page.locator('#task-mpp-fields [data-field="rslt_act"]').fill("ผลทดสอบ");
  await page.locator('#task-mpp-fields [data-field="num_prtcpnt"]').fill("10");
}

// Saves and closes the modal, which stays open while the mission is sent.
async function saveAndClose(page) {
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();
  await expect(page.locator("#task-modal")).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  // The calendar opens on the current month, so pin the date the tests rely on.
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
  // No live MPP request is made: the relay answers every mission as sent.
  await stubRelay(page, { missions: () => ({ status: "success" }) });
  await seedProfile();
});

test("owner adds a task and sees it on the calendar", async ({ page }) => {
  await page.getByRole("button", { name: "เพิ่มงานใหม่" }).click();
  await fillTask(page, "ตรวจงานสะพาน");
  await saveAndClose(page);
  await expect(page.locator(".calendar .badge", { hasText: "ตรวจงานสะพาน" })).toBeVisible();
});

test("owner deletes a task via custom confirm dialog", async ({ page }) => {
  await page.getByRole("button", { name: "เพิ่มงานใหม่" }).click();
  await fillTask(page, "งานที่จะลบ");
  await saveAndClose(page);
  const badge = page.locator(".calendar .badge", { hasText: "งานที่จะลบ" });
  await badge.click();
  await page.getByRole("button", { name: "ลบงานนี้" }).click();
  // Custom confirm dialog — click the in-page confirm button (not browser's confirm())
  await expect(page.locator("#confirm-modal")).toBeVisible();
  await page.getByRole("button", { name: "ยืนยัน" }).click();
  await expect(badge).toHaveCount(0);
});

test("Escape closes the task modal without saving", async ({ page }) => {
  await page.getByRole("button", { name: "เพิ่มงานใหม่" }).click();
  await expect(page.locator("#task-modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#task-modal")).toBeHidden();
});

test("pressing Cancel on confirm dialog aborts the deletion", async ({ page }) => {
  await page.getByRole("button", { name: "เพิ่มงานใหม่" }).click();
  await fillTask(page, "งานเก็บไว้");
  await saveAndClose(page);
  const badge = page.locator(".calendar .badge", { hasText: "งานเก็บไว้" });
  await badge.click();
  await page.getByRole("button", { name: "ลบงานนี้" }).click();
  await page.locator("#confirm-cancel").click(); // the task modal behind has its own ยกเลิก
  await expect(page.locator("#confirm-modal")).toBeHidden();
  await expect(badge).toBeVisible(); // task still there
});
