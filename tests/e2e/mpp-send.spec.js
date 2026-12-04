// ABOUTME: End-to-end tests for saving a planner task, which is also the MPP mission form.
// ABOUTME: The relay is stubbed, so no live MPP request or real credential is used.
import { test, expect } from "@playwright/test";
import { resetEmulators, signInAsOwner, stubRelay } from "./helpers.js";
import { MPP_TYPES } from "../../js/domain/mpp.js";

// Keys are MPP's own field names; the values stand in for the live relay's option list.
const FORM = {
  fields: {
    province_id: [{ value: "94", label: "ปัตตานี" }],
    type_org_id: [{ value: "1", label: "สำนักงานทดสอบ" }],
    "cnflct_axs[]": [
      { value: "TX-000001", label: "ระนาบแนวตั้ง" },
      { value: "TX-000003", label: "ระนาบผู้นำ" },
    ],
  },
};

const REFERENCES = {
  district: [{ district_id: "9401", district_name_thai: "เมืองปัตตานี" }],
  tambon: [{ tambon_id: "940101", tambon_name_thai: "สะบารัง" }],
  moo: [{ mcode: "94010101", moo_name_thai: "หมู่ที่ 1" }],
  orgs: [{ id: "11", name: "ศูนย์ทดสอบ" }],
};

const PROFILE = {
  provinceId: "94",
  districtId: "9401",
  tambonId: "940101",
  mcode: "94010101",
  supervisorName: "นายทดสอบ ใจดี",
  supervisorPstn: "นักวิชาการคอมพิวเตอร์",
  typeOrgId: "1",
  orgListId: "11",
};

const FIRESTORE = "http://127.0.0.1:4180";
const PROJECT = "demo-mpp-planner";

// Writes mppProfile/default through the emulator REST API; the app sees it in its snapshot.
async function seedProfile(fields) {
  const body = {
    fields: Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [key, { stringValue: value }]),
    ),
  };
  const res = await fetch(
    `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/mppProfile/default`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) throw new Error(`seed profile -> ${res.status} ${await res.text()}`);
}

// Reads the task documents the planner wrote, so a blocked save can be proven to write none.
async function taskDocs() {
  const res = await fetch(
    `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/tasks`,
    { headers: { Authorization: "Bearer owner" } },
  );
  if (!res.ok) throw new Error(`list tasks -> ${res.status} ${await res.text()}`);
  return (await res.json()).documents ?? [];
}

// Records every mission post and answers with `answer()`.
function routes(calls, answer) {
  return {
    form: () => FORM,
    reference: ({ url }) => REFERENCES[url.pathname.split("/").pop()] ?? [],
    missions: ({ body }) => {
      calls.push(body);
      return answer(calls.length);
    },
  };
}

async function openTaskModal(page) {
  await page.getByRole("button", { name: "เพิ่มงานใหม่" }).click();
  await expect(page.locator("#task-modal")).toBeVisible();
}

// Fills the task fields and the MPP fields a type 4 mission needs from the user.
async function fillTaskAndMission(page, project) {
  await page.locator("#task-date").fill("02/11/2569"); // a Monday
  await page.locator("#task-project").fill(project);
  await page.locator("#task-mpp-type").selectOption("4");
  await page.locator('#task-mpp-fields [data-field="obj_prjct"]').fill("วัตถุประสงค์ทดสอบ");
  await page.locator('#task-mpp-fields [data-field="msn_vlntr"]').fill("ภารกิจทดสอบ");
  await page.locator('#task-mpp-fields [data-field="rslt_act"]').fill("ผลทดสอบ");
  await page.locator('#task-mpp-fields [data-field="num_prtcpnt"]').fill("10");
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

test("(a) a new save sends the mission and marks the task sent, with no MPP checkbox", async ({ page }) => {
  const calls = [];
  await stubRelay(page, routes(calls, () => ({ status: "success", mppId: "mpp-1" })));
  await seedProfile(PROFILE);
  await openTaskModal(page);

  // The task form is the mission form: no opt-out control, no separate send step.
  await expect(page.locator("#task-mpp-enabled")).toHaveCount(0);

  // Fields filled from the task or profile are not shown in the modal.
  await expect(page.locator('#task-mpp-fields [data-field="prjct_name"]')).toHaveCount(0);
  await expect(page.locator('#task-mpp-fields [data-field="province_id"]')).toHaveCount(0);

  await fillTaskAndMission(page, "งานส่ง MPP");
  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls).toHaveLength(1);
  expect(calls[0].type).toBe(4);
  expect(Object.fromEntries(calls[0].entries)).toMatchObject({
    prjct_name: "งานส่ง MPP",
    obj_prjct: "วัตถุประสงค์ทดสอบ",
    rslt_act: "ผลทดสอบ",
    num_prtcpnt: "10",
    province_id: "94",
  });

  await page.locator("#btn-close-task").click();
  await expect(page.locator(".calendar .badge.mpp-sent", { hasText: "งานส่ง MPP" })).toBeVisible();
});

test("(b) saving without a profile is blocked and writes no task", async ({ page }) => {
  const calls = [];
  await stubRelay(page, routes(calls, () => ({ status: "success" })));
  await openTaskModal(page);

  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill("งานยังไม่มีโปรไฟล์");
  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toContainText("โปรไฟล์");
  await expect(page.locator("#toast-msg")).toContainText("โปรไฟล์");
  await expect(page.locator("#task-modal")).toBeVisible();
  expect(calls).toHaveLength(0);
  expect(await taskDocs()).toHaveLength(0);
});

