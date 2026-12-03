// ABOUTME: Parses the HTML table fragments MPP returns from its list endpoints.
// ABOUTME: Kept free of network code so the row shapes can be tested with fixtures.

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

export function cellText(html) {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, " ")
  )
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

function bodyRows(html) {
  const start = html.search(/<tbody\b[^>]*>/i);
  const end = html.search(/<\/tbody>/i);
  const body = start >= 0 && end > start ? html.slice(start, end) : html;
  // The header row lives in <thead> and mixes <th> with a <td>Action</td>; drop it.
  return body.split(/<tr\b[^>]*>/i).slice(1).filter((chunk) => !/<th\b/i.test(chunk));
}

function cells(rowHtml) {
  return [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => cellText(m[1]));
}

function headerCells(html) {
  const row = html.split(/<tr\b[^>]*>/i).find((chunk) => /<th\b/i.test(chunk)) ?? "";
  return [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => cellText(m[1]));
}

function lines(value) {
  return String(value ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
}

function rowId(rowHtml) {
  const editHref = rowHtml.match(/href="[^"]*[?&]id=([^"&]+)"/);
  if (editHref) return editHref[1];
  const btnVal = rowHtml.match(/href-val="([^"]+)"/);
  return btnVal ? btnVal[1] : null;
}

/** Reads "จำนวน N รายการ" from a list fragment, or null when absent. */
export function parseRowCount(html) {
  const match = html.match(/จำนวน\s*([\d,]+)\s*รายการ/);
  if (!match) return null;
  return Number.parseInt(match[1].replace(/,/g, ""), 10);
}

// Each mission type has its own table headers. The text column is named differently
// per type, so find it by keyword instead of by position.
const TITLE_MARKERS = ["หัวข้อ", "ประเด็น", "ชื่อโครงการ", "ชื่อกิจกรรม", "ชื่อคลิป"];

/**
 * Mission list rows (mission1_list ... mission6_list).
 * Columns vary per type; they are matched by header name, not by position:
 * mission1 has a conflict type and status, mission4 a participant count,
 * mission5 a place, mission6 only a title. Columns absent from a type are left empty.
 */
export function parseMissionRows(html) {
  const headers = headerCells(html);
  if (headers.length === 0) return [];

  const at = (name) => headers.indexOf(name);
  const titleIndex = headers.findIndex((header) =>
    TITLE_MARKERS.some((marker) => header.includes(marker)),
  );
  const supervisorIndex = at("ผู้รับรอง");
  const operatorIndex = at("ผู้ดำเนินการ");
  const statusIndex = at("สถานะ");
  const participantsIndex = at("จำนวนผู้เข้าร่วม");
  const placeIndex = at("สถานที่");
  const pick = (cols, index) => (index >= 0 ? cols[index] ?? "" : "");

  const rows = [];
  for (const rowHtml of bodyRows(html)) {
    const cols = cells(rowHtml);
    if (cols.length < 3) continue;
    const topicLines = lines(pick(cols, titleIndex));
    const supervisor = lines(pick(cols, supervisorIndex));
    const operator = lines(pick(cols, operatorIndex));
    const row = {
      seq: Number.parseInt(cols[0], 10),
      year: Number.parseInt(cols[1], 10),
      workDate: cols[2],
      topic: topicLines[0] ?? "",
      conflictType: topicLines.slice(1).join(" "),
      supervisorName: supervisor[0] ?? "",
      supervisorPosition: supervisor.slice(1).join(" "),
      recordedBy: operator[0] ?? "",
      recordedAt: operator.slice(1).join(" "),
      status: pick(cols, statusIndex),
      id: rowId(rowHtml),
    };
    if (participantsIndex >= 0) row.participants = cols[participantsIndex] ?? "";
    if (placeIndex >= 0) row.place = cols[placeIndex] ?? "";
    rows.push(row);
  }
  return rows;
}

/**
 * Self-development rows (api/devlp/devslf_list).
 * Columns: ลำดับ, ปีงบประมาณ, ชื่อหลักสูตร/กิจกรรม, ประเภทการพัฒนา, วันที่, Action.
 */
export function parseDevelopmentRows(html) {
  const headers = headerCells(html);
  if (headers.length === 0) return [];
  const at = (name) => headers.indexOf(name);
  const titleIndex = at("ชื่อหลักสูตร/กิจกรรม");
  const categoryIndex = at("ประเภทการพัฒนา");
  const dateIndex = at("วันที่");
  const pick = (cols, index) => (index >= 0 ? cols[index] ?? "" : "");

  const rows = [];
  for (const rowHtml of bodyRows(html)) {
    const cols = cells(rowHtml);
    if (cols.length < 3) continue;
    rows.push({
      seq: Number.parseInt(cols[0], 10),
      year: Number.parseInt(cols[1], 10),
      title: pick(cols, titleIndex),
      category: pick(cols, categoryIndex),
      date: pick(cols, dateIndex),
      id: rowId(rowHtml),
    });
  }
  return rows;
}

/** Holiday list rows: ลำดับ, วันหยุด, รายละเอียด, Action. */
export function parseHolidayRows(html) {
  const rows = [];
  for (const rowHtml of bodyRows(html)) {
    const cols = cells(rowHtml);
    if (cols.length < 3) continue;
    rows.push({
      seq: Number.parseInt(cols[0], 10),
      holidayDate: cols[1],
      detail: cols[2],
      id: rowId(rowHtml),
    });
  }
  return rows;
}
