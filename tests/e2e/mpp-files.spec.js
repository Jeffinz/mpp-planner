// ABOUTME: End-to-end tests for the task form's "ไฟล์แนบ" section: MPP's file rules, uploads and the edit refusal.
// ABOUTME: The relay and MPP's file URLs are stubbed, so no request leaves the machine.
import { test, expect } from "@playwright/test";
import {
  resetEmulators,
  signInAsOwner,
  stubRelay,
  missionRoutes,
  fillMissionFields,
  openTaskModal,
  fillTaskAndMission,
  fillStakeholderRow,
  STAKEHOLDER_CELLS,
  taskDocs,
} from "./helpers.js";

const MPP_FILE = "https://mpp.sbpac.go.th/files/mission4/a.jpg";
const HAS_FILES = "MPP ไม่รองรับการเพิ่มหรือแทนไฟล์ของภารกิจที่มีไฟล์แล้ว";
const CREATE_ONLY = "ประเภทนี้แนบไฟล์ได้ตอนสร้างภารกิจเท่านั้น";
// A 1×1 transparent PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const png = (name) => ({ name, mimeType: "image/png", buffer: PNG });
const pdf = (name) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });

// Relay stubs that record creates and edits; `create` and `edit` give each call's answer.
function relayRoutes({ create = () => ({ status: "success", mppId: "mpp-1" }), edit = () => ({ status: "success" }) } = {}) {
  const calls = { creates: [], edits: [] };
  const routes = {
    ...missionRoutes(calls.creates, create),
    edit: ({ body }) => {
      calls.edits.push(body);
      return edit(calls.edits.length);
    },
  };
  return { calls, routes };
}

async function save(page) {
  await page.getByRole("button", { name: "บันทึก" }).click();
}

async function closeModal(page) {
  await page.locator("#btn-close-task").click();
  await expect(page.locator("#task-modal")).toBeHidden();
}

async function reopen(page, project) {
  await page.locator(".calendar .badge", { hasText: project }).click();
  await expect(page.locator("#task-modal")).toBeVisible();
}

// Fills a type 1 mission (conflict analysis) with one stakeholder row.
async function fillTypeOne(page, project) {
  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill(project);
  await page.locator("#task-mpp-type").selectOption("1");
  await fillMissionFields(page, { agency: false });
  await page.locator('#task-mpp-fields [data-field="type_cnflct_id"]').fill("TF-000001");
  await page.locator('#task-mpp-fields [data-field="cnflct_decs"]').fill("ปัญหาที่พบ");
  await page.locator('#task-mpp-fields [data-field="type_cnflct_lv_id"]').fill("TL-000001");
  await page.locator('#task-mpp-fields [data-field="type_cnflct_lv_decs"]').fill("ระดับที่พบ");
  await page.locator('#task-mpp-fields [data-field="type_manage_id"]').fill("TL-000002");
  await page.locator('#task-mpp-fields [data-field="cnflct_axs[]"] input[value="TX-000001"]').check();
  await fillStakeholderRow(page, 0, STAKEHOLDER_CELLS);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await page.route("https://mpp.sbpac.go.th/files/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await resetEmulators();
  await signInAsOwner(page);
});

test("a new type 4 task sends one chosen image as pic[] and shows it from MPP's URL", async ({ page }) => {
  const { calls, routes } = relayRoutes({ create: () => ({ status: "success", mppId: "mpp-1", attachments: [MPP_FILE] }) });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานมีรูป");
  await expect(page.locator("#task-files")).toBeVisible();
  await expect(page.locator("#task-files")).toHaveAttribute("accept", "image/*");
  await page.locator("#task-files").setInputFiles([png("รูป.png")]);
  await save(page);

  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.creates).toHaveLength(1);
  expect(calls.creates[0].files).toEqual([{ name: "pic[]", filename: "รูป.png", type: "image/png", size: PNG.length }]);
  const image = page.locator("#task-attachments a img");
  await expect(image).toHaveAttribute("src", MPP_FILE);
  await expect(page.locator("#task-attachments a")).toHaveAttribute("href", MPP_FILE);
  const stored = (await taskDocs())[0].fields.mpp.mapValue.fields.attachments.arrayValue.values;
  expect(stored).toHaveLength(1);
  expect(stored[0].mapValue.fields.url.stringValue).toBe(MPP_FILE);
  expect(stored[0].mapValue.fields.kind.stringValue).toBe("image");
});

