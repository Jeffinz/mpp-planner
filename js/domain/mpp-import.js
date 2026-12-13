// ABOUTME: Fiscal-year import from MPP: turns planner tasks plus MPP mission records into Firestore writes.
// ABOUTME: Pure planning, no DOM or Firestore; MPP wins on bound tasks and nothing is ever deleted.
import { mergeTask } from "./calendar.js";
import { fiscalYearRange } from "./bangkok-time.js";
import { parseMppDate } from "./mpp.js";
import { assembleMission } from "./mpp-form.js";
import { attachmentsFrom } from "./mpp-files.js";
import { effectiveMpp } from "./mpp-sync.js";

export const MAYBE_AT_MPP = "อาจมีอยู่ใน MPP ให้ตรวจ";
// Statuses of a task MPP may hold although the planner never learned its id (round 1).
const MAYBE_SENT = new Set(["sent", "needs_check"]);

/** Hours and minutes of MPP's "HH:mm" or "HH:mm:ss", or "" when the text is neither. */
export function hhmm(time) {
  const match = /^(\d{2}:\d{2})(?::\d{2})?$/.exec(String(time ?? "").trim());
  return match ? match[1] : "";
}

/**
 * The planner slot for a time range. The standard ranges (08:30–12:00, 13:00–16:30,
 * 08:30–16:30) fall out of the same rule: a range across noon is a full day, one ending by
 * noon is the morning, anything else the afternoon.
 */
export function slotForTimes(timeStart, timeEnd) {
  if (timeStart < "12:00" && timeEnd > "12:00") return "FULL_DAY";
  return timeEnd <= "12:00" ? "MORNING" : "AFTERNOON";
}

/**
 * The task fields an MPP record sets: the edit page's date (else the list's), its times and
 * the record's title. Null when the date or a time cannot be read.
 */
export function taskFieldsFromRecord(record) {
  const values = record.values ?? {};
  const date = parseMppDate(values.date_work) ?? parseMppDate(record.dateText);
  const timeStart = hhmm(values.time_b);
  const timeEnd = hhmm(values.time_e);
  if (!date || !timeStart || !timeEnd) return null;
  return { date, timeStart, timeEnd, slot: slotForTimes(timeStart, timeEnd), project: record.title };
}

function isMissionTask(task) {
  return Boolean(task.mpp) && (task.mpp.kind === undefined || task.mpp.kind === "mission");
}

const matchKey = (title, date, type) => JSON.stringify([title, date, Number(type)]);

// The mpp a task bound to `record` carries: MPP's values and files, sent unless a field the
// planner requires is empty there (spec risk 4). Other keys of the stored mpp (sentAt, ...) stay.
function importedMpp(record, fields, stored, now) {
  const kept = { ...stored };
  delete kept.message;
  const { missing } = assembleMission({ type: record.type, task: fields, values: record.values, keepMppTable: true });
  const mpp = {
    ...kept,
    kind: "mission",
    type: record.type,
    mppId: record.mppId,
    values: record.values,
    attachments: attachmentsFrom(record.type, record.attachments ?? []),
    status: missing.length > 0 ? "needs_check" : "sent",
    lastImportedAt: now,
  };
  if (missing.length > 0) mpp.message = `ข้อมูลจาก MPP ไม่ครบ: ${missing.map((field) => field.label).join(", ")}`;
  return mpp;
}

/**
 * Plans one fiscal year's import. `tasks` are the planner's task docs, `records` every MPP
 * mission of the year (read completely before planning), `beYear` the Buddhist-era fiscal year,
 * `now` the import's ISO instant. Returns the writes, each a whole task doc (`id` null for a
 * new task, whose id the caller assigns), and the counts: found (records), updated (tasks bound
 * to a record), created, missing (newly marked), needsCheck (written tasks left needs_check),
 * skipped (records whose date or time cannot be read).
 *
 * A task bound by `mpp.mppId` takes MPP's data. A round-1 task (sent or needs_check, no id) is
 * bound only when its exact title, date and type match one record and that record matches no
 * other task; otherwise it is marked needs_check and its look-alike records are not created.
 * A bound task of the year whose id MPP no longer lists becomes missing. Planner-only tasks
 * are never written, and no task is ever deleted.
 */
