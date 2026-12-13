// ABOUTME: End-to-end tests for the type 1 stakeholder table in the task form and MPP's Thai option text.
// ABOUTME: The relay is stubbed, so no live MPP request or real credential is used.
import { test, expect } from "@playwright/test";
import {
  resetEmulators,
  signInAsOwner,
  stubRelay,
  missionRoutes,
  fillMissionFields,
  openTaskModal,
  fillStakeholderRow,
  STAKEHOLDER_CELLS,
  taskDocs,
  deleteDocFields,
} from "./helpers.js";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

const cell = (page, index, column) =>
  page.locator(`#task-mpp-fields [data-field="stkhldr[${index}][${column}]"]`);

// A complete row with its person left unchosen.
const CELLS_WITHOUT_PERSON = Object.fromEntries(
  Object.entries(STAKEHOLDER_CELLS).filter(([column]) => column !== "group_psn_lst_id"));

async function openType1(page, routes) {
  await stubRelay(page, routes);
  await openTaskModal(page);
  await page.locator("#task-date").fill("02/11/2569");
  await page.locator("#task-project").fill("งานตารางผู้มีส่วนได้ส่วนเสีย");
  await page.locator("#task-mpp-type").selectOption("1");
}

// Everything type 1 needs except the stakeholder table.
async function fillType1Body(page) {
  await fillMissionFields(page, { agency: false });
  await page.locator('#task-mpp-fields [data-field="type_cnflct_id"]').fill("TF-000001");
  await page.locator('#task-mpp-fields [data-field="cnflct_decs"]').fill("ปัญหาที่พบ");
  await page.locator('#task-mpp-fields [data-field="type_cnflct_lv_id"]').fill("TL-000001");
  await page.locator('#task-mpp-fields [data-field="type_cnflct_lv_decs"]').fill("ระดับที่พบ");
  await page.locator('#task-mpp-fields [data-field="type_manage_id"]').fill("TL-000002");
  await page.locator('#task-mpp-fields [data-field="cnflct_axs[]"] input[value="TX-000001"]').check();
}

test("type 1 options show MPP's Thai text, never the code", async ({ page }) => {
  await openType1(page, missionRoutes([], () => ({ status: "success" })));

  const attitude = cell(page, 0, "stkhldr_attd_id");
  await expect(attitude.locator("option[value=C]")).toHaveText("สนับสนุนเต็มที่");
  await expect(attitude.locator("option[value=R]")).toHaveText("ต่อต้าน");
  await expect(cell(page, 0, "level_pblc_id").locator("option[value=P4]")).toHaveText("ร่วมตัดสินใจ");
  await expect(cell(page, 0, "group_psn_id").locator("option[value=GP-000001]")).toHaveText("ผู้นำท้องที่");
});

test("a type 1 save sends every stakeholder cell under MPP's names", async ({ page }) => {
  const calls = [];
  await openType1(page, missionRoutes(calls, () => ({ status: "success", mppId: "mpp-s1" })));
  await fillType1Body(page);
  await fillStakeholderRow(page, 0, STAKEHOLDER_CELLS);
  await page.getByRole("button", { name: "+ เพิ่มแถว" }).click();
  await fillStakeholderRow(page, 1, { ...STAKEHOLDER_CELLS, group_psn_id: "GP-000002", level_pblc_id: "P1", stkhldr_attd_id: "R" });

  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls).toHaveLength(1);
  const sent = Object.fromEntries(calls[0].entries);
  expect(sent).toMatchObject({
    "stkhldr[0][group_psn_id]": "GP-000001",
    "stkhldr[0][group_psn_lst_id]": "PL-1",
    "stkhldr[0][pwr_inflnc_id]": "H",
    "stkhldr[0][type_impct_id]": "L",
    "stkhldr[0][stkhldr_attd_id]": "C",
    "stkhldr[0][level_pblc_id]": "P4",
    "stkhldr[1][group_psn_id]": "GP-000002",
    "stkhldr[1][stkhldr_attd_id]": "R",
    "stkhldr[1][level_pblc_id]": "P1",
  });
  expect(Object.keys(sent).filter((name) => name.includes("group_psn_othr"))).toEqual([]);
});

