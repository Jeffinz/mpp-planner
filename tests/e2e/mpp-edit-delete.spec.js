// ABOUTME: End-to-end tests for editing and deleting planner tasks bound to MPP missions.
// ABOUTME: The relay is stubbed, so no live MPP request or real credential is used.
import { test, expect } from "@playwright/test";
import {
  resetEmulators,
  signInAsOwner,
  stubRelay,
  missionRoutes,
  openTaskModal,
  fillTaskAndMission,
  fillMissionFields,
  taskDocs,
} from "./helpers.js";

const TYPE_NOTE = "ประเภทภารกิจล็อกแล้วเพราะผูกกับภารกิจใน MPP — เปลี่ยนประเภทได้ด้วยการลบแล้วสร้างใหม่";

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

// Creates a type 4 task through the form and closes the modal once the send settled.
async function createTask(page, project, statusText = "ส่งเข้า MPP แล้ว") {
  await openTaskModal(page);
  await fillTaskAndMission(page, project);
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText(statusText);
  await page.locator("#btn-close-task").click();
  await expect(page.locator("#task-modal")).toBeHidden();
}

async function reopen(page, project) {
  await page.locator(".calendar .badge", { hasText: project }).click();
  await expect(page.locator("#task-modal")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

test("the type picker is locked for a task bound to an MPP id", async ({ page }) => {
  const { routes } = relayRoutes();
  await stubRelay(page, routes);
  await createTask(page, "งานผูก id");

  await reopen(page, "งานผูก id");
  await expect(page.locator("#task-mpp-type")).toBeDisabled();
  await expect(page.locator("#task-mpp-type-note")).toBeVisible();
  await expect(page.locator("#task-mpp-type-note")).toHaveText(TYPE_NOTE);

  // A new task starts with the picker open again.
  await page.locator("#btn-close-task").click();
  await openTaskModal(page);
  await expect(page.locator("#task-mpp-type")).toBeEnabled();
  await expect(page.locator("#task-mpp-type-note")).toBeHidden();
});

test("the type picker locks during a send and stays locked once the create binds an id", async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { calls, routes } = relayRoutes({
    create: async () => {
      await gate;
      return { status: "success", mppId: "mpp-1" };
    },
  });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานล็อกหลังสร้าง");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect.poll(() => calls.creates.length).toBe(1);
  await expect(page.locator("#task-mpp-type")).toBeDisabled();

  release();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  // The modal stays open, so a second save must stay on the mission's own type.
  await expect(page.locator("#task-mpp-type")).toBeDisabled();
  await expect(page.locator("#task-mpp-type-note")).toBeVisible();
});

test("the type picker opens again when a create fails", async ({ page }) => {
  const { routes } = relayRoutes({ create: () => ({ status: "error", message: "MPP ปฏิเสธ" }) });
  await stubRelay(page, routes);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานสร้างไม่ผ่าน");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("MPP ปฏิเสธ");
  await expect(page.locator("#task-mpp-type")).toBeEnabled();
  await expect(page.locator("#task-mpp-type-note")).toBeHidden();
});

test("a round-1 task sent without an id keeps its type picker and edits locally", async ({ page }) => {
  const { calls, routes } = relayRoutes({ create: () => ({ status: "success" }) });
  await stubRelay(page, routes);
  await createTask(page, "งานรอบหนึ่ง");

  await reopen(page, "งานรอบหนึ่ง");
  await expect(page.locator("#task-mpp-type")).toBeEnabled();
  await expect(page.locator("#task-mpp-type-note")).toBeHidden();
  await page.locator("#task-project").fill("งานรอบหนึ่ง แก้ไข");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-modal")).toBeHidden();
  expect(calls.edits).toHaveLength(0);
  expect(calls.creates).toHaveLength(1);
});

test("an edit MPP cannot find marks the task missing", async ({ page }) => {
  const { calls, routes } = relayRoutes({ edit: () => ({ status: "not_found" }) });
  await stubRelay(page, routes);
  await createTask(page, "งานที่หายจาก MPP");

  await reopen(page, "งานที่หายจาก MPP");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ไม่พบภารกิจนี้ใน MPP");
  expect(calls.edits).toHaveLength(1);
  await page.locator("#btn-close-task").click();
  await expect(page.locator(".calendar .badge.mpp-missing", { hasText: "งานที่หายจาก MPP" })).toBeVisible();
});

test("an edit that fails on the network keeps the change and needs a check, and the next save retries", async ({ page }) => {
  const { calls, routes } = relayRoutes({ edit: () => ({ status: 502, body: { error: "mpp request failed" } }) });
  await stubRelay(page, routes);
  await createTask(page, "งานเน็ตล่ม");

  await reopen(page, "งานเน็ตล่ม");
  await page.locator("#task-project").fill("งานเน็ตล่ม แก้ไข");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งแล้ว แต่ต้องตรวจสอบใน MPP");
  await expect(page.locator("#task-save")).toBeEnabled();
  await page.locator("#btn-close-task").click();
  await expect(page.locator(".calendar .badge.mpp-needs-check", { hasText: "งานเน็ตล่ม แก้ไข" })).toBeVisible();

  await reopen(page, "งานเน็ตล่ม แก้ไข");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect.poll(() => calls.edits.length).toBe(2);
  expect(calls.creates).toHaveLength(1);
});

// Reads a task document's MPP map from the emulator as plain strings.
async function storedMpp(project) {
  const docs = await taskDocs();
  const task = docs.find((doc) => doc.fields.project?.stringValue === project);
  const fields = task?.fields.mpp?.mapValue.fields ?? {};
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, value.stringValue]));
}