test("(c) a missing required field blocks the save and writes no task", async ({ page }) => {
  const calls = [];
  await stubRelay(page, routes(calls, () => ({ status: "success" })));
  await seedProfile(PROFILE);
  await openTaskModal(page);
  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill("งานข้อมูลไม่ครบ");
  await page.locator("#task-mpp-type").selectOption("4");

  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toContainText("กรอกข้อมูลไม่ครบ");
  await expect(page.locator("#task-mpp-status")).toContainText("วัตถุประสงค์");
  await expect(page.locator("#task-mpp-status")).toContainText("จำนวนผู้เข้าร่วม");
  await expect(page.locator("#toast-msg")).toContainText("วัตถุประสงค์");
  expect(calls).toHaveLength(0);
  expect(await taskDocs()).toHaveLength(0);
});

test("(d) editing a sent task saves it without sending again", async ({ page }) => {
  const calls = [];
  await stubRelay(page, routes(calls, () => ({ status: "success", mppId: "mpp-1" })));
  await seedProfile(PROFILE);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานส่งแล้ว");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();

  await page.locator(".calendar .badge.mpp-sent", { hasText: "งานส่งแล้ว" }).click();
  await expect(page.locator("#task-mpp-type")).toHaveValue("4");
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await expect(page.locator('#task-mpp-fields [data-field="obj_prjct"]')).toHaveValue("วัตถุประสงค์ทดสอบ");

  await page.locator("#task-project").fill("งานส่งแล้ว แก้ไข");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-modal")).toBeHidden();
  expect(calls).toHaveLength(1); // edited only; no second mission
  await expect(
    page.locator(".calendar .badge.mpp-sent", { hasText: "งานส่งแล้ว แก้ไข" }),
  ).toBeVisible();
});

test("a time_out answer keeps the task and shows the relay message", async ({ page }) => {
  const calls = [];
  await stubRelay(page, routes(calls, () => ({ status: "time_out", message: "MPP ไม่ตอบกลับ" })));
  await seedProfile(PROFILE);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานหมดเวลา");

  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("MPP ไม่ตอบกลับ");
  expect(calls).toHaveLength(1);

  await page.locator("#btn-close-task").click();
  await expect(page.locator(".calendar .badge.mpp-error", { hasText: "งานหมดเวลา" })).toBeVisible();
});

test("a dup_snd answer marks the task as needing a check", async ({ page }) => {
  const calls = [];
  await stubRelay(page, routes(calls, () => ({ status: "dup_snd" })));
  await seedProfile(PROFILE);
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานอาจซ้ำ");

  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งแล้ว แต่ต้องตรวจสอบใน MPP");

  await page.locator("#btn-close-task").click();
  await expect(
    page.locator(".calendar .badge.mpp-needs-check", { hasText: "งานอาจซ้ำ" }),
  ).toBeVisible();
});

test("a type 1 mission sends every checked conflict plane", async ({ page }) => {
  const calls = [];
  await stubRelay(page, routes(calls, () => ({ status: "success", mppId: "mpp-2" })));
  await seedProfile(PROFILE);
  await openTaskModal(page);
  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill("งานวิเคราะห์พื้นที่");
  await page.locator("#task-mpp-type").selectOption("1");
  await page.locator('#task-mpp-fields [data-field="type_cnflct_id"]').fill("TF-000001");
  await page.locator('#task-mpp-fields [data-field="cnflct_decs"]').fill("ปัญหาที่พบ");
  await page.locator('#task-mpp-fields [data-field="type_cnflct_lv_id"]').fill("TL-000001");
  await page.locator('#task-mpp-fields [data-field="type_cnflct_lv_decs"]').fill("ระดับที่พบ");
  await page.locator('#task-mpp-fields [data-field="type_manage_id"]').fill("TL-000002");

  // The checkbox group replaces its text stand-in once the form options load.
  const planes = page.locator('#task-mpp-fields [data-field="cnflct_axs[]"]');
  await planes.locator('input[value="TX-000001"]').check();
  await planes.locator('input[value="TX-000003"]').check();

  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls).toHaveLength(1);
  expect(calls[0].type).toBe(1);
  expect(calls[0].entries.filter(([name]) => name === "cnflct_axs[]")).toEqual([
    ["cnflct_axs[]", "TX-000001"],
    ["cnflct_axs[]", "TX-000003"],
  ]);
  expect(Object.fromEntries(calls[0].entries)).toMatchObject({
    topic: "งานวิเคราะห์พื้นที่",
    type_cnflct_id: "TF-000001",
    cnflct_decs: "ปัญหาที่พบ",
    type_cnflct_lv_id: "TL-000001",
    type_cnflct_lv_decs: "ระดับที่พบ",
    type_manage_id: "TL-000002",
    province_id: "94",
  });
});

test("the type picker lists MPP's own mission categories", async ({ page }) => {
  await stubRelay(page, {});
  await openTaskModal(page);

  const options = page.locator("#task-mpp-type option");
  await expect(options).toHaveCount(Object.keys(MPP_TYPES).length);
  expect(await options.evaluateAll((nodes) => nodes.map((node) => [node.value, node.textContent])))
    .toEqual(Object.entries(MPP_TYPES));
});

test("mission fields stay visible but disabled, with a profile link, when no profile exists", async ({ page }) => {
  await stubRelay(page, {});
  await openTaskModal(page);

  await expect(page.locator("#task-mpp-profile-link")).toBeVisible();
  await expect(page.locator("#task-mpp-profile-link")).toHaveText("ตั้งค่าโปรไฟล์ MPP");
  await expect(page.locator("#task-mpp-type")).toBeDisabled();
  // The fields are part of the task form, so they are rendered even while locked.
  await expect(page.locator('#task-mpp-fields [data-field="obj_prjct"]')).toHaveCount(1);
  await expect(page.locator('#task-mpp-fields [data-field="obj_prjct"]')).toBeDisabled();
});