test("a third image is refused before any request", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานสามรูป");
  await page.locator("#task-files").setInputFiles([png("1.png"), png("2.png"), png("3.png")]);
  await save(page);

  await expect(page.locator("#toast-msg")).toHaveText("แนบได้ไม่เกิน 2 ไฟล์");
  await expect(page.locator("#task-mpp-status")).toHaveText("แนบได้ไม่เกิน 2 ไฟล์");
  expect(calls.creates).toHaveLength(0);
  expect(await taskDocs()).toHaveLength(0);
});

test("a PDF is refused for type 4", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งาน PDF ผิดประเภท");
  await page.locator("#task-files").setInputFiles([pdf("แผน.pdf")]);
  await save(page);

  await expect(page.locator("#toast-msg")).toHaveText("ไฟล์ แผน.pdf ไม่ใช่ชนิดที่ MPP รับ (image/*)");
  expect(calls.creates).toHaveLength(0);
});

test("a PDF is accepted for type 1 at create", async ({ page }) => {
  const { calls, routes } = relayRoutes({ create: () => ({ status: "success", mppId: "mpp-1" }) });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTypeOne(page, "งานวิเคราะห์มีแผน");
  await expect(page.locator("#task-files")).toHaveAttribute("accept", "application/pdf");
  await page.locator("#task-files").setInputFiles([pdf("แผน.pdf")]);
  await save(page);

  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.creates[0].files.map((file) => [file.name, file.filename, file.type]))
    .toEqual([["pic[]", "แผน.pdf", "application/pdf"]]);
});

test("a bound type 4 task without files offers the input and sends the image with the edit", async ({ page }) => {
  const { calls, routes } = relayRoutes({ edit: () => ({ status: "success", attachments: [MPP_FILE] }) });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานเพิ่มรูปทีหลัง");
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.creates[0].files).toEqual([]);
  await closeModal(page);

  await reopen(page, "งานเพิ่มรูปทีหลัง");
  await expect(page.locator("#task-files")).toBeVisible();
  await page.locator("#task-files").setInputFiles([png("a.png")]);
  await save(page);

  // The status line already reads sent from the create, so wait for the edit itself.
  await expect.poll(() => calls.edits.length).toBe(1);
  await expect(page.locator("#task-files")).toBeHidden();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.edits[0].id).toBe("mpp-1");
  expect(calls.edits[0].files.map((file) => file.name)).toEqual(["pic[]"]);
  await expect(page.locator("#task-attachments img")).toHaveAttribute("src", MPP_FILE);
  await expect(page.locator("#task-files")).toBeHidden();
  await expect(page.locator("#task-files-note")).toHaveText(HAS_FILES);
});

test("a bound task with files shows them and offers no input", async ({ page }) => {
  const { calls, routes } = relayRoutes({ create: () => ({ status: "success", mppId: "mpp-1", attachments: [MPP_FILE] }) });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานมีรูปแล้ว");
  await page.locator("#task-files").setInputFiles([png("a.png")]);
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await closeModal(page);

  await reopen(page, "งานมีรูปแล้ว");
  await expect(page.locator("#task-attachments img")).toHaveAttribute("src", MPP_FILE);
  await expect(page.locator("#task-attachments img")).toHaveAttribute("alt", "a.jpg");
  await expect(page.locator("#task-files")).toBeHidden();
  await expect(page.locator("#task-files-note")).toHaveText(HAS_FILES);
  await page.locator("#task-project").fill("งานมีรูปแล้ว แก้ชื่อ");
  await save(page);

  await expect.poll(() => calls.edits.length).toBe(1);
  await expect(page.locator("#task-save")).toBeEnabled();
  expect(calls.edits[0].files).toEqual([]);
  // An edit answer without attachments keeps the ones the task holds.
  await expect(page.locator("#task-attachments img")).toHaveAttribute("src", MPP_FILE);
});

test("a bound type 1 task without files offers no input on edit", async ({ page }) => {
  const { routes } = relayRoutes();
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTypeOne(page, "งานวิเคราะห์ไม่มีแผน");
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await closeModal(page);

  await reopen(page, "งานวิเคราะห์ไม่มีแผน");
  await expect(page.locator("#task-files")).toBeHidden();
  await expect(page.locator("#task-files-note")).toHaveText(CREATE_ONLY);
});

