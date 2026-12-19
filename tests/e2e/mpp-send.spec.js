// ABOUTME: End-to-end tests for saving a planner task, which is also the MPP mission form.
// ABOUTME: The relay is stubbed, so no live MPP request or real credential is used.
import { test, expect } from "@playwright/test";
import {
  resetEmulators,
  signInAsOwner,
  stubRelay,
  missionRoutes,
  fillMissionFields,
  pickMissionOption,
  taskDocs,
  openTaskModal,
  fillTaskAndMission,
  REFERENCE_ROWS,
  FORM_OPTIONS,
  fillStakeholderRow,
  STAKEHOLDER_CELLS,
} from "./helpers.js";
import { MPP_TYPES } from "../../js/domain/mpp.js";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

test("(a) a new save sends the whole type 4 mission and marks the task sent", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success", mppId: "mpp-1" })));
  await openTaskModal(page);

  // The task form is the mission form: no opt-out control, no separate send step.
  await expect(page.locator("#task-mpp-enabled")).toHaveCount(0);

  // The title still comes from the task's own text, while the place and sign-off controls
  // are part of the form and accept input.
  await expect(page.locator('#task-mpp-fields [data-field="prjct_name"]')).toHaveCount(0);
  await expect(page.locator('#task-mpp-fields [data-field="spvr_name"]')).toBeEnabled();

  await fillTaskAndMission(page, "งานส่ง MPP");
  // MPP asks for the outside agency's name once the external agency type is chosen.
  await page.locator('#task-mpp-fields select[data-field="type_org_id"]').selectOption("TO-000002");
  await pickMissionOption(page, "type_org_list_id", "11");
  await page.locator('#task-mpp-fields [data-field="othr_org"]').fill("อบต.สะบารัง");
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
    district_id: "9401",
    tambon_id: "940101",
    mcode: "94010101",
    spvr_name: "นายทดสอบ ใจดี",
    spvr_pstn: "นักวิชาการคอมพิวเตอร์",
    type_org_id: "TO-000002",
    type_org_list_id: "11",
    othr_org: "อบต.สะบารัง",
  });

  await page.locator("#btn-close-task").click();
  await expect(page.locator(".calendar .badge.mpp-sent", { hasText: "งานส่ง MPP" })).toBeVisible();
});

test("(b) a missing required field blocks the save and writes no task", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success" })));
  await openTaskModal(page);
  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill("งานข้อมูลไม่ครบ");
  await page.locator("#task-mpp-type").selectOption("4");
  await fillMissionFields(page);

  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toContainText("กรอกข้อมูลไม่ครบ");
  await expect(page.locator("#task-mpp-status")).toContainText("วัตถุประสงค์");
  await expect(page.locator("#task-mpp-status")).toContainText("จำนวนผู้เข้าร่วม");
  await expect(page.locator("#toast-msg")).toContainText("วัตถุประสงค์");
  expect(calls).toHaveLength(0);
  expect(await taskDocs()).toHaveLength(0);
});

test("(c) editing a sent task sends one edit, never a second create", async ({ page }) => {
  const calls = [];
  const edits = [];
  await stubRelay(page, {
    ...missionRoutes(calls, () => ({ status: "success", mppId: "mpp-1" })),
    edit: ({ body }) => {
      edits.push(body);
      return { status: "success" };
    },
  });
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานส่งแล้ว");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();

  await page.locator(".calendar .badge.mpp-sent", { hasText: "งานส่งแล้ว" }).click();
  await expect(page.locator("#task-mpp-type")).toHaveValue("4");
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await expect(page.locator('#task-mpp-fields [data-field="obj_prjct"]')).toHaveValue("วัตถุประสงค์ทดสอบ");
  // The task's own place and sign-off values come back, not values from any other task.
  // The searchable boxes keep the code as their value and show the chosen name.
  await expect(page.locator('#task-mpp-fields [data-field="province_id"]')).toHaveJSProperty("value", "94");
  await expect(page.locator('#task-mpp-fields [data-field="province_id"] .mpp-combo-input'))
    .toHaveValue("ปัตตานี");
  await expect(page.locator('#task-mpp-fields [data-field="district_id"]')).toHaveJSProperty("value", "9401");
  await expect(page.locator('#task-mpp-fields [data-field="spvr_name"]')).toHaveValue("นายทดสอบ ใจดี");

  await page.locator("#task-project").fill("งานส่งแล้ว แก้ไข");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect.poll(() => edits.length).toBe(1);
  await expect(page.locator("#task-save")).toBeEnabled();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls).toHaveLength(1); // edited only; no second mission
  expect(edits[0].id).toBe("mpp-1");
  expect(edits[0].type).toBe(4);
  expect(Object.fromEntries(edits[0].entries).prjct_name).toBe("งานส่งแล้ว แก้ไข");
  await page.locator("#btn-close-task").click();
  await expect(
    page.locator(".calendar .badge.mpp-sent", { hasText: "งานส่งแล้ว แก้ไข" }),
  ).toBeVisible();
});

