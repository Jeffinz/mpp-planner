// ABOUTME: The type 1 stakeholder table: MPP's flat stkhldr[<row>][<column>] names, rows and required cells.
// ABOUTME: Pure domain code shared by the browser form, the mission assembly and the Worker allowlist.

// MPP's repeater numbers its rows from 0 when the form is submitted.
export const STAKEHOLDER_FIRST_INDEX = 0;
export const OTHER_PERSON = "OTHR";

// Column order and the add page's own headings (mission1_add), used to name a missing cell.
export const STAKEHOLDER_COLUMNS = [
  "group_psn_id", "group_psn_lst_id", "group_psn_othr",
  "pwr_inflnc_id", "type_impct_id", "stkhldr_attd_id", "level_pblc_id",
];
export const STAKEHOLDER_COLUMN_LABELS = {
  group_psn_id: "กลุ่มคน",
  group_psn_lst_id: "ประเภทคน",
  group_psn_othr: "อื่น ๆ ให้ระบุ",
  pwr_inflnc_id: "ด้านอำนาจ อิทธิพล และบารมี",
  type_impct_id: "ด้านความสนใจ / ผลกระทบ",
  stkhldr_attd_id: "จุดยืน/ทัศนคติต่อปัญหาหรือโครงการ",
  level_pblc_id: "ระดับการมีส่วนร่วมในโครงการ",
};

const NAME_RE = new RegExp(`^stkhldr\\[(\\d+)\\]\\[(${STAKEHOLDER_COLUMNS.join("|")})\\]$`);

/** The flat field name MPP expects for one cell of the table. */
export function stakeholderName(row, column) {
  return `stkhldr[${row + STAKEHOLDER_FIRST_INDEX}][${column}]`;
}

/** Says whether a field name is one cell of the stakeholder table. */
export function isStakeholderName(name) {
  return NAME_RE.test(String(name));
}

/** Reads the table's rows, in row order and with no gaps, from a flat map of field values. */
export function stakeholderRows(values = {}) {
  const byIndex = new Map();
  for (const [name, value] of Object.entries(values)) {
    const match = NAME_RE.exec(name);
    if (!match) continue;
    const index = Number(match[1]);
    if (!byIndex.has(index)) byIndex.set(index, {});
    byIndex.get(index)[match[2]] = value == null ? "" : String(value);
  }
  return [...byIndex.keys()].sort((a, b) => a - b).map((index) => byIndex.get(index));
}

/** Writes rows back to flat field values, numbered from the first index with no gap. */
export function stakeholderValues(rows) {
  const values = {};
  rows.forEach((row, index) => {
    for (const column of STAKEHOLDER_COLUMNS) {
      if (Object.hasOwn(row, column)) values[stakeholderName(index, column)] = row[column];
    }
  });
  return values;
}

const filled = (value) => String(value ?? "").trim() !== "";

/**
 * Lists the cells MPP's validator would refuse: at least one row, every column set, and the
 * other-person text only when the person is "other". MPP wants a person only when the group
 * has people, so a group in `emptyGroups` (its loaded list holds no one) needs none; a group
 * whose list is not known still needs one.
 */
export function stakeholderMissing(rows, { emptyGroups = new Set() } = {}) {
  if (rows.length === 0) return [{ row: 0, column: "group_psn_id" }];
  const missing = [];
  const neededIn = (row, column) => {
    if (column === "group_psn_othr") return row.group_psn_lst_id === OTHER_PERSON;
    if (column === "group_psn_lst_id") return !emptyGroups.has(row.group_psn_id);
    return true;
  };
  rows.forEach((row, index) => {
    for (const column of STAKEHOLDER_COLUMNS) {
      const needed = neededIn(row, column);
      if (needed && !filled(row[column])) missing.push({ row: index, column });
    }
  });
  return missing;
}

/** The options MPP's page lists for one column; the add page names them bare, the edit page may not. */
export function stakeholderOptions(fields = {}, column) {
  if (Object.hasOwn(fields, column)) return fields[column];
  const key = Object.keys(fields).find((name) => name.endsWith(`[${column}]`));
  return key === undefined ? [] : fields[key];
}
