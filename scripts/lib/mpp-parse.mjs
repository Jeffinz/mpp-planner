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
  return body.split(/<tr\b[^>]*>/i).slice(1);
}

function cells(rowHtml) {
  return [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => cellText(m[1]));
}

function lines(value) {
  return value.split("\n").map((line) => line.trim()).filter(Boolean);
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

/**
 * Mission list rows (mission1_list ... mission6_list).
 * Columns: ลำดับ, ปีงบประมาณ, วันที่ปฏิบัติงาน, หัวข้อ/ประเภทความขัดแย้ง,
 * ผู้รับรอง, ผู้ดำเนินการ, สถานะ, Action.
 */
export function parseMissionRows(html) {
  const rows = [];
  for (const rowHtml of bodyRows(html)) {
    const cols = cells(rowHtml);
    if (cols.length < 8) continue;
    const topicLines = lines(cols[3]);
    const supervisor = lines(cols[4]);
    const operator = lines(cols[5]);
    rows.push({
      seq: Number.parseInt(cols[0], 10),
      year: Number.parseInt(cols[1], 10),
      workDate: cols[2],
      topic: topicLines[0] ?? "",
      conflictType: topicLines.slice(1).join(" "),
      supervisorName: supervisor[0] ?? "",
      supervisorPosition: supervisor.slice(1).join(" "),
      recordedBy: operator[0] ?? "",
      recordedAt: operator.slice(1).join(" "),
      status: cols[6],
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