test("an incomplete stakeholder row blocks the save and names the cell", async ({ page }) => {
  const calls = [];
  await openType1(page, missionRoutes(calls, () => ({ status: "success" })));
  await fillType1Body(page);
  await fillStakeholderRow(page, 0, { ...STAKEHOLDER_CELLS, level_pblc_id: "" });

  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toContainText("แถวที่ 1");
  await expect(page.locator("#task-mpp-status")).toContainText("ระดับการมีส่วนร่วม");
  expect(calls).toHaveLength(0);
});

test("a group with no people of its own needs no person, as MPP's validator allows", async ({ page }) => {
  const calls = [];
  const routes = missionRoutes(calls, () => ({ status: "success", mppId: "mpp-s5" }));
  await openType1(page, {
    ...routes,
    // get_type_psn found no one in GP-000002; the Worker still appends its other-person option.
    reference: (request) => {
      const group = request.url.searchParams.get("id");
      if (request.url.pathname.endsWith("/psn") && group === "GP-000002") {
        return [{ group_psn_lst_id: "OTHR", group_psn_lst_name: "อื่น ๆ (ระบุ)" }];
      }
      return routes.reference(request);
    },
  });
  await fillType1Body(page);
  await fillStakeholderRow(page, 0, { ...CELLS_WITHOUT_PERSON, group_psn_id: "GP-000002" });
  await expect(cell(page, 0, "group_psn_lst_id").locator("option[value=OTHR]")).toHaveCount(1);

  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  const sent = Object.fromEntries(calls[0].entries);
  expect(sent["stkhldr[0][group_psn_id]"]).toBe("GP-000002");
  expect(sent).not.toHaveProperty("stkhldr[0][group_psn_lst_id]");
});

test("a group whose people are listed still needs a person", async ({ page }) => {
  const calls = [];
  await openType1(page, missionRoutes(calls, () => ({ status: "success" })));
  await fillType1Body(page);
  await fillStakeholderRow(page, 0, CELLS_WITHOUT_PERSON);
  await expect(cell(page, 0, "group_psn_lst_id").locator("option[value=PL-1]")).toHaveCount(1);

  await page.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.locator("#task-mpp-status")).toContainText("ประเภทคน");
  expect(calls).toHaveLength(0);
});

test("choosing OTHR asks for the other person, and the save waits for the text", async ({ page }) => {
  const calls = [];
  await openType1(page, missionRoutes(calls, () => ({ status: "success", mppId: "mpp-s2" })));
  await fillType1Body(page);
  await expect(cell(page, 0, "group_psn_othr")).toHaveCount(0);
  await fillStakeholderRow(page, 0, { ...STAKEHOLDER_CELLS, group_psn_lst_id: "OTHR" });
  await expect(cell(page, 0, "group_psn_othr")).toBeVisible();

  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toContainText("อื่น ๆ ให้ระบุ");
  expect(calls).toHaveLength(0);

  await cell(page, 0, "group_psn_othr").fill("ครูใหญ่");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(Object.fromEntries(calls[0].entries)["stkhldr[0][group_psn_othr]"]).toBe("ครูใหญ่");

  // Leaving OTHR removes the text control, so a hidden value is never sent.
  await cell(page, 0, "group_psn_lst_id").selectOption("PL-1");
  await expect(cell(page, 0, "group_psn_othr")).toHaveCount(0);
});

test("removing the middle row renumbers the rest", async ({ page }) => {
  const calls = [];
  await openType1(page, missionRoutes(calls, () => ({ status: "success", mppId: "mpp-s3" })));
  await fillType1Body(page);
  await fillStakeholderRow(page, 0, { ...STAKEHOLDER_CELLS, level_pblc_id: "P1" });
  await page.getByRole("button", { name: "+ เพิ่มแถว" }).click();
  await fillStakeholderRow(page, 1, { ...STAKEHOLDER_CELLS, level_pblc_id: "P2" });
  await page.getByRole("button", { name: "+ เพิ่มแถว" }).click();
  await fillStakeholderRow(page, 2, { ...STAKEHOLDER_CELLS, level_pblc_id: "P3" });

  await page.locator(".mpp-stakeholder-row").nth(1).getByRole("button", { name: "ลบแถว" }).click();

  await expect(page.locator(".mpp-stakeholder-row")).toHaveCount(2);
  await expect(cell(page, 1, "level_pblc_id")).toHaveValue("P3");
  await expect(cell(page, 2, "level_pblc_id")).toHaveCount(0);
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  const names = calls[0].entries.map(([name]) => name).filter((name) => name.endsWith("[level_pblc_id]"));
  expect(names).toEqual(["stkhldr[0][level_pblc_id]", "stkhldr[1][level_pblc_id]"]);
  expect(Object.fromEntries(calls[0].entries)["stkhldr[1][level_pblc_id]"]).toBe("P3");
});

