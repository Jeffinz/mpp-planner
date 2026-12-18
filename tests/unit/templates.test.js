// ABOUTME: Unit tests for task templates: what a template keeps from a task and what a new task takes back.
// ABOUTME: Pure domain checks for node --test; no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { buildTemplate, seedFromTemplate, templateName } from "../../js/domain/templates.js";

const form = { project: "อบรมชุมชน", slot: "MORNING", timeStart: "08:30", timeEnd: "12:00", values: { province_id: "10" } };

test("a template name is the first line of the project, cut to 60 characters", () => {
  assert.equal(templateName("a".repeat(80)), "a".repeat(60));
  assert.equal(templateName("บรรทัดแรก\nบรรทัดสอง"), "บรรทัดแรก");
});

test("a mission template keeps its type and no kind", () => {
  const template = buildTemplate({ ...form, type: 1 });
  assert.deepEqual(template.mpp, { type: 1, values: { province_id: "10" } });
  assert.equal("kind" in template.mpp, false);
});

test("a course template keeps its kind and no type", () => {
  const template = buildTemplate({ ...form, kind: "development" });
  assert.deepEqual(template.mpp, { kind: "development", values: { province_id: "10" } });
  assert.equal("type" in template.mpp, false);
});

test("a template keeps no date, end date, MPP id, status or id", () => {
  const template = buildTemplate({ ...form, type: 1, date: "2026-11-10", endDate: "2026-11-12", mppId: "9", status: "sent", id: "t" });
  for (const key of ["date", "endDate", "mppId", "status", "id"]) assert.equal(key in template, false, key);
  assert.equal(template.name, "อบรมชุมชน");
});

test("seeding copies the values, so the stored template cannot change", () => {
  const template = buildTemplate({ ...form, type: 1 });
  const seed = seedFromTemplate(template);
  assert.deepEqual(seed.mpp.values, template.mpp.values);
  assert.notEqual(seed.mpp.values, template.mpp.values);
  assert.deepEqual([seed.project, seed.slot, seed.timeStart, seed.timeEnd], ["อบรมชุมชน", "MORNING", "08:30", "12:00"]);
});
