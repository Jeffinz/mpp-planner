// ABOUTME: End-to-end tests for planning MPP self-development courses: create, band, edit, delete, kind switch.
// ABOUTME: The relay is stubbed, so no live MPP request or real credential is used.
import { test, expect } from "@playwright/test";
import {
  resetEmulators,
  signInAsOwner,
  stubRelay,
  missionRoutes,
  openTaskModal,
  fillTaskAndMission,
  taskDocs,
} from "./helpers.js";

const COURSE_TYPE_LABEL = "การพัฒนาตนเอง";
const PICTURE_URL = "https://mpp.example/files/devslf_pic/photo.png";
const PNG = Buffer.from("iVBORw0KGgo=", "base64");

// Relay stubs that record every course call; each handler's answer can be overridden.
function relayRoutes({
  create = () => ({ status: "success", mppId: "dev-1" }),
  edit = () => ({ status: "success" }),
  remove = () => ({ status: "success" }),
} = {}) {
  const calls = { creates: [], edits: [], deletes: [], missions: [] };
  const routes = {
    ...missionRoutes(calls.missions, () => ({ status: "success", mppId: "mission-1" })),
    developmentForm: () => ({
      status: "success",
      fields: { dev_type_id: [{ value: "1", label: "อบรม" }, { value: "2", label: "ดูงาน" }] },
      values: {},
      attachments: [],
    }),
    development: ({ body }) => {
      calls.creates.push(body);
      return create(calls.creates.length);
    },
    developmentEdit: ({ body }) => {
      calls.edits.push(body);
      return edit(calls.edits.length);
    },
    developmentDelete: ({ body }) => {
      calls.deletes.push(body);
      return remove(calls.deletes.length);
    },
  };
  return { calls, routes };
}

// Fills the course fields the task does not supply. The type must already be the course.
async function fillCourseFields(page) {
  const field = (name) => page.locator(`#task-mpp-fields [data-field="${name}"]`);
  await field("agncy").fill("สถาบันทดสอบ");
  await page.locator('#task-mpp-fields select[data-field="dev_type_id"]').selectOption("1");
  await field("location").fill("ห้องประชุมทดสอบ");
  await field("benefit").fill("ประโยชน์ทดสอบ");
  await field("spvr_name").fill("นายทดสอบ ใจดี");
  await field("spvr_pstn").fill("นักวิชาการคอมพิวเตอร์");
}

// Opens the modal and fills a course; `endDate` leaves a one-day course when omitted.
async function fillCourse(page, title, { date = "03/11/2569", endDate } = {}) {
  await openTaskModal(page);
  await page.locator("#task-date").fill(date);
  await page.locator("#task-project").fill(title);
  await page.locator("#task-mpp-type").selectOption("development");
  if (endDate) await page.locator("#task-end-date").fill(endDate);
  await fillCourseFields(page);
}

async function saveAndClose(page, statusText = "ส่งเข้า MPP แล้ว") {
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText(statusText);
  await page.locator("#btn-close-task").click();
  await expect(page.locator("#task-modal")).toBeHidden();
}

const entryNames = (call) => call.entries.map(([name]) => name);
const entryValue = (call, name) => call.entries.find(([key]) => key === name)?.[1];

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

test("the type picker offers the self-development course and shows its fields", async ({ page }) => {
  const { routes } = relayRoutes();
  await stubRelay(page, routes);
  await openTaskModal(page);
  await expect(page.locator("#task-mpp-type option", { hasText: COURSE_TYPE_LABEL })).toHaveCount(1);
  await expect(page.locator("#task-end-date-row")).toBeHidden();
  await page.locator("#task-mpp-type").selectOption("development");
  await expect(page.locator("#task-end-date-row")).toBeVisible();
  await expect(page.locator('#task-mpp-fields [data-field="agncy"]')).toBeVisible();
  // The task supplies the year, title, dates and times.
  for (const name of ["yr_bg", "dev_name", "start_date", "end_date", "time_b", "time_e"]) {
    await expect(page.locator(`#task-mpp-fields [data-field="${name}"]`)).toHaveCount(0);
  }
});