test("a 409 keeps the edit and explains", async ({ page }) => {
  const { calls, routes } = relayRoutes({
    edit: () => ({ status: 409, body: { error: "attachment_exists", attachments: [MPP_FILE] } }),
  });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานที่ MPP มีรูป");
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await closeModal(page);

  await reopen(page, "งานที่ MPP มีรูป");
  await page.locator("#task-project").fill("งานที่ MPP มีรูป แก้ชื่อ");
  await page.locator("#task-files").setInputFiles([png("a.png")]);
  await save(page);

  await expect(page.locator("#task-mpp-status")).toHaveText(HAS_FILES);
  expect(calls.edits).toHaveLength(1);
  const doc = (await taskDocs())[0].fields;
  expect(doc.project.stringValue).toBe("งานที่ MPP มีรูป แก้ชื่อ");
  expect(doc.mpp.mapValue.fields.status.stringValue).toBe("needs_check");
  // The refusal names MPP's files, so the form shows them and stops offering an upload.
  await expect(page.locator("#task-attachments img")).toHaveAttribute("src", MPP_FILE);
  await expect(page.locator("#task-files")).toBeHidden();
  await expect(page.locator("#task-files-note")).toHaveText(HAS_FILES);
  const stored = doc.mpp.mapValue.fields.attachments.arrayValue.values;
  expect(stored.map((item) => item.mapValue.fields.url.stringValue)).toEqual([MPP_FILE]);
});

const pickedCount = (page) => page.locator("#task-files").evaluate((input) => input.files.length);

test("a failed create keeps the picked files, so saving again sends them", async ({ page }) => {
  const { calls, routes } = relayRoutes({
    create: (n) => (n === 1 ? { status: 502, body: { error: "mpp request failed" } } : { status: "success", mppId: "mpp-1" }),
  });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานส่งรูปไม่ผ่าน");
  await page.locator("#task-files").setInputFiles([png("a.png")]);
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("mpp request failed");
  await expect(page.locator("#task-files")).toBeVisible();
  expect(await pickedCount(page)).toBe(1);

  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.creates).toHaveLength(2);
  expect(calls.creates[1].files.map((file) => file.filename)).toEqual(["a.png"]);
  expect(await pickedCount(page)).toBe(0);
});

test("a reopened failed create that carried files is not sent without them unless the user says so", async ({ page }) => {
  const { calls, routes } = relayRoutes({
    create: (n) => (n === 1 ? { status: "error", message: "MPP ปฏิเสธ" } : { status: "success", mppId: "mpp-1" }),
  });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานรูปค้าง");
  await page.locator("#task-files").setInputFiles([png("a.png")]);
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("MPP ปฏิเสธ");
  await closeModal(page);

  await reopen(page, "งานรูปค้าง");
  expect(await pickedCount(page)).toBe(0);
  await expect(page.locator("#task-files-note")).toContainText("a.png");
  await save(page);
  await expect(page.locator("#task-mpp-status")).toContainText("a.png");
  expect(calls.creates).toHaveLength(1);

  await page.getByLabel("ส่งโดยไม่แนบไฟล์").check();
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.creates).toHaveLength(2);
  expect(calls.creates[1].files).toEqual([]);
});

test("re-picking the files of a reopened failed create sends them", async ({ page }) => {
  const { calls, routes } = relayRoutes({
    create: (n) => (n === 1 ? { status: "error", message: "MPP ปฏิเสธ" } : { status: "success", mppId: "mpp-1" }),
  });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานรูปเลือกใหม่");
  await page.locator("#task-files").setInputFiles([png("a.png")]);
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("MPP ปฏิเสธ");
  await closeModal(page);

  await reopen(page, "งานรูปเลือกใหม่");
  await page.locator("#task-files").setInputFiles([png("b.png")]);
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.creates[1].files.map((file) => file.filename)).toEqual(["b.png"]);
});

test("the files box hides when it offers no input, no file and no note", async ({ page }) => {
  const { routes } = relayRoutes({ create: () => ({ status: "dup_snd", message: "ส่งซ้ำ" }) });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await expect(page.locator("#task-files-box")).toBeVisible();
  await fillTaskAndMission(page, "งานรอตรวจ");
  await save(page);
  await expect(page.locator("#task-files")).toBeHidden();
  await expect(page.locator("#task-files-box")).toBeHidden();
  await closeModal(page);

  await reopen(page, "งานรอตรวจ");
  await expect(page.locator("#task-files-box")).toBeHidden();
});

test("re-saving a task whose create failed still offers files", async ({ page }) => {
  const { calls, routes } = relayRoutes({
    create: (n) => (n === 1 ? { status: "error", message: "MPP ปฏิเสธ" } : { status: "success", mppId: "mpp-1" }),
  });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานส่งซ้ำ");
  await save(page);
  await expect(page.locator("#task-mpp-status")).toHaveText("MPP ปฏิเสธ");
  await closeModal(page);

  await reopen(page, "งานส่งซ้ำ");
  await expect(page.locator("#task-files")).toBeVisible();
  await page.locator("#task-files").setInputFiles([png("a.png")]);
  await save(page);

  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.creates).toHaveLength(2);
  expect(calls.creates[1].files.map((file) => file.filename)).toEqual(["a.png"]);
});