export function planImport({ tasks, records, beYear, now }) {
  const { start, end } = fiscalYearRange(beYear);
  const inYear = (task) => typeof task.date === "string" && task.date >= start && task.date <= end;
  const summary = { found: records.length, updated: 0, created: 0, missing: 0, needsCheck: 0, skipped: 0 };
  const writes = [];
  const write = (id, data) => {
    writes.push({ id, data });
    if (data.mpp.status === "needs_check") summary.needsCheck += 1;
  };

  const missionTasks = tasks.filter(isMissionTask);
  const boundTasks = new Map();
  for (const task of missionTasks.filter((candidate) => candidate.mpp.mppId)) {
    boundTasks.set(task.mpp.mppId, [...(boundTasks.get(task.mpp.mppId) ?? []), task]);
  }
  const roundOne = missionTasks.filter(
    (task) => !task.mpp.mppId && MAYBE_SENT.has(effectiveMpp(task.mpp).status) && inYear(task)
  );

  const readable = [];
  for (const record of records) {
    const fields = taskFieldsFromRecord(record);
    if (fields) readable.push({ record, fields });
    else summary.skipped += 1;
  }

  // Round-1 tasks and still-unbound records, grouped by their exact title, date and type.
  const tasksByKey = new Map();
  for (const task of roundOne) {
    const key = matchKey(task.project, task.date, task.mpp.type);
    tasksByKey.set(key, [...(tasksByKey.get(key) ?? []), task]);
  }
  const unbound = readable.filter(({ record }) => !boundTasks.has(record.mppId));
  const recordsByKey = new Map();
  for (const entry of unbound) {
    const key = matchKey(entry.fields.project, entry.fields.date, entry.record.type);
    recordsByKey.set(key, [...(recordsByKey.get(key) ?? []), entry]);
  }

  const boundNow = new Set();
  for (const { record, fields } of readable) {
    for (const task of boundTasks.get(record.mppId) ?? []) {
      write(task.id, mergeTask(task, { ...fields, mpp: importedMpp(record, fields, task.mpp, now) }));
      summary.updated += 1;
    }
  }
  for (const [key, entries] of recordsByKey) {
    const candidates = tasksByKey.get(key) ?? [];
    if (candidates.length === 0) {
      for (const { record, fields } of entries) {
        write(null, { ...fields, mpp: importedMpp(record, fields, null, now) });
        summary.created += 1;
      }
    } else if (candidates.length === 1 && entries.length === 1) {
      const [task] = candidates;
      const { record, fields } = entries[0];
      write(task.id, mergeTask(task, { ...fields, mpp: importedMpp(record, fields, task.mpp, now) }));
      summary.updated += 1;
      boundNow.add(task.id);
    }
  }
  for (const task of roundOne.filter((candidate) => !boundNow.has(candidate.id))) {
    write(task.id, mergeTask(task, { mpp: { ...task.mpp, status: "needs_check", message: MAYBE_AT_MPP } }));
  }

  const listed = new Set(records.map((record) => record.mppId));
  for (const [mppId, bound] of boundTasks) {
    if (listed.has(mppId)) continue;
    for (const task of bound.filter((candidate) => inYear(candidate) && candidate.mpp.status !== "missing")) {
      write(task.id, mergeTask(task, { mpp: { ...task.mpp, status: "missing" } }));
      summary.missing += 1;
    }
  }
  return { writes, summary };
}

const MISSION_TYPES = [1, 2, 3, 4, 5, 6];
// As scripts/mpp-sync.mjs: MPP lists 20 rows a page, so 100 pages hold any real year.
const MAX_PAGES = 100;

// Every row of one type's list for the CE year `yr`. A list that ends short of MPP's own count,
// or a row without an id, fails: a partial list would mark the unlisted tasks missing.
async function listAll(relay, type, yr) {
  const rows = [];
  const seen = new Set();
  let count = null;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const answer = await relay.listMissions({ type, yr, page });
    count = answer.count;
    for (const row of answer.rows) {
      if (!row.id) throw new Error(`MPP list of type ${type} has a row without an id`);
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
    }
    if (answer.rows.length === 0) break;
    if (count !== null && rows.length >= count) break;
  }
  if (count !== null && rows.length < count) {
    throw new Error(`MPP listed ${rows.length} of ${count} missions of type ${type}`);
  }
  return rows;
}

/**
 * Reads every mission of a Buddhist-era fiscal year from MPP through the relay: types 1 to 6,
 * every list page, then each mission's edit-page values and files. A mission deleted between
 * its list row and its detail is left out. Any relay failure rejects the whole read, so the
 * caller writes nothing. `onProgress({type, done, total})` follows each detail.
 */
export async function collectMppRecords({ relay, beYear, onProgress = () => {} }) {
  const yr = beYear - 543;
  const records = [];
  for (const type of MISSION_TYPES) {
    const rows = await listAll(relay, type, yr);
    for (const [index, row] of rows.entries()) {
      const detail = await relay.missionDetail({ type, id: row.id });
      if (detail.status !== "not_found") {
        records.push({
          kind: "mission",
          type,
          mppId: row.id,
          title: detail.title || row.title,
          dateText: row.dateText,
          values: detail.values,
          attachments: detail.attachments,
        });
      }
      onProgress({ type, done: index + 1, total: rows.length });
    }
  }
  return records;
}

/**
 * Every MPP holiday row dated inside a Buddhist-era fiscal year. The year runs October to
 * September, so it spans two CE years and both lists are read; `planHolidayImport` drops the
 * rows outside the range. Any relay failure rejects, so the caller writes nothing.
 */
export async function collectMppHolidays({ relay, beYear }) {
  const { start, end } = fiscalYearRange(beYear);
  const rows = [];
  const seen = new Set();
  for (const yr of [start.slice(0, 4), end.slice(0, 4)]) {
    for (const row of (await relay.listHolidays({ yr })).rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
    }
  }
  return rows;
}