test("an edit is stored as sending until the relay answers, so a reload asks for a check", async ({ page }) => {
  const { calls, routes } = relayRoutes({
    // The first edit never answers, as when the page closes mid-send.
    edit: (call) => (call === 1 ? new Promise(() => {}) : { status: "success" }),
  });
  await stubRelay(page, routes);
  await createTask(page, "งานค้างส่ง");

  await reopen(page, "งานค้างส่ง");
  await page.locator("#task-project").fill("งานค้างส่ง แก้ไข");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect.poll(() => calls.edits.length).toBe(1);
  await expect.poll(async () => (await storedMpp("งานค้างส่ง แก้ไข")).status).toBe("sending");

  await page.reload();
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator(".calendar .badge.mpp-needs-check", { hasText: "งานค้างส่ง แก้ไข" })).toBeVisible();
  await reopen(page, "งานค้างส่ง แก้ไข");
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งแล้ว แต่ต้องตรวจสอบใน MPP");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.edits).toHaveLength(2);
  expect(calls.creates).toHaveLength(1);
});

test("a successful edit drops the message an earlier failed edit left", async ({ page }) => {
  const { calls, routes } = relayRoutes({
    edit: (call) => (call === 1 ? { status: 502, body: { error: "mpp request failed", message: "MPP ล่ม" } } : { status: "success" }),
  });
  await stubRelay(page, routes);
  await createTask(page, "งานข้อความค้าง");

  await reopen(page, "งานข้อความค้าง");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งแล้ว แต่ต้องตรวจสอบใน MPP");
  await expect.poll(async () => (await storedMpp("งานข้อความค้าง")).message).toBeTruthy();

  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect.poll(() => calls.edits.length).toBe(2);
  await expect.poll(async () => (await storedMpp("งานข้อความค้าง")).status).toBe("sent");
  expect(await storedMpp("งานข้อความค้าง")).not.toHaveProperty("message");
});

test("an edit clears only the fields the user emptied and leaves fields never filled to MPP", async ({ page }) => {
  const { calls, routes } = relayRoutes();
  await stubRelay(page, routes);
  const field = (name) => page.locator(`#task-mpp-fields [data-field="${name}"]`);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานหน่วยงานนอก");
  // The outside agency shows othr_org; the agency list is left unpicked.
  await page.locator('#task-mpp-fields select[data-field="type_org_id"]').selectOption("TO-000002");
  await field("othr_org").fill("หน่วยงานนอก");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();

  await reopen(page, "งานหน่วยงานนอก");
  await expect(field("othr_org")).toHaveValue("หน่วยงานนอก");
  await field("othr_org").fill("");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect.poll(() => calls.edits.length).toBe(1);
  const sent = calls.edits[0].entries;
  expect(sent.filter(([name]) => name === "othr_org")).toEqual([["othr_org", ""]]);
  expect(sent.some(([name]) => name === "type_org_list_id")).toBe(false);
});

test("a reopened type 3 task shows its partner block with the saved value", async ({ page }) => {
  const { routes } = relayRoutes();
  await stubRelay(page, routes);
  const field = (name) => page.locator(`#task-mpp-fields [data-field="${name}"]`);
  await openTaskModal(page);
  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill("งานภาคีรัฐ");
  await page.locator("#task-mpp-type").selectOption("3");
  await fillMissionFields(page, { agency: false });
  await field("rslt_act").fill("ผลทดสอบ");
  await page.locator('#task-mpp-fields select[data-field="type_cprtn_id"]').selectOption("TC-000002");
  await field("obj_cprtn").fill("วัตถุประสงค์");
  await field("trgt_cprtn").fill("กลุ่มเป้าหมาย");
  await field("prtcpnt_cprtn").fill("5");
  await page.locator('#task-mpp-fields select[data-field="prtnr_id"]').selectOption("PN-000001");
  await field("pulic_sector").fill("กรมทดสอบ");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();

  await reopen(page, "งานภาคีรัฐ");
  await expect(field("type_cprtn_id")).toHaveValue("TC-000002");
  await expect(field("prtnr_id")).toHaveValue("PN-000001");
  await expect(field("pulic_sector")).toHaveValue("กรมทดสอบ");
  await expect(field("civil_society")).toHaveCount(0);
});

