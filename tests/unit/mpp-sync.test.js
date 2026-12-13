// ABOUTME: Tests the planner's MPP sync decisions: create, edit or local save, edit results, deletes.
// ABOUTME: Pure domain tests for node --test; no DOM, no network.
import test from "node:test";
import assert from "node:assert/strict";
import {
  editValues,
  effectiveMpp,
  keepsMppTable,
  mppDeletePlan,
  mppEditStatus,
  mppSaveAction,
} from "../../js/domain/mpp-sync.js";

test("effectiveMpp reads a stuck sending status as needs_check", () => {
  assert.deepEqual(effectiveMpp({ status: "sending", mppId: "x" }), { status: "needs_check", mppId: "x" });
  const sent = { status: "sent" };
  assert.equal(effectiveMpp(sent), sent);
});

test("mppSaveAction routes by status and mppId", () => {
  assert.equal(mppSaveAction(null), "create");
  assert.equal(mppSaveAction({ status: "error" }), "create");
  assert.equal(mppSaveAction({ status: "sent", mppId: "x" }), "edit");
  assert.equal(mppSaveAction({ status: "needs_check", mppId: "x" }), "edit");
  assert.equal(mppSaveAction({ status: "sending", mppId: "x" }), "edit");
  assert.equal(mppSaveAction({ status: "sent" }), "local");
  assert.equal(mppSaveAction({ status: "needs_check" }), "local");
  assert.equal(mppSaveAction({ status: "missing", mppId: "x" }), "local");
});

// Tasks sent before the planner had the table, or imported, hold none of its cells.
test("keepsMppTable is true only for an edit of a mission whose table the planner never stored", () => {
  assert.equal(keepsMppTable("edit", { topic: "x" }), true);
  assert.equal(keepsMppTable("edit", { "stkhldr[0][group_psn_id]": "GP-000001" }), false);
  assert.equal(keepsMppTable("create", {}), false);
  assert.equal(keepsMppTable("local", {}), false);
});

test("mppEditStatus never answers error", () => {
  assert.deepEqual(mppEditStatus({ status: "success" }), { status: "sent" });
  assert.deepEqual(mppEditStatus({ status: "not_found" }), { status: "missing" });
  assert.equal(mppEditStatus({ status: "time_out" }).status, "needs_check");
  assert.equal(mppEditStatus(undefined).status, "needs_check");
});

test("mppEditStatus keeps MPP's message, else names the status", () => {
  assert.deepEqual(mppEditStatus({ status: "network", message: "mpp request failed" }),
    { status: "needs_check", message: "mpp request failed" });
  assert.deepEqual(mppEditStatus({ status: "duplc" }), { status: "needs_check", message: "MPP ตอบกลับสถานะ duplc" });
});

const LABEL = "สนับสนุน ศอ.บต.";

test("a bound task is deleted in MPP and the planner", () => {
  const plan = mppDeletePlan({ project: "งานลบ", mpp: { status: "sent", mppId: "m1" } }, LABEL);
  assert.deepEqual(plan, {
    mode: "mpp",
    confirmText: `ลบ "งานลบ" (${LABEL}) ทั้งใน planner และใน MPP ใช่หรือไม่?`,
  });
});

test("a task that may be in MPP without an id warns about a leftover mission", () => {
  for (const status of ["needs_check", "sending"]) {
    const plan = mppDeletePlan({ project: "งานค้าง", mpp: { status } }, LABEL);
    assert.equal(plan.mode, "local");
    assert.equal(plan.confirmText,
      `ลบ "งานค้าง" (${LABEL}) ใน planner ใช่หรือไม่? งานนี้อาจมีภารกิจค้างอยู่ใน MPP ซึ่งลบอัตโนมัติไม่ได้ ให้ตรวจใน MPP เอง`);
  }
});

test("a missing mission is deleted in the planner only", () => {
  const plan = mppDeletePlan({ project: "งานหาย", mpp: { status: "missing", mppId: "m1" } }, LABEL);
  assert.deepEqual(plan, {
    mode: "local",
    confirmText: `ลบ "งานหาย" (${LABEL}) ใน planner ใช่หรือไม่? ไม่พบภารกิจนี้ใน MPP แล้ว`,
  });
});