test("the last row cannot be removed", async ({ page }) => {
  await openType1(page, missionRoutes([], () => ({ status: "success" })));
  await expect(page.locator(".mpp-stakeholder-row")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "ลบแถว" })).toBeHidden();
});

test("changing a row's group clears its person before the new list arrives", async ({ page }) => {
  let releaseSecond;
  const gate = new Promise((resolve) => { releaseSecond = resolve; });
  let loads = 0;
  await openType1(page, {
    ...missionRoutes([], () => ({ status: "success" })),
    reference: async ({ url }) => {
      if (url.pathname.split("/").pop() !== "psn") return [];
      loads += 1;
      if (loads === 2) {
        await gate;
        return [{ group_psn_lst_id: "PL-9", group_psn_lst_name: "สารวัตรกำนัน" }, { group_psn_lst_id: "OTHR", group_psn_lst_name: "อื่น ๆ (ระบุ)" }];
      }
      return [{ group_psn_lst_id: "PL-1", group_psn_lst_name: "กำนัน" }, { group_psn_lst_id: "OTHR", group_psn_lst_name: "อื่น ๆ (ระบุ)" }];
    },
  });
  await fillStakeholderRow(page, 0, { group_psn_id: "GP-000001", group_psn_lst_id: "OTHR" });
  await cell(page, 0, "group_psn_othr").fill("ข้อความเก่า");

  await cell(page, 0, "group_psn_id").selectOption("GP-000002");

  await expect(cell(page, 0, "group_psn_lst_id")).toHaveValue("");
  await expect(cell(page, 0, "group_psn_lst_id").locator("option[value=PL-1]")).toHaveCount(0);
  await expect(cell(page, 0, "group_psn_othr")).toHaveCount(0);

  releaseSecond();
  await expect(cell(page, 0, "group_psn_lst_id").locator("option[value=PL-9]")).toHaveText("สารวัตรกำนัน");
  await expect(cell(page, 0, "group_psn_lst_id")).toHaveValue("");
});

test("a stored row whose person list fails to load shows an empty list, never a typeable box", async ({ page }) => {
  let peopleFail = false;
  const routes = missionRoutes([], () => ({ status: "success" }));
  await openType1(page, {
    ...routes,
    reference: (request) => peopleFail && request.url.pathname.endsWith("/psn")
      ? { status: 502, body: { error: "mpp request failed" } }
      : routes.reference(request),
  });
  await fillType1Body(page);
  await fillStakeholderRow(page, 0, STAKEHOLDER_CELLS);
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();
  peopleFail = true;

  await page.locator(".calendar .badge", { hasText: "งานตารางผู้มีส่วนได้ส่วนเสีย" }).click();

  await expect(page.locator("#task-mpp-status")).toContainText("โหลดตัวเลือกไม่สำเร็จ");
  const person = cell(page, 0, "group_psn_lst_id");
  await expect(person).toHaveJSProperty("tagName", "SELECT");
  await expect(person.locator("option")).toHaveCount(1);
});

test("a group typed while the form's lists are missing never asks the relay for people", async ({ page }) => {
  const groups = [];
  const routes = missionRoutes([], () => ({ status: "success" }));
  await openType1(page, {
    ...routes,
    form: () => ({ status: 502, body: { error: "mpp request failed" } }),
    reference: (request) => {
      if (request.url.pathname.endsWith("/psn")) groups.push(request.url.searchParams.get("id"));
      return routes.reference(request);
    },
  });
  await expect(page.locator("#task-mpp-status")).toContainText("โหลดตัวเลือกไม่สำเร็จ");
  const group = cell(page, 0, "group_psn_id");
  await expect(group).toHaveJSProperty("tagName", "INPUT");

  await group.fill("GP-000001");
  await group.blur();
  await page.locator("#task-project").click();

  await expect(group).toHaveValue("GP-000001");
  expect(groups).toEqual([]);
});

