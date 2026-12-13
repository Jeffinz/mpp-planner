// ABOUTME: Unit tests for the type 1 stakeholder table: MPP field names, row renumbering and required cells.
// ABOUTME: Pure domain checks; the form schema and the Worker allowlist build on these rules.
import test from "node:test";
import assert from "node:assert/strict";
import {
  OTHER_PERSON,
  STAKEHOLDER_COLUMNS,
  isStakeholderName,
  stakeholderMissing,
  stakeholderName,
  stakeholderOptions,
  stakeholderRows,
  stakeholderValues,
} from "../../js/domain/stakeholders.js";

const ROW = {
  group_psn_id: "GP-000001", group_psn_lst_id: "PL-1", pwr_inflnc_id: "H",
  type_impct_id: "L", stkhldr_attd_id: "C", level_pblc_id: "P4",
};

test("stakeholderName writes MPP's repeater name from a 0-based row", () => {
  assert.equal(stakeholderName(0, "level_pblc_id"), "stkhldr[0][level_pblc_id]");
  assert.equal(stakeholderName(2, "group_psn_othr"), "stkhldr[2][group_psn_othr]");
});

test("isStakeholderName accepts only the table's own columns", () => {
  for (const column of STAKEHOLDER_COLUMNS) assert.ok(isStakeholderName(`stkhldr[1][${column}]`), column);
  for (const bad of ["stkhldr", "stkhldr[0][evil]", "stkhldr[x][group_psn_id]", "stkhldr[][group_psn_id]", "group_psn_id"]) {
    assert.ok(!isStakeholderName(bad), bad);
  }
});

// The form has no row cap, so a long table must not lose its later rows.
test("a row index of any length is a stakeholder cell", () => {
  assert.ok(isStakeholderName("stkhldr[100][group_psn_id]"));
  assert.deepEqual(stakeholderRows({ "stkhldr[100][level_pblc_id]": "P2" }), [{ level_pblc_id: "P2" }]);
});

test("rows and flat values round-trip", () => {
  const rows = [ROW, { ...ROW, group_psn_lst_id: OTHER_PERSON, group_psn_othr: "ครู" }];
  assert.deepEqual(stakeholderRows(stakeholderValues(rows)), rows);
});

test("removing the middle of three rows renumbers the rest with no gap", () => {
  const three = stakeholderValues([ROW, { ...ROW, level_pblc_id: "P1" }, { ...ROW, level_pblc_id: "P2" }]);
  const rows = stakeholderRows(three);
  const kept = stakeholderValues([rows[0], rows[2]]);
  assert.equal(kept["stkhldr[1][level_pblc_id]"], "P2");
  assert.ok(!Object.keys(kept).some((name) => name.startsWith("stkhldr[2]")));
});

test("stakeholderRows ignores other keys and orders by index", () => {
  const rows = stakeholderRows({ topic: "x", "stkhldr[1][level_pblc_id]": "P2", "stkhldr[0][level_pblc_id]": "P1" });
  assert.deepEqual(rows.map((row) => row.level_pblc_id), ["P1", "P2"]);
});

test("stakeholderMissing wants one complete row", () => {
  assert.deepEqual(stakeholderMissing([]), [{ row: 0, column: "group_psn_id" }]);
  assert.deepEqual(stakeholderMissing([ROW]), []);
  assert.deepEqual(stakeholderMissing([{ ...ROW, stkhldr_attd_id: "" }]), [{ row: 0, column: "stkhldr_attd_id" }]);
});

test("the other-person text is required only when the person is OTHR", () => {
  assert.deepEqual(stakeholderMissing([{ ...ROW, group_psn_lst_id: OTHER_PERSON }]), [{ row: 0, column: "group_psn_othr" }]);
  assert.deepEqual(stakeholderMissing([{ ...ROW, group_psn_lst_id: OTHER_PERSON, group_psn_othr: "ครู" }]), []);
});

// MPP's validator wants a person only when the group has people (its option's cnt > 0).
test("the person is required when the group's person list is not known to be empty", () => {
  const noPerson = { ...ROW, group_psn_lst_id: "" };
  assert.deepEqual(stakeholderMissing([noPerson]), [{ row: 0, column: "group_psn_lst_id" }]);
  assert.deepEqual(stakeholderMissing([noPerson], { emptyGroups: new Set(["GP-000002"]) }),
    [{ row: 0, column: "group_psn_lst_id" }]);
});

test("the person is not required when the group's person list holds no one", () => {
  const noPerson = { ...ROW, group_psn_lst_id: "" };
  assert.deepEqual(stakeholderMissing([noPerson], { emptyGroups: new Set(["GP-000001"]) }), []);
});

test("stakeholderOptions reads a bare or a repeater-named option group", () => {
  const options = [{ value: "H", label: "สูง" }];
  assert.equal(stakeholderOptions({ pwr_inflnc_id: options }, "pwr_inflnc_id"), options);
  assert.equal(stakeholderOptions({ "stkhldr[0][pwr_inflnc_id]": options }, "pwr_inflnc_id"), options);
  assert.deepEqual(stakeholderOptions({}, "pwr_inflnc_id"), []);
});