test("a one-day course sits in a slot and is sent with its dates, year and picture", async ({ page }) => {
  const { calls, routes } = relayRoutes({
    create: () => ({ status: "success", mppId: "dev-1", attachments: [PICTURE_URL] }),
  });
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรหนึ่งวัน");
  await page.locator("#task-file-pic").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: PNG });
  await saveAndClose(page);

  expect(calls.creates).toHaveLength(1);
  const [sent] = calls.creates;
  expect(entryValue(sent, "dev_name")).toBe("หลักสูตรหนึ่งวัน");
  expect(entryValue(sent, "start_date")).toBe("03/11/2569");
  expect(entryValue(sent, "end_date")).toBe("03/11/2569");
  expect(entryValue(sent, "yr_bg")).toBe("2027");
  expect(sent.files.map((file) => file.name)).toEqual(["file_pic"]);
  await expect(page.locator(".calendar .badge", { hasText: "หลักสูตรหนึ่งวัน" })).toBeVisible();
  await expect(page.locator("#course-bands button")).toHaveCount(0);

  const [doc] = await taskDocs();
  expect(doc.fields.mpp.mapValue.fields.kind.stringValue).toBe("development");
  expect(doc.fields.mpp.mapValue.fields.type).toBeUndefined();
  expect(doc.fields.endDate).toBeUndefined();
});

test("a three-day course shows as a band, not in day cells, and leaves its days open to tasks", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรสามวัน", { endDate: "05/11/2569" });
  await saveAndClose(page);

  expect(entryValue(calls.creates[0], "end_date")).toBe("05/11/2569");
  const band = page.locator("#course-bands button");
  await expect(band).toHaveCount(1);
  await expect(band).toHaveText("หลักสูตร · หลักสูตรสามวัน · 3–5 พ.ย. 2569 · ส่งเข้า MPP แล้ว");
  await expect(page.locator(".calendar .badge", { hasText: "หลักสูตรสามวัน" })).toHaveCount(0);

  // A full-day task still fits on a day under the course.
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานใต้หลักสูตร", { date: "04/11/2569" });
  await page.locator("#task-slot").selectOption("FULL_DAY");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await expect(page.locator(".calendar .badge", { hasText: "งานใต้หลักสูตร" })).toBeVisible();
});

test("a course from 30 Nov to 2 Dec shows as a band in both months", async ({ page }) => {
  const { routes } = relayRoutes();
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรข้ามเดือน", { date: "30/11/2569", endDate: "02/12/2569" });
  await saveAndClose(page);

  await expect(page.locator("#course-bands button")).toHaveText(/30 พ\.ย\. – 2 ธ\.ค\. 2569/);
  await page.locator("#btn-next").click();
  await expect(page.locator("#course-bands button")).toHaveText(/30 พ\.ย\. – 2 ธ\.ค\. 2569/);
  await page.locator("#btn-next").click();
  await expect(page.locator("#course-bands button")).toHaveCount(0);
});

test("editing the range changes the band and sends an edit to the relay", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรแก้ช่วง", { endDate: "05/11/2569" });
  await saveAndClose(page);

  await page.locator("#course-bands button").click();
  await expect(page.locator("#task-modal")).toBeVisible();
  await expect(page.locator("#task-mpp-type")).toBeDisabled();
  await expect(page.locator("#task-end-date")).toHaveValue("05/11/2569");
  await page.locator("#task-end-date").fill("06/11/2569");
  await page.getByRole("button", { name: "บันทึก" }).click();
  // The status already reads "sent" from the create, so wait for the edit call itself.
  await expect.poll(() => calls.edits.length).toBe(1);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");

  expect(calls.creates).toHaveLength(1);
  expect(calls.edits[0].id).toBe("dev-1");
  expect(entryValue(calls.edits[0], "end_date")).toBe("06/11/2569");
  await page.locator("#btn-close-task").click();
  await expect(page.locator("#course-bands button")).toHaveText(/3–6 พ\.ย\. 2569/);
});

test("shrinking a course to one day returns it to a slot and drops its end date", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรหดวัน", { endDate: "05/11/2569" });
  await saveAndClose(page);

  await page.locator("#course-bands button").click();
  await page.locator("#task-end-date").fill("03/11/2569");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect.poll(() => calls.edits.length).toBe(1);
  expect(entryValue(calls.edits[0], "end_date")).toBe("03/11/2569");
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();

  await expect(page.locator("#course-bands button")).toHaveCount(0);
  await expect(page.locator(".calendar .badge", { hasText: "หลักสูตรหดวัน" })).toBeVisible();
  const [doc] = await taskDocs();
  expect(doc.fields.endDate).toBeUndefined();
});