// Adds a delete stub to relay routes; `answer` gives each delete call's answer.
function withDelete(routes, answer) {
  const deletes = [];
  return {
    deletes,
    routes: {
      ...routes,
      delete: async ({ body }) => {
        deletes.push(body);
        return answer(deletes.length);
      },
    },
  };
}

async function askDelete(page, project) {
  await reopen(page, project);
  await page.locator("#btn-delete").click();
  await expect(page.locator("#confirm-modal")).toBeVisible();
}

test("deleting a bound task asks with its title and type, deletes in MPP, then in the planner", async ({ page }) => {
  const { routes } = relayRoutes();
  const { deletes, routes: all } = withDelete(routes, () => ({ status: "success" }));
  await stubRelay(page, all);
  await createTask(page, "งานลบ");

  await askDelete(page, "งานลบ");
  await expect(page.locator("#confirm-msg")).toHaveText(
    'ลบ "งานลบ" (สนับสนุน ศอ.บต.) ทั้งใน planner และใน MPP ใช่หรือไม่?',
  );
  await page.locator("#confirm-ok").click();
  await expect(page.locator(".calendar .badge", { hasText: "งานลบ" })).toHaveCount(0);
  expect(deletes).toEqual([{ type: 4, id: "mpp-1" }]);
  await expect.poll(async () => (await taskDocs()).length).toBe(0);
});

test("a delete MPP refuses keeps the task", async ({ page }) => {
  const { routes } = relayRoutes();
  const { deletes, routes: all } = withDelete(routes, () => ({ status: 502, body: { error: "mpp request failed" } }));
  await stubRelay(page, all);
  await createTask(page, "งานลบไม่ได้");

  await askDelete(page, "งานลบไม่ได้");
  await page.locator("#confirm-ok").click();
  await expect(page.locator("#toast-msg")).toContainText("งานยังอยู่ใน planner");
  await expect(page.locator("#toast-msg")).toContainText("mpp request failed");
  expect(deletes).toHaveLength(1);
  await expect(page.locator(".calendar .badge", { hasText: "งานลบไม่ได้" })).toBeVisible();
  expect(await taskDocs()).toHaveLength(1);
});

test("a delete of a mission MPP no longer has still removes the task", async ({ page }) => {
  const { routes } = relayRoutes();
  const { deletes, routes: all } = withDelete(routes, () => ({ status: "not_found" }));
  await stubRelay(page, all);
  await createTask(page, "งานหายแล้ว");

  await askDelete(page, "งานหายแล้ว");
  await page.locator("#confirm-ok").click();
  await expect(page.locator(".calendar .badge", { hasText: "งานหายแล้ว" })).toHaveCount(0);
  expect(deletes).toHaveLength(1);
  await expect.poll(async () => (await taskDocs()).length).toBe(0);
});

test("a needs_check task without an id warns about a possible leftover mission", async ({ page }) => {
  const { routes } = relayRoutes({ create: () => ({ status: "dup_snd" }) });
  const { deletes, routes: all } = withDelete(routes, () => ({ status: "success" }));
  await stubRelay(page, all);
  await createTask(page, "งานอาจค้าง", "ส่งแล้ว แต่ต้องตรวจสอบใน MPP");

  await askDelete(page, "งานอาจค้าง");
  await expect(page.locator("#confirm-msg")).toContainText("ให้ตรวจใน MPP เอง");
  await page.locator("#confirm-ok").click();
  await expect(page.locator(".calendar .badge", { hasText: "งานอาจค้าง" })).toHaveCount(0);
  expect(deletes).toHaveLength(0);
});

test("a second click on ยืนยัน sends one delete", async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { routes } = relayRoutes();
  const { deletes, routes: all } = withDelete(routes, async () => {
    await gate;
    return { status: "success" };
  });
  await stubRelay(page, all);
  await createTask(page, "งานกดซ้ำ");

  await askDelete(page, "งานกดซ้ำ");
  await page.locator("#confirm-ok").dblclick();
  await expect.poll(() => deletes.length).toBe(1);
  // While MPP works on the delete, the task's delete button cannot start another one.
  await expect(page.locator("#btn-delete")).toBeDisabled();
  release();
  await expect(page.locator(".calendar .badge", { hasText: "งานกดซ้ำ" })).toHaveCount(0);
  expect(deletes).toHaveLength(1);
});
