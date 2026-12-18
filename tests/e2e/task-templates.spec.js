// ABOUTME: End-to-end tests for task templates: save one from the task form, start a new task from it, delete it.
// ABOUTME: The relay is stubbed for its option lists only; no MPP request is sent.
import { test, expect } from "@playwright/test";
import {
  resetEmulators,
  signInAsOwner,
  stubRelay,
  missionRoutes,
  openTaskModal,
  fillTaskAndMission,
  listDocs,
  seedDoc,
} from "./helpers.js";

const TYPE4 = {
  name: "อบรมชุมชนสะบารัง",
  project: "อบรมชุมชนสะบารัง",
  slot: "AFTERNOON",
  timeStart: "13:00",
  timeEnd: "16:30",
  mpp: { type: 4, values: { province_id: "94", district_id: "9401", tambon_id: "940101", mcode: "94010101", obj_prjct: "วัตถุประสงค์แม่แบบ" } },
};

const field = (page, name) => page.locator(`#task-mpp-fields [data-field="${name}"]`);

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
  await stubRelay(page, missionRoutes([], () => ({ status: "success", mppId: "mpp-1" })));
});

async function openWithTemplate(page, id) {
  await openTaskModal(page);
  await page.locator("#task-template").selectOption(id);
}

test("saving a template from a filled task stores its MPP values and no date or MPP id", async ({ page }) => {
  await openTaskModal(page);
  await fillTaskAndMission(page, "อบรมแม่แบบ");
  await page.locator("#btn-save-template").click();
  await expect(page.locator("#task-template option")).toHaveCount(2);

  await expect.poll(async () => (await listDocs("templates")).length).toBe(1);
  const [saved] = await listDocs("templates");
  expect(saved.fields.name.stringValue).toBe("อบรมแม่แบบ");
  expect(saved.fields.mpp.mapValue.fields.values.mapValue.fields.obj_prjct.stringValue).toBe("วัตถุประสงค์ทดสอบ");
  for (const key of ["date", "endDate", "mppId"]) expect(saved.fields[key]).toBeUndefined();
});

test("starting from a template fills the form and keeps the day that was opened", async ({ page }) => {
  await seedDoc("templates/t1", TYPE4);
  await openWithTemplate(page, "t1");
  await expect(page.locator("#task-project")).toHaveValue(TYPE4.project);
  await expect(page.locator("#task-slot")).toHaveValue("AFTERNOON");
  await expect(field(page, "obj_prjct")).toHaveValue("วัตถุประสงค์แม่แบบ");
  await expect(page.locator("#task-date")).toHaveValue("01/11/2569");
});

test("the template picker is hidden for an existing task, and a template saved from it has no MPP id", async ({ page }) => {
  await seedDoc("tasks/k1", {
    id: "k1", date: "2026-11-03", slot: "MORNING", project: "งานที่ผูกแล้ว", timeStart: "08:30", timeEnd: "12:00",
    mpp: { type: 4, values: TYPE4.mpp.values, mppId: "m-9", status: "sent" },
  });
  await page.reload();
  await page.locator(".calendar .badge", { hasText: "งานที่ผูกแล้ว" }).click();
  await expect(page.locator("#task-modal")).toBeVisible();
  await expect(page.locator("#template-row")).toBeHidden();
  await page.locator("#btn-save-template").click();
  await expect.poll(async () => (await listDocs("templates")).length).toBe(1);
  const [saved] = await listDocs("templates");
  expect(saved.fields.mpp.mapValue.fields.mppId).toBeUndefined();
  expect(saved.fields.mpp.mapValue.fields.status).toBeUndefined();
});

test("a saved sub-district the relay no longer lists opens empty and counts as missing", async ({ page }) => {
  await seedDoc("templates/t1", { ...TYPE4, mpp: { type: 4, values: { ...TYPE4.mpp.values, tambon_id: "999999", mcode: "99999999" } } });
  await openWithTemplate(page, "t1");
  await expect(field(page, "district_id").locator(".mpp-combo-input")).toHaveValue("เมืองปัตตานี");
  await expect(field(page, "tambon_id").locator(".mpp-combo-input")).toHaveValue("");
});

test("deleting a template asks first; Cancel keeps it and OK removes it", async ({ page }) => {
  await seedDoc("templates/t1", TYPE4);
  await openWithTemplate(page, "t1");
  await page.locator("#btn-template-delete").click();
  await page.locator("#confirm-cancel").click();
  expect(await listDocs("templates")).toHaveLength(1);
  await page.locator("#btn-template-delete").click();
  await page.locator("#confirm-ok").click();
  await expect.poll(async () => (await listDocs("templates")).length).toBe(0);
  await expect(page.locator("#task-template option")).toHaveCount(1);
});

test("changing the type after picking a template drops the old type's fields", async ({ page }) => {
  await seedDoc("templates/t1", TYPE4);
  await openWithTemplate(page, "t1");
  await expect(field(page, "obj_prjct")).toHaveValue("วัตถุประสงค์แม่แบบ");
  await page.locator("#task-mpp-type").selectOption("development");
  await expect(field(page, "obj_prjct")).toHaveCount(0);
  await page.locator("#task-mpp-type").selectOption("4");
  await expect(field(page, "obj_prjct")).toHaveValue("");
});

test("a template on a rest day does not bypass the day rules", async ({ page }) => {
  await seedDoc("templates/t1", TYPE4); // the form opens on 1 Nov 2026, a Sunday
  await openWithTemplate(page, "t1");
  await page.getByRole("button", { name: "บันทึก", exact: true }).click();
  await expect(page.locator("#toast")).toContainText("วันนี้เป็นวันหยุด");
  expect(await listDocs("tasks")).toHaveLength(0);
});

test("a course template opens the course form with no end date", async ({ page }) => {
  await seedDoc("templates/c1", {
    name: "อบรมพัฒนาตนเอง", project: "อบรมพัฒนาตนเอง", slot: "MORNING", timeStart: "08:30", timeEnd: "12:00",
    mpp: { kind: "development", values: { agncy: "หน่วยงานทดสอบ" } },
  });
  await openWithTemplate(page, "c1");
  await expect(page.locator("#task-mpp-type")).toHaveValue("development");
  await expect(page.locator("#task-end-date-row")).toBeVisible();
  await expect(page.locator("#task-end-date")).toHaveValue("");
  await expect(field(page, "agncy")).toHaveValue("หน่วยงานทดสอบ");
});

test("a template whose end time is not after its start time is not saved", async ({ page }) => {
  await openTaskModal(page);
  await page.locator("#task-project").fill("เวลาผิด");
  await page.locator("#task-time-start-h").selectOption("12");
  await page.locator("#task-time-end-h").selectOption("09");
  await page.locator("#btn-save-template").click();
  await expect(page.locator("#toast")).toContainText("เวลาจบต้องอยู่หลังเวลาเริ่ม");
  expect(await listDocs("templates")).toHaveLength(0);
});

test("a template document with no name is left out of the picker and the others still load", async ({ page }) => {
  await seedDoc("templates/bad", { project: "ไม่มีชื่อ", slot: "MORNING", timeStart: "08:30", timeEnd: "12:00", mpp: { type: 4, values: {} } });
  await seedDoc("templates/t1", TYPE4);
  await page.reload();
  await openTaskModal(page);
  await expect(page.locator("#task-template option")).toHaveText(["ไม่ใช้แม่แบบ", TYPE4.name]);
});