test("a time_out answer keeps the task and shows the relay message", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "time_out", message: "MPP ไม่ตอบกลับ" })));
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
  await stubRelay(page, missionRoutes(calls, () => ({ status: "dup_snd" })));
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานอาจซ้ำ");

  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งแล้ว แต่ต้องตรวจสอบใน MPP");

  await page.locator("#btn-close-task").click();
  await expect(
    page.locator(".calendar .badge.mpp-needs-check", { hasText: "งานอาจซ้ำ" }),
  ).toBeVisible();
});

test("an unconfirmed relay answer is stored as needs_check with its message", async ({ page }) => {
  const calls = [];
  const message = "MPP add post returned a non-JSON response; the result is unconfirmed";
  await stubRelay(page, missionRoutes(calls, () => ({ status: "needs_check", message })));
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานผลไม่ชัดเจน");

  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งแล้ว แต่ต้องตรวจสอบใน MPP");

  const [task] = await taskDocs();
  const mpp = task.fields.mpp.mapValue.fields;
  expect(mpp.status.stringValue).toBe("needs_check");
  expect(mpp.message.stringValue).toBe(message);
  expect(calls).toHaveLength(1);

  await page.locator("#btn-close-task").click();
  await expect(
    page.locator(".calendar .badge.mpp-needs-check", { hasText: "งานผลไม่ชัดเจน" }),
  ).toBeVisible();
});

test("deleting a task while its mission is in flight does not resurrect it", async ({ page }) => {
  const calls = [];
  let releaseSend;
  const sendGate = new Promise((resolve) => { releaseSend = resolve; });
  await stubRelay(page, {
    ...missionRoutes(calls, () => ({ status: "time_out", message: "MPP ไม่ตอบกลับ" })),
    missions: async ({ body }) => {
      calls.push(body);
      // The first send fails, so the task can be edited and sent again; the second send
      // waits here so the test can delete the task while it is in flight.
      if (calls.length === 1) return { status: "time_out", message: "MPP ไม่ตอบกลับ" };
      await sendGate;
      return { status: "success", mppId: "mpp-1" };
    },
  });
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานลบระหว่างส่ง");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("MPP ไม่ตอบกลับ");
  await page.locator("#btn-close-task").click();

  // Reopen the failed task and save again: this send is the one deleted mid-flight.
  await page.locator(".calendar .badge.mpp-error", { hasText: "งานลบระหว่างส่ง" }).click();
  await expect(page.locator("#task-modal")).toBeVisible();
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect.poll(() => calls.length).toBe(2);

  await page.locator("#btn-delete").click();
  await page.locator("#confirm-ok").click();
  await expect.poll(async () => (await taskDocs()).length).toBe(0);

  releaseSend();
  // The answer arrives after the delete, so the status write must not recreate the task.
  await expect(page.locator("#task-save")).toBeEnabled();
  expect(await taskDocs()).toHaveLength(0);
});

test("a type 1 mission sends every checked conflict plane", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success", mppId: "mpp-2" })));
  await openTaskModal(page);
  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill("งานวิเคราะห์พื้นที่");
  await page.locator("#task-mpp-type").selectOption("1");
  await fillMissionFields(page, { agency: false });
  await page.locator('#task-mpp-fields [data-field="type_cnflct_id"]').fill("TF-000001");
  await page.locator('#task-mpp-fields [data-field="cnflct_decs"]').fill("ปัญหาที่พบ");
  await page.locator('#task-mpp-fields [data-field="type_cnflct_lv_id"]').fill("TL-000001");
  await page.locator('#task-mpp-fields [data-field="type_cnflct_lv_decs"]').fill("ระดับที่พบ");
  await page.locator('#task-mpp-fields [data-field="type_manage_id"]').fill("TL-000002");

  // The checkbox group replaces its text stand-in once the form options load.
  const planes = page.locator('#task-mpp-fields [data-field="cnflct_axs[]"]');
  await planes.locator('input[value="TX-000001"]').check();
  await planes.locator('input[value="TX-000003"]').check();
  await fillStakeholderRow(page, 0, STAKEHOLDER_CELLS);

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
    spvr_name: "นายทดสอบ ใจดี",
  });
});