test("deleting a course asks with its title and dates, then deletes it in MPP first", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรลบ", { endDate: "05/11/2569" });
  await saveAndClose(page);

  await page.locator("#course-bands button").click();
  await page.locator("#btn-delete").click();
  await expect(page.locator("#confirm-msg")).toHaveText(
    'ลบหลักสูตร "หลักสูตรลบ" (3–5 พ.ย. 2569) ทั้งใน planner และใน MPP ใช่หรือไม่?',
  );
  await page.locator("#confirm-ok").click();
  await expect(page.locator("#task-modal")).toBeHidden();
  expect(calls.deletes).toEqual([{ id: "dev-1" }]);
  await expect(page.locator("#course-bands button")).toHaveCount(0);
  expect(await taskDocs()).toHaveLength(0);
});

test("a delete MPP refuses keeps the course", async ({ page }) => {
  const { calls, routes } = relayRoutes({ remove: () => ({ status: "error", message: "MPP ปฏิเสธ" }) });
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรลบไม่ผ่าน", { endDate: "05/11/2569" });
  await saveAndClose(page);

  await page.locator("#course-bands button").click();
  await page.locator("#btn-delete").click();
  await page.locator("#confirm-ok").click();
  await expect(page.locator("#toast")).toContainText("ลบใน MPP ไม่สำเร็จ งานยังอยู่ใน planner: MPP ปฏิเสธ");
  expect(calls.deletes).toHaveLength(1);
  expect(await taskDocs()).toHaveLength(1);
});

test("an end date before the start date is refused before any write", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรวันผิด", { date: "05/11/2569", endDate: "03/11/2569" });
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม");
  await expect(page.locator("#task-modal")).toBeVisible();
  expect(calls.creates).toHaveLength(0);
  expect(await taskDocs()).toHaveLength(0);
});

test("switching from a mission type to the course sends only course fields", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await openTaskModal(page);
  await page.locator("#task-date").fill("03/11/2569");
  await page.locator("#task-project").fill("เปลี่ยนเป็นหลักสูตร");
  await page.locator("#task-mpp-type").selectOption("4");
  await page.locator('#task-mpp-fields [data-field="obj_prjct"]').fill("วัตถุประสงค์ที่ต้องไม่ถูกส่ง");
  await page.locator("#task-mpp-type").selectOption("development");
  await fillCourseFields(page);
  await saveAndClose(page);

  expect(calls.missions).toHaveLength(0);
  expect(calls.creates).toHaveLength(1);
  expect(entryNames(calls.creates[0])).not.toContain("obj_prjct");
  expect(entryValue(calls.creates[0], "agncy")).toBe("สถาบันทดสอบ");
});

test("switching from the course back to a mission sends only mission fields", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await openTaskModal(page);
  await page.locator("#task-date").fill("03/11/2569");
  await page.locator("#task-project").fill("เปลี่ยนกลับเป็นภารกิจ");
  await page.locator("#task-mpp-type").selectOption("development");
  await fillCourseFields(page);
  await expect(page.locator("#task-end-date-row")).toBeVisible();
  await page.locator("#task-end-date").fill("05/11/2569");
  await page.locator("#task-mpp-type").selectOption("4");
  await expect(page.locator("#task-end-date-row")).toBeHidden();
  await fillTaskAndMission(page, "เปลี่ยนกลับเป็นภารกิจ", { date: "03/11/2569" });
  await saveAndClose(page);

  expect(calls.creates).toHaveLength(0);
  expect(calls.missions).toHaveLength(1);
  expect(entryNames(calls.missions[0])).not.toContain("agncy");
  const [doc] = await taskDocs();
  expect(doc.fields.endDate).toBeUndefined();
  expect(doc.fields.mpp.mapValue.fields.kind).toBeUndefined();
});

test("a bound course with a picture offers no picture input but still offers the certificate", async ({ page }) => {
  const { routes } = relayRoutes({
    create: () => ({ status: "success", mppId: "dev-1", attachments: [PICTURE_URL] }),
  });
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรมีรูป");
  await page.locator("#task-file-pic").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: PNG });
  await saveAndClose(page);

  await page.locator(".calendar .badge", { hasText: "หลักสูตรมีรูป" }).click();
  await expect(page.locator("#task-attachments img")).toHaveAttribute("src", PICTURE_URL);
  await expect(page.locator("#task-file-pic")).toBeHidden();
  await expect(page.locator("#task-file-cert")).toBeVisible();
  await expect(page.locator("#task-files")).toBeHidden();
});

test("a picture of the wrong type is refused before any write", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await fillCourse(page, "หลักสูตรรูปผิดชนิด");
  await page.locator("#task-file-pic").setInputFiles({ name: "anim.gif", mimeType: "image/gif", buffer: PNG });
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toContainText("ไม่ใช่ชนิดที่ MPP รับ");
  expect(calls.creates).toHaveLength(0);
  expect(await taskDocs()).toHaveLength(0);
});
