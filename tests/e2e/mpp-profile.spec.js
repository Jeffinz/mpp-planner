// ABOUTME: End-to-end tests for the saved MPP profile form in the settings modal.
// ABOUTME: Every relay call is stubbed, so no live MPP access or real credentials are used.
import { test, expect } from "@playwright/test";
import { resetEmulators, signInAsOwner, stubRelay } from "./helpers.js";

// Option shapes are stand-ins: Task 7 verifies the live relay response keys.
const FORM = {
  fields: {
    province_id: [{ value: "94", label: "ปัตตานี" }],
    type_org_id: [{ value: "1", label: "สำนักงานทดสอบ" }],
  },
};

const REFERENCES = {
  district: [{ district_id: "9401", district_name_thai: "เมืองปัตตานี" }],
  tambon: [{ tambon_id: "940101", tambon_name_thai: "สะบารัง" }],
  moo: [{ mcode: "94010101", moo_name_thai: "หมู่ที่ 1" }],
  orgs: [{ id: "11", name: "ศูนย์ทดสอบ" }],
};

const SAVED_PROFILE = {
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

// Writes mppProfile/default behind the app's back, so its snapshot reaches the open modal
// with a delay the UI cannot control.
async function seedProfile(fields) {
  const body = {
    fields: Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [key, { stringValue: value }]),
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

function countingRoutes(calls) {
  return {
    form: () => {
      calls.form = (calls.form ?? 0) + 1;
      return FORM;
    },
    reference: ({ url }) => {
      const kind = url.pathname.split("/").pop();
      calls[kind] = (calls[kind] ?? 0) + 1;
      return REFERENCES[kind] ?? [];
    },
  };
}

async function openSettings(page) {
  await page.getByRole("button", { name: "จัดการข้อมูล" }).click();
  await expect(page.locator("#settings-modal")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-10T09:00:00"));
  await resetEmulators();
  await signInAsOwner(page);
});

test("owner saves the MPP profile and sees it again after reopening settings", async ({ page }) => {
  const calls = {};
  await stubRelay(page, countingRoutes(calls));
  await openSettings(page);

  await page.locator("#profile-supervisor-name").fill("นายทดสอบ ใจดี");
  await page.locator("#profile-supervisor-pstn").fill("นักวิชาการคอมพิวเตอร์");
  await page.locator("#profile-province").selectOption("94");
  await page.locator("#profile-district").selectOption("9401");
  await page.locator("#profile-tambon").selectOption("940101");
  await page.locator("#profile-mcode").selectOption("94010101");
  await page.locator("#profile-type-org").selectOption("1");
  await page.locator("#profile-org-list").selectOption("11");
  await page.getByRole("button", { name: "บันทึกโปรไฟล์ MPP" }).click();
  await expect(page.locator("#profile-status")).toHaveText("บันทึกโปรไฟล์ MPP แล้ว");

  await page.locator("#settings-close").click();
  await expect(page.locator("#settings-modal")).toBeHidden();
  await openSettings(page);

  await expect(page.locator("#profile-supervisor-name")).toHaveValue("นายทดสอบ ใจดี");
  await expect(page.locator("#profile-supervisor-pstn")).toHaveValue("นักวิชาการคอมพิวเตอร์");
  await expect(page.locator("#profile-province")).toHaveValue("94");
  await expect(page.locator("#profile-district")).toHaveValue("9401");
  await expect(page.locator("#profile-tambon")).toHaveValue("940101");
  await expect(page.locator("#profile-mcode")).toHaveValue("94010101");
  await expect(page.locator("#profile-type-org")).toHaveValue("1");
  await expect(page.locator("#profile-org-list")).toHaveValue("11");

  // Opening settings again reuses the loaded option lists instead of refetching them.
  expect(calls.form).toBe(1);
  expect(calls.district).toBe(1);
});

// A slow Firestore read can deliver the saved profile after settings is already open,
// when the dependent selects still have no options of their own.
test("a saved profile arriving after settings opens fills every select", async ({ page }) => {
  await stubRelay(page, countingRoutes({}));
  await openSettings(page);
  await expect(page.locator("#profile-province option")).toHaveCount(2); // placeholder + province

  await seedProfile(SAVED_PROFILE);

  await expect(page.locator("#profile-supervisor-name")).toHaveValue("นายทดสอบ ใจดี");
  await expect(page.locator("#profile-province")).toHaveValue("94");
  await expect(page.locator("#profile-district")).toHaveValue("9401");
  await expect(page.locator("#profile-tambon")).toHaveValue("940101");
  await expect(page.locator("#profile-mcode")).toHaveValue("94010101");
  await expect(page.locator("#profile-type-org")).toHaveValue("1");
  await expect(page.locator("#profile-org-list")).toHaveValue("11");
});

test("saving an incomplete profile shows a message and writes nothing", async ({ page }) => {
  await stubRelay(page, countingRoutes({}));
  await openSettings(page);

  await page.getByRole("button", { name: "บันทึกโปรไฟล์ MPP" }).click();
  await expect(page.locator("#profile-status")).toContainText("จังหวัด");

  await page.locator("#settings-close").click();
  await openSettings(page);
  await expect(page.locator("#profile-supervisor-name")).toHaveValue("");
  await expect(page.locator("#profile-province")).toHaveValue("");
});

test("a relay failure shows the message and leaves the select empty", async ({ page }) => {
  await stubRelay(page, { form: () => ({ status: 502, body: { error: "relay down" } }) });
  await openSettings(page);

  await expect(page.locator("#profile-status")).toContainText("relay down");
  await expect(page.locator("#profile-province option")).toHaveCount(1); // placeholder only
  await expect(page.locator("#profile-province")).toBeEnabled();
});