test("the type picker lists MPP's own mission categories, then the self-development course", async ({ page }) => {
  await stubRelay(page, {});
  await openTaskModal(page);

  const options = page.locator("#task-mpp-type option");
  await expect(options).toHaveCount(Object.keys(MPP_TYPES).length + 1);
  expect(await options.evaluateAll((nodes) => nodes.map((node) => [node.value, node.textContent])))
    .toEqual([...Object.entries(MPP_TYPES), ["development", "การพัฒนาตนเอง"]]);
});

test("mission text fields accept typing as soon as the form opens", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success" })));
  await openTaskModal(page);

  // The missing-profile bug disabled every mission control, so nothing could be typed.
  const supervisor = page.locator('#task-mpp-fields [data-field="spvr_name"]');
  await expect(supervisor).toBeEnabled();
  await supervisor.fill("นายทดสอบ พิมพ์ได้");
  await expect(supervisor).toHaveValue("นายทดสอบ พิมพ์ได้");
  await expect(page.locator("#task-mpp-type")).toBeEnabled();
});

test("village and agency lists show MPP's own names, not codes", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success" })));
  await openTaskModal(page);
  await fillMissionFields(page);

  // get_moo carries mcode/mno/mname and get_org_list carries type_org_list_id/_name;
  // a generic key lookup printed the numeric code instead of the village name.
  const optionsOf = (name) => page.locator(`#task-mpp-fields [data-field="${name}"] li`);
  // MPP sends villages unordered (the stub answers ม.10 before ม.1); the list must read
  // ม.1, ม.2, ... so the numbering is usable.
  await page.locator('#task-mpp-fields [data-field="mcode"] .mpp-combo-input').click();
  await expect(optionsOf("mcode")).toHaveText(["ม. 1 บ้านสะบารัง", "ม. 10 บ้านทุ่ง"]);
  await page.keyboard.press("Escape");

  await page.locator('#task-mpp-fields [data-field="type_org_list_id"] .mpp-combo-input').click();
  await expect(optionsOf("type_org_list_id")).toHaveText(["ศูนย์ทดสอบ"]);
  await page.keyboard.press("Escape");
});

test("the tambon list offers tambon codes, not the district code every row also carries", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success" })));
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานตำบล");

  const tambon = page.locator('#task-mpp-fields [data-field="tambon_id"]');
  await tambon.locator(".mpp-combo-input").click();
  await expect(tambon.locator("li")).toHaveCount(1);
  await expect(tambon.locator("li")).toHaveAttribute("data-value", "940101");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(Object.fromEntries(calls[0].entries)).toMatchObject({
    tambon_id: "940101",
    mcode: "94010101",
  });
});

test("the outside agency name appears only for the external agency type", async ({ page }) => {
  await stubRelay(page, missionRoutes([], () => ({ status: "success" })));
  await openTaskModal(page);
  await page.locator("#task-mpp-type").selectOption("4");
  await fillMissionFields(page);

  // The internal agency type has no outside agency name.
  await expect(page.locator('#task-mpp-fields [data-field="othr_org"]')).toHaveCount(0);

  await page.locator('#task-mpp-fields select[data-field="type_org_id"]').selectOption("TO-000002");
  const outside = page.locator('#task-mpp-fields [data-field="othr_org"]');
  await expect(outside).toBeVisible();
  await outside.fill("อบต.สะบารัง");
  await expect(outside).toHaveValue("อบต.สะบารัง");

  // Choosing another agency type takes the field away again.
  await page.locator('#task-mpp-fields select[data-field="type_org_id"]').selectOption("1");
  await expect(page.locator('#task-mpp-fields [data-field="othr_org"]')).toHaveCount(0);
});

