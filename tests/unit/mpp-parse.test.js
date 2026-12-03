// ABOUTME: Unit tests for the MPP list-fragment parser using synthetic markup.
// ABOUTME: Keeps the parser honest without touching the live site or real personal data.
import test from "node:test";
import assert from "node:assert/strict";
import {
  cellText,
  decodeEntities,
  parseDevelopmentRows,
  parseHolidayRows,
  parseMissionRows,
  parseRowCount,
} from "../../scripts/lib/mpp-parse.mjs";

// Every mission type has its own table headers and no <tbody>; these fixtures copy
// the real layouts found on 2026-12-04 (mission1 8 columns down to mission6 6 columns).
const MISSION1_FRAGMENT = `<div class="w-100 text-right"><label>จำนวน 1 รายการ</label></div>
<table><thead><tr class="fw-bold bg-gray-100">
<th>ลำดับ</th><th>ปีงบประมาณ</th><th>วันที่ปฏิบัติงาน</th><th>หัวข้อ/ประเภทความขัดแย้ง</th><th>ผู้รับรอง</th><th>ผู้ดำเนินการ</th><th>สถานะ</th><td>Action</td>
</tr></thead>
<tr>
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
</tr></table>`;

const MISSION2_FRAGMENT = `<table><thead><tr class="fw-bold bg-gray-100">
<th>ลำดับ</th><th>ปีงบประมาณ</th><th>วันที่ปฏิบัติงาน</th><th>ประเด็นสื่อสาร</th><th>ผู้รับรอง</th><th>ผู้ดำเนินการ</th><td>Action</td>
</tr></thead>
<tr>
  <td>1</td><td>2570</td><td>10 พ.ย. 2569</td>
  <td>จัดเวทีประชุม</td>
  <td>ผู้รับรองทดสอบ<br><label>ตำแหน่ง</label></td>
  <td>ผู้ดำเนินการทดสอบ<br><label>10 พ.ย. 2569 09:00:00</label></td>
  <td><a href="/mission/mission2_edit?id=m2">แก้ไข</a></td>
</tr></table>`;

const MISSION4_FRAGMENT = `<table><thead><tr class="fw-bold bg-gray-100">
<th>ลำดับ</th><th>ปีงบประมาณ</th><th>วันที่ปฏิบัติงาน</th><th>ชื่อโครงการ/กิจกรรม</th><th>จำนวนผู้เข้าร่วม</th><th>ผู้ดำเนินการ</th><td>Action</td>
</tr></thead>
<tr>
  <td>1</td><td>2570</td><td>23 พ.ย. 2569</td>
  <td>ประชุมคัดเลือกคณะกรรมการหมู่บ้าน</td>
  <td>50</td>
  <td>ผู้ดำเนินการทดสอบ<br><label>23 พ.ย. 2569 09:00:00</label></td>
  <td><a href="/mission/mission4_edit?id=m4">แก้ไข</a></td>
</tr></table>`;

const MISSION5_FRAGMENT = `<table><thead><tr class="fw-bold bg-gray-100">
<th>ลำดับ</th><th>ปีงบประมาณ</th><th>วันที่ปฏิบัติงาน</th><th>ชื่อกิจกรรม</th><th>สถานที่</th><th>ผู้ดำเนินการ</th><td>Action</td>
</tr></thead>
<tr>
  <td>1</td><td>2570</td><td>18 พ.ย. 2569</td>
  <td>จิตอาสาพัฒนาปรับปรุงภูมิทัศน์</td>
  <td>ถนนสายหลัก</td>
  <td>ผู้ดำเนินการทดสอบ<br><label>18 พ.ย. 2569 09:00:00</label></td>
  <td><a href="/mission/mission5_edit?id=m5">แก้ไข</a></td>
</tr></table>`;

const MISSION6_FRAGMENT = `<table><thead><tr class="fw-bold bg-gray-100">
<th>ลำดับ</th><th>ปีงบประมาณ</th><th>วันที่ปฏิบัติงาน</th><th>ชื่อคลิป</th><th>ผู้ดำเนินการ</th><td>Action</td>
</tr></thead>
<tr>
  <td>1</td><td>2570</td><td>2 ธ.ค. 2569</td>
  <td>คลิปของดีพื้นที่</td>
  <td>ผู้ดำเนินการทดสอบ<br><label>2 ธ.ค. 2569 09:00:00</label></td>
  <td><a href="/mission/mission6_edit?id=m6">แก้ไข</a></td>
</tr></table>`;

const DEVELOPMENT_FRAGMENT = `<div class="w-100 text-right"><label>จำนวน 1 รายการ</label></div>
<table><thead><tr class="fw-bold bg-gray-100">
<th>ลำดับ</th><th>ปีงบประมาณ</th><th>ชื่อหลักสูตร/กิจกรรม</th><th>ประเภทการพัฒนา</th><th>วันที่</th><td>Action</td>
</tr></thead>
<tr>
  <td class="text-center">1</td>
  <td class="text-center">2570</td>
  <td style="max-width: 300px;" class="text-truncate">อบรมทดสอบ</td>
  <td class="text-center">อบรม</td>
  <td class="text-center">24 พ.ย. 2569</td>
  <td class="text-center"><a href="/devlp/devslf_edit?id=dv1">แก้ไข</a></td>
</tr></table>`;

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
  assert.equal(parseRowCount(MISSION1_FRAGMENT), 1);
  assert.equal(parseRowCount("<div>ไม่มีข้อมูล</div>"), null);
});

test("parseMissionRows maps every mission1 column", () => {
  const rows = parseMissionRows(MISSION1_FRAGMENT);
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

test("parseMissionRows reads mission2 by its own headers", () => {
  const [row] = parseMissionRows(MISSION2_FRAGMENT);
  assert.equal(row.topic, "จัดเวทีประชุม");
  assert.equal(row.supervisorName, "ผู้รับรองทดสอบ");
  assert.equal(row.status, "");
  assert.equal(row.id, "m2");
});

test("parseMissionRows keeps the participant count for mission4", () => {
  const [row] = parseMissionRows(MISSION4_FRAGMENT);
  assert.equal(row.topic, "ประชุมคัดเลือกคณะกรรมการหมู่บ้าน");
  assert.equal(row.participants, "50");
  assert.equal(row.status, "");
});

test("parseMissionRows keeps the place for mission5", () => {
  const [row] = parseMissionRows(MISSION5_FRAGMENT);
  assert.equal(row.topic, "จิตอาสาพัฒนาปรับปรุงภูมิทัศน์");
  assert.equal(row.place, "ถนนสายหลัก");
});

test("parseMissionRows reads the mission6 title column", () => {
  const [row] = parseMissionRows(MISSION6_FRAGMENT);
  assert.equal(row.topic, "คลิปของดีพื้นที่");
  assert.equal(row.recordedBy, "ผู้ดำเนินการทดสอบ");
});

test("parseDevelopmentRows reads the self-development list", () => {
  const rows = parseDevelopmentRows(DEVELOPMENT_FRAGMENT);
  assert.deepEqual(rows, [
    {
      seq: 1,
      year: 2570,
      title: "อบรมทดสอบ",
      category: "อบรม",
      date: "24 พ.ย. 2569",
      id: "dv1",
    },
  ]);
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