test("any other task is a plain local delete", () => {
  for (const mpp of [undefined, { status: "error" }, { status: "sent" }]) {
    const plan = mppDeletePlan({ project: "งาน", mpp }, LABEL);
    assert.deepEqual(plan, { mode: "local", confirmText: `ลบ "งาน" (${LABEL}) ใช่หรือไม่?` });
  }
});

test("editValues keeps fields only MPP's edit page has and takes schema fields from the form", () => {
  const stored = { obj_prjct: "เก่า", frwd_dt: "เก่า", latitude: "6.8", "stkhldr[0][group_psn_id]": "GP-1" };
  const form = { obj_prjct: "ใหม่" };
  assert.deepEqual(editValues(4, stored, form, new Set(["obj_prjct"])), {
    latitude: "6.8", "stkhldr[0][group_psn_id]": "GP-1", obj_prjct: "ใหม่", frwd_dt: "เก่า",
  });
});

test("editValues lets the form own the type 1 stakeholder table, so a removed row stays removed", () => {
  const stored = {
    "stkhldr[0][level_pblc_id]": "P1", "stkhldr[1][level_pblc_id]": "P2", "stkhldr[2][level_pblc_id]": "P3", latitude: "6.8",
  };
  const form = { "stkhldr[0][level_pblc_id]": "P1", "stkhldr[1][level_pblc_id]": "P3" };
  assert.deepEqual(editValues(1, stored, form, new Set()), { latitude: "6.8", ...form });
});

test("editValues marks a shown field the user emptied as cleared", () => {
  // frwd_dt is not a type 4 field, so it is MPP-only there; for type 2 the form owns it.
  const shown = new Set(["frwd_dt", "cmm_id[]"]);
  assert.deepEqual(
    editValues(2, { frwd_dt: "เก่า", "cmm_id[]": ["C1"], media_link: "x" }, {}, shown),
    { media_link: "x", frwd_dt: "", "cmm_id[]": [] },
  );
});

test("editValues leaves out a shown empty field that had no stored value", () => {
  // The user never saw a value there, so MPP's current value must stay.
  assert.deepEqual(editValues(2, { frwd_dt: "" }, {}, new Set(["frwd_dt", "resolve_issue"])), {});
});

test("editValues leaves out a stored field the form no longer shows", () => {
  // othr_org shows only for the outside agency type; hiding it is not clearing it.
  assert.deepEqual(editValues(4, { othr_org: "เก่า" }, {}, new Set(["type_org_id"])), {});
});

test("editValues for a course clears an emptied course field and keeps edit-page-only keys", () => {
  const stored = { agncy: "สถาบันเก่า", benefit: "ประโยชน์", id: "d1" };
  const shown = new Set(["agncy", "benefit"]);
  assert.deepEqual(editValues("development", stored, { agncy: "สถาบันใหม่" }, shown), {
    id: "d1",
    benefit: "",
    agncy: "สถาบันใหม่",
  });
});

test("mppDeletePlan names a course with its title and dates", () => {
  const course = { project: "อบรมทดสอบ", date: "2026-11-03", endDate: "2026-11-05" };
  const plan = mppDeletePlan({ ...course, mpp: { kind: "development", status: "sent", mppId: "d1" } }, undefined);
  assert.equal(plan.mode, "mpp");
  assert.equal(plan.confirmText, 'ลบหลักสูตร "อบรมทดสอบ" (3–5 พ.ย. 2569) ทั้งใน planner และใน MPP ใช่หรือไม่?');
  const oneDay = mppDeletePlan({ project: "อบรมวันเดียว", date: "2026-11-03", mpp: { kind: "development", status: "error" } });
  assert.equal(oneDay.mode, "local");
  assert.equal(oneDay.confirmText, 'ลบหลักสูตร "อบรมวันเดียว" (3 พ.ย. 2569) ใช่หรือไม่?');
});
