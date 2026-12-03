// ABOUTME: Unit tests for the MPP list-fragment parser using synthetic markup.
// ABOUTME: Keeps the parser honest without touching the live site or real personal data.
import test from "node:test";
import assert from "node:assert/strict";
import {
  cellText,
  decodeEntities,
  parseHolidayRows,
  parseMissionRows,
  parseRowCount,
} from "../../scripts/lib/mpp-parse.mjs";

const MISSION_FRAGMENT = `<div class="w-100 text-right"><label>จำนวน 1 รายการ</label></div>
<table><thead><tr class="fw-bold"><th>ลำดับ</th></tr></thead>
<tbody><tr>
  <td class="text-center align-middle">1</td>
  <td class="text-center align-middle">2570</td>
  <td class="text-center align-middle">5 พ.ย. 2569</td>
  <td style="max-width: 300px;" class="text-truncate">
    ทดสอบหัวข้อ<br>
    <label class="text-muted">ประเภทความขัดแย้ง </label>
  </td>
  <td class="align-middle">
    ผู้รับรองทดสอบ<br>
    <label class="text-muted">ตำแหน่ง</label>
  </td>
  <td class="align-middle">
    ผู้ดำเนินการทดสอบ<br>
    <label class="text-muted">24 พ.ย. 2569 10:05:53</label>
  </td>
  <td class="text-center align-middle"><label>อยู่ระหว่างดำเนินการ</label></td>
  <td class="text-center align-middle">
    <a class="btn-shw" href-val="abc123==" data-original-title="รายละเอียด"></a>
    <a href="/mission/mission1_edit?id=abc123==">แก้ไข</a>
  </td>
</tr></tbody></table>`;

const HOLIDAY_FRAGMENT = `<div class="w-100 text-right"><label>จำนวน 3 รายการ</label></div>
<table><thead><tr><th>ลำดับ</th></tr></thead>
<tbody><tr>
  <td class="text-center">1</td>
  <td class="text-center">27/12/2569</td>
  <td class="text-truncate">วันหยุด</td>
  <td class="text-center"><a href="/mission/holiday_edit?id=e5d1aGpgg39mYWqL">แก้ไข</a></td>
</tr><tr>
  <td class="text-center">2</td>
  <td class="text-center">26/12/2569</td>
  <td class="text-truncate">วันหยุด</td>
  <td class="text-center"><a href="/mission/holiday_edit?id=e5d1aGpgg39mYWqK">แก้ไข</a></td>
</tr></tbody></table>`;

test("decodeEntities handles named and numeric entities", () => {
  assert.equal(decodeEntities("a &amp; b &lt;c&gt; &#39;d&#39; &#x0E01;"), "a & b <c> 'd' ก");
});

test("cellText turns <br> into newlines and drops markup", () => {
  assert.equal(cellText("one<br>two <label>three</label>"), "one\ntwo three");
});

test("parseRowCount reads the Thai total", () => {
  assert.equal(parseRowCount(MISSION_FRAGMENT), 1);
  assert.equal(parseRowCount("<div>ไม่มีข้อมูล</div>"), null);
});

test("parseMissionRows maps every column", () => {
  const rows = parseMissionRows(MISSION_FRAGMENT);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    seq: 1,
    year: 2570,
    workDate: "5 พ.ย. 2569",
    topic: "ทดสอบหัวข้อ",
    conflictType: "ประเภทความขัดแย้ง",
    supervisorName: "ผู้รับรองทดสอบ",
    supervisorPosition: "ตำแหน่ง",
    recordedBy: "ผู้ดำเนินการทดสอบ",
    recordedAt: "24 พ.ย. 2569 10:05:53",
    status: "อยู่ระหว่างดำเนินการ",
    id: "abc123==",
  });
});

test("parseHolidayRows maps date, detail and id", () => {
  const rows = parseHolidayRows(HOLIDAY_FRAGMENT);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    seq: 1,
    holidayDate: "27/12/2569",
    detail: "วันหยุด",
    id: "e5d1aGpgg39mYWqL",
  });
});

test("parseMissionRows ignores header-only tables", () => {
  assert.deepEqual(parseMissionRows("<tbody></tbody>"), []);
});
