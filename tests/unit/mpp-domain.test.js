// ABOUTME: Unit tests for reading MPP list dates (Thai month names and Buddhist-era dd/mm/yyyy).
// ABOUTME: Inputs are synthetic; no real names or live MPP calls.
import test from "node:test";
import assert from "node:assert/strict";
import { parseMppDate } from "../../js/domain/mpp.js";

test("parseMppDate reads the mission list date", () => {
  assert.equal(parseMppDate("5 พ.ย. 2569"), "2026-11-05");
  assert.equal(parseMppDate("24 พ.ย. 2569 10:05:53"), "2026-11-24");
});

test("parseMppDate reads the holiday list date", () => {
  assert.equal(parseMppDate("27/12/2569"), "2026-12-27");
  assert.equal(parseMppDate("7/01/2570"), "2027-01-07");
});

test("parseMppDate rejects impossible or unknown dates", () => {
  assert.equal(parseMppDate("31/02/2569"), null);
  assert.equal(parseMppDate("5 ธ.ค. 69"), null);
  assert.equal(parseMppDate(""), null);
});