test("type 3 shows the partner block of the partner picked and requires it", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success" })));
  await openTaskModal(page);
  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill("ประสานภาคี");
  await page.locator("#task-mpp-type").selectOption("3");
  await fillMissionFields(page, { agency: false });
  await page.locator('#task-mpp-fields [data-field="rslt_act"]').fill("ผลทดสอบ");
  const block = (name) => page.locator(`#task-mpp-fields [data-field="${name}"]`);
  const partner = page.locator('#task-mpp-fields select[data-field="prtnr_id"]');
  await page.locator('#task-mpp-fields select[data-field="type_cprtn_id"]').selectOption("TC-000002");
  await block("obj_cprtn").fill("วัตถุประสงค์");
  await block("trgt_cprtn").fill("กลุ่มเป้าหมาย");
  await block("prtcpnt_cprtn").fill("5");

  for (const name of ["pulic_sector", "civil_society", "prtnr_othr"]) await expect(block(name)).toHaveCount(0);
  await partner.selectOption("PN-000001");
  await expect(block("pulic_sector")).toBeVisible();
  await expect(block("civil_society")).toHaveCount(0);
  await partner.selectOption("PN-000002");
  await expect(block("civil_society")).toBeVisible();
  await expect(block("pulic_sector")).toHaveCount(0);
  await partner.selectOption("PN-000003");
  for (const name of ["pulic_sector", "civil_society", "prtnr_othr"]) await expect(block(name)).toHaveCount(0);

  // The public sector asks for its name: an empty block stops the save.
  await partner.selectOption("PN-000001");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toContainText("ภาครัฐ");
  expect(calls).toHaveLength(0);
});

test("type 3 shows the block of the cooperation type picked, in MPP's order", async ({ page }) => {
  await stubRelay(page, missionRoutes([], () => ({ status: "success" })));
  await openTaskModal(page);
  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill("ประสานภาคี");
  await page.locator("#task-mpp-type").selectOption("3");
  const block = (name) => page.locator(`#task-mpp-fields [data-field="${name}"]`);
  const kind = page.locator('#task-mpp-fields select[data-field="type_cprtn_id"]');
  const space = ["obj_space", "trgt_space", "prtcpnt_space"];
  const cooperation = ["obj_cprtn", "prtnr_id", "trgt_cprtn", "prtcpnt_cprtn"];

  for (const name of [...space, ...cooperation]) await expect(block(name)).toHaveCount(0);
  await kind.selectOption("TC-000001");
  for (const name of space) await expect(block(name)).toBeVisible();
  for (const name of cooperation) await expect(block(name)).toHaveCount(0);
  await kind.selectOption("TC-000002");
  for (const name of cooperation) await expect(block(name)).toBeVisible();
  for (const name of space) await expect(block(name)).toHaveCount(0);

  // The partner list arrives with the block, and the blocks keep MPP's order.
  await expect(block("prtnr_id").locator("option")).toHaveCount(5);
  const order = await page.locator("#task-mpp-fields [data-field]").evaluateAll(
    (nodes) => nodes.map((node) => node.dataset.field));
  expect(order.filter((name) => cooperation.includes(name))).toEqual(cooperation);
  expect(order.indexOf("type_cprtn_id")).toBeLessThan(order.indexOf("obj_cprtn"));
  expect(order.indexOf("trgt_cprtn")).toBeLessThan(order.indexOf("rslt_act"));
});

test("province and village lists filter as you type", async ({ page }) => {
  await stubRelay(page, missionRoutes([], () => ({ status: "success" })));
  await openTaskModal(page);
  await fillMissionFields(page);

  const input = (name) => page.locator(`#task-mpp-fields [data-field="${name}"] .mpp-combo-input`);
  const optionsOf = (name) => page.locator(`#task-mpp-fields [data-field="${name}"] li`);

  // Typing happens inside the same control that shows the chosen name.
  await input("province_id").fill("กรุง");
  await expect(optionsOf("province_id")).toHaveText(["กรุงเทพมหานคร"]);

  await input("mcode").fill("ทุ่ง");
  await expect(optionsOf("mcode")).toHaveText(["ม. 10 บ้านทุ่ง"]);

  // Clearing the box brings the whole list back.
  await input("mcode").fill("");
  await expect(optionsOf("mcode")).toHaveText(["ม. 1 บ้านสะบารัง", "ม. 10 บ้านทุ่ง"]);
});