// A bound type 1 task saved before the planner had the table: MPP holds rows, the task none.
async function bindType1WithoutTable(page) {
  const calls = { creates: [], edits: [] };
  await openType1(page, {
    ...missionRoutes(calls.creates, () => ({ status: "success", mppId: "mpp-s6" })),
    edit: ({ body }) => {
      calls.edits.push(body);
      return { status: "success" };
    },
  });
  await fillType1Body(page);
  await fillStakeholderRow(page, 0, STAKEHOLDER_CELLS);
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();

  const [task] = await taskDocs();
  const cells = Object.keys(task.fields.mpp.mapValue.fields.values.mapValue.fields).filter((name) => name.startsWith("stkhldr["));
  expect(cells.length).toBeGreaterThan(0);
  await deleteDocFields(task.name, cells.map((name) => `mpp.values.\`${name}\``));
  await page.reload();
  await expect(page.locator("#app")).toBeVisible();
  await page.locator(".calendar .badge", { hasText: "งานตารางผู้มีส่วนได้ส่วนเสีย" }).click();
  await expect(page.locator(".mpp-stakeholder-row")).toHaveCount(1);
  await expect(cell(page, 0, "group_psn_id")).toHaveValue("");
  return calls;
}

test("editing a bound type 1 task with no stored table leaves MPP's table alone", async ({ page }) => {
  const calls = await bindType1WithoutTable(page);

  await page.getByRole("button", { name: "บันทึก" }).click();

  // The task already reads "sent", so the edit call itself is the signal.
  await expect.poll(() => calls.edits.length).toBe(1);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(calls.edits[0].entries.filter(([name]) => name.startsWith("stkhldr"))).toEqual([]);
});

test("rows typed into a bound type 1 task with no stored table replace MPP's", async ({ page }) => {
  const calls = await bindType1WithoutTable(page);
  await fillStakeholderRow(page, 0, { ...STAKEHOLDER_CELLS, level_pblc_id: "P2" });

  await page.getByRole("button", { name: "บันทึก" }).click();

  // The task already reads "sent", so the edit call itself is the signal.
  await expect.poll(() => calls.edits.length).toBe(1);
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  expect(Object.fromEntries(calls.edits[0].entries)["stkhldr[0][level_pblc_id]"]).toBe("P2");
});

test("a stored type 1 task reopens with its rows and Thai text", async ({ page }) => {
  const calls = [];
  await openType1(page, missionRoutes(calls, () => ({ status: "success", mppId: "mpp-s4" })));
  await fillType1Body(page);
  await fillStakeholderRow(page, 0, STAKEHOLDER_CELLS);
  await page.getByRole("button", { name: "+ เพิ่มแถว" }).click();
  await fillStakeholderRow(page, 1, { ...STAKEHOLDER_CELLS, group_psn_lst_id: "OTHR", group_psn_othr: "ครูใหญ่", stkhldr_attd_id: "N" });
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator("#task-mpp-status")).toHaveText("ส่งเข้า MPP แล้ว");
  await page.locator("#btn-close-task").click();

  await page.locator(".calendar .badge", { hasText: "งานตารางผู้มีส่วนได้ส่วนเสีย" }).click();

  await expect(page.locator(".mpp-stakeholder-row")).toHaveCount(2);
  await expect(cell(page, 0, "stkhldr_attd_id")).toHaveValue("C");
  await expect(cell(page, 0, "stkhldr_attd_id").locator("option:checked")).toHaveText("สนับสนุนเต็มที่");
  await expect(cell(page, 1, "group_psn_lst_id")).toHaveValue("OTHR");
  await expect(cell(page, 1, "group_psn_othr")).toHaveValue("ครูใหญ่");
  await expect(cell(page, 1, "stkhldr_attd_id").locator("option:checked")).toHaveText("เป็นกลาง");
});