// MPP dropped a live mission's tambon and village because the form sent codes from the
// previous district: the old lists stayed on screen, and an old code stayed chosen behind
// an empty box after the new answer arrived.
test("changing the district clears the tambon and village before the new lists arrive", async ({ page }) => {
  let releaseTambon;
  const tambonGate = new Promise((resolve) => { releaseTambon = resolve; });
  let tambonLoads = 0;
  await stubRelay(page, {
    ...missionRoutes([], () => ({ status: "success" })),
    reference: async ({ url }) => {
      const kind = url.pathname.split("/").pop();
      const id = url.searchParams.get("id");
      if (kind === "district") {
        return [
          { district_id: "9401", district_name_thai: "เมืองปัตตานี" },
          { district_id: "9402", district_name_thai: "ยะรัง" },
        ];
      }
      if (kind === "tambon") {
        tambonLoads += 1;
        if (tambonLoads === 2) {
          await tambonGate;
          return [{ tambon_id: "940201", tambon_name_thai: "ยะรัง" }];
        }
        return [{ tambon_id: "940101", tambon_name_thai: "สะบารัง" }];
      }
      if (kind === "moo") {
        return id === "940201"
          ? [{ mcode: "94020101", mno: "1", mname: "บ้านยะรัง", tcode: "940201" }]
          : [{ mcode: "94010101", mno: "1", mname: "บ้านสะบารัง", tcode: "940101" }];
      }
      return [];
    },
  });
  await openTaskModal(page);
  const field = (name) => page.locator(`#task-mpp-fields [data-field="${name}"]`);
  await pickMissionOption(page, "province_id", "94");
  await pickMissionOption(page, "district_id", "9401");
  await pickMissionOption(page, "tambon_id", "940101");
  await pickMissionOption(page, "mcode", "94010101");

  await pickMissionOption(page, "district_id", "9402");

  // The new district's tambon list is still loading. The old tambon must already be gone:
  // left chosen, it would be sent to MPP, which drops a value from another district.
  await expect(field("tambon_id")).toHaveJSProperty("value", "");
  await field("tambon_id").locator(".mpp-combo-input").click();
  await expect(field("tambon_id").locator("li")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(field("mcode")).toHaveJSProperty("value", "");

  releaseTambon();
  await field("tambon_id").locator(".mpp-combo-input").click();
  await expect(field("tambon_id").locator("li")).toHaveText(["ยะรัง"]);
  await expect(field("tambon_id")).toHaveJSProperty("value", "");
});

test("a stored place value MPP no longer lists is cleared, not carried", async ({ page }) => {
  let tambonLoads = 0;
  await stubRelay(page, {
    ...missionRoutes([], () => ({ status: "success", mppId: "mpp-1" })),
    reference: ({ url }) => {
      const kind = url.pathname.split("/").pop();
      if (kind === "district") return REFERENCE_ROWS.district;
      if (kind === "tambon") {
        tambonLoads += 1;
        // The reopened task still stores 940101, but MPP now answers with another tambon.
        return tambonLoads === 1
          ? REFERENCE_ROWS.tambon
          : [{ tambon_id: "940102", tambon_name_thai: "บานา" }];
      }
      return REFERENCE_ROWS[kind] ?? [];
    },
  });
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานแก้ไขตำบล");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();

  await page.locator(".calendar .badge.mpp-sent", { hasText: "งานแก้ไขตำบล" }).click();
  const tambon = page.locator('#task-mpp-fields [data-field="tambon_id"]');
  await tambon.locator(".mpp-combo-input").click();
  await expect(tambon.locator("li")).toHaveText(["บานา"]);
  // The stored code is not on the list, so the box must not keep it as its value.
  await expect(tambon).toHaveJSProperty("value", "");
});

test("typed text never replaces a choice once its option list loads", async ({ page }) => {
  let releaseForm;
  const formGate = new Promise((resolve) => { releaseForm = resolve; });
  await stubRelay(page, {
    ...missionRoutes([], () => ({ status: "success" })),
    form: async () => {
      await formGate;
      return FORM_OPTIONS;
    },
  });
  await openTaskModal(page);
  const province = page.locator('#task-mpp-fields [data-field="province_id"]');
  // The select is a text stand-in until the option list arrives; typed text is not a code.
  await province.fill("ปัตตานี");
  releaseForm();

  await expect(province.locator(".mpp-combo-input")).toBeVisible();
  await expect(province).toHaveJSProperty("value", "");
});

test("each saved task carries its own place and sign-off values", async ({ page }) => {
  const calls = [];
  await stubRelay(page, missionRoutes(calls, () => ({ status: "success" })));
  await openTaskModal(page);
  await fillTaskAndMission(page, "งานผู้รับรองคนแรก");
  await page.locator('#task-mpp-fields [data-field="spvr_name"]').fill("ผู้รับรองคนแรก");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();

  await openTaskModal(page);
  await fillTaskAndMission(page, "งานผู้รับรองคนที่สอง", { date: "03/11/2569" });
  await page.locator('#task-mpp-fields [data-field="spvr_name"]').fill("ผู้รับรองคนที่สอง");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");

  expect(calls).toHaveLength(2);
  expect(Object.fromEntries(calls[0].entries).spvr_name).toBe("ผู้รับรองคนแรก");
  expect(Object.fromEntries(calls[1].entries).spvr_name).toBe("ผู้รับรองคนที่สอง");
});
