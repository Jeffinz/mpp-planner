// ABOUTME: Fiscal-year import from MPP: turns planner tasks plus MPP mission records into Firestore writes.
// ABOUTME: Pure planning, no DOM or Firestore; MPP wins on bound tasks and deletes the ones it no longer lists.
import { mergeTask } from "./calendar.js";
import { fiscalYearRange } from "./bangkok-time.js";
import { parseMppDate } from "./mpp.js";
import { assembleDevelopment, assembleMission } from "./mpp-form.js";
import { attachmentsFrom, developmentAttachmentsFrom } from "./mpp-files.js";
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
 * the record's title. Null when the date or a time cannot be read. A course reads its start and
 * end dates and sets `endDate` only when that is after the start.
 */
export function taskFieldsFromRecord(record) {
  const values = record.values ?? {};
  if (record.kind === "development") return courseFields(record, values);
  const date = parseMppDate(values.date_work) ?? parseMppDate(record.dateText);
  const timeStart = hhmm(values.time_b);
  const timeEnd = hhmm(values.time_e);
  if (!date || !timeStart || !timeEnd) return null;
  return { date, timeStart, timeEnd, slot: slotForTimes(timeStart, timeEnd), project: record.title };
}

function courseFields(record, values) {
  const date = parseMppDate(values.start_date) ?? parseMppDate(record.dateText);
  const timeStart = hhmm(values.time_b);
  const timeEnd = hhmm(values.time_e);
  if (!date || !timeStart || !timeEnd) return null;
  const fields = { date, timeStart, timeEnd, slot: slotForTimes(timeStart, timeEnd), project: values.dev_name || record.title };
  const endDate = parseMppDate(values.end_date);
  if (endDate && endDate > date) fields.endDate = endDate;
  return fields;
}

/** The newest `mpp.lastImportedAt` among tasks and holidays (ISO instants compare as text), or null when none was imported. */
export function lastImportedAt(docs) {
  let newest = null;
  for (const doc of docs) {
    const at = doc.mpp?.lastImportedAt;
    if (at && (newest === null || at > newest)) newest = at;
  }
  return newest;
}

function isMissionTask(task) {
  return Boolean(task.mpp) && (task.mpp.kind === undefined || task.mpp.kind === "mission");
}

// A course matches only a course; a mission only a mission of its type.
const typeOf = (mpp) => (mpp.kind === "development" ? "development" : Number(mpp.type));
const matchKey = (title, date, type) => JSON.stringify([title, date, type]);

const isCourse = (record) => record.kind === "development";
const isCourseTask = (task) => task.mpp?.kind === "development";
// A mission and a course are different MPP tables, so their ids are separate id spaces.
const boundKey = (kind, mppId) => `${kind ?? "mission"}:${mppId}`;

// The mpp a task bound to `record` carries: MPP's values and files, sent unless a field the
// planner requires is empty there (spec risk 4). Other keys of the stored mpp (sentAt, ...) stay.
function importedMpp(record, fields, stored, now) {
  const kept = { ...stored };
  delete kept.message;
  const course = isCourse(record);
  const { missing } = course
    ? assembleDevelopment({ task: fields, values: record.values })
    : assembleMission({ type: record.type, task: fields, values: record.values, keepMppTable: true });
  const mpp = {
    ...kept,
    ...(course ? { kind: "development" } : { kind: "mission", type: record.type }),
    mppId: record.mppId,
    values: record.values,
    attachments: course
      ? developmentAttachmentsFrom(record.attachments ?? [])
      : attachmentsFrom(record.type, record.attachments ?? []),
    status: missing.length > 0 ? "needs_check" : "sent",
    lastImportedAt: now,
  };
  // The list row's signature lets a light run skip the detail read of an unchanged row.
  if (record.listTitle !== undefined) mpp.listRow = { title: record.listTitle, dateText: record.dateText };
  if (missing.length > 0) mpp.message = `ข้อมูลจาก MPP ไม่ครบ: ${missing.map((field) => field.label).join(", ")}`;
  return mpp;
}

// A task taking MPP's data. A course MPP now holds for one day is no band, so its old end date goes.
function boundTaskData(task, record, fields, now) {
  const data = mergeTask(task, { ...fields, mpp: importedMpp(record, fields, task.mpp, now) });
  if (isCourse(record) && !fields.endDate) delete data.endDate;
  return data;
}

/**
 * Plans one fiscal year's import. `tasks` are the planner's task docs, `records` every MPP
 * mission of the year (read completely before planning), `beYear` the Buddhist-era fiscal year,
 * `now` the import's ISO instant. `listed` is every `{ kind, mppId }` MPP's lists hold; it defaults
 * to `records`, and a light run passes only its re-read rows as `records`. Returns the writes,
 * each a whole task doc (`id` null for a new task, whose id the caller assigns), the `deletes`
 * (task ids), and the counts: found (records), updated (tasks bound to a record), created,
 * deleted, needsCheck (written tasks left needs_check), skipped (records whose date or time
 * cannot be read).
 *
 * A task bound by `mpp.mppId` takes MPP's data. A round-1 task (sent or needs_check, no id) is
 * bound only when its exact title, date and type match one record and that record matches no
 * other task (a course without an id is matched the same way by title and start date); otherwise it is marked needs_check and its look-alike records are not created.
 * A bound task of the year that MPP no longer lists is deleted. A bound task with a send in
 * flight (`sending`) is never written or deleted. Planner-only tasks are never touched. An empty
 * `listed` while bound tasks exist in the year throws: MPP then more likely failed than emptied.
 */
export function planImport({ tasks, records, listed = records, beYear, now }) {
  const { start, end } = fiscalYearRange(beYear);
  const inYear = (task) => typeof task.date === "string" && task.date >= start && task.date <= end;
  const summary = { found: records.length, updated: 0, created: 0, deleted: 0, needsCheck: 0, skipped: 0 };
  const writes = [];
  const deletes = [];
  const write = (id, data) => {
    writes.push({ id, data });
    if (data.mpp.status === "needs_check") summary.needsCheck += 1;
  };

  const missionTasks = tasks.filter(isMissionTask);
  const boundTasks = new Map();
  for (const task of [...missionTasks, ...tasks.filter(isCourseTask)].filter((candidate) => candidate.mpp.mppId)) {
    const key = boundKey(task.mpp.kind, task.mpp.mppId);
    boundTasks.set(key, [...(boundTasks.get(key) ?? []), task]);
  }
  const sending = (task) => task.mpp.status === "sending";
  if (listed.length === 0 && [...boundTasks.values()].flat().some(inYear)) {
    throw new Error("MPP listed no rows although the planner holds bound tasks of this year");
  }
  // Tasks MPP may hold although the planner never learned their id: round-1 missions, and courses
  // whose id lookup after the create found no single row.
  const roundOne = [...missionTasks, ...tasks.filter(isCourseTask)].filter(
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
    const key = matchKey(task.project, task.date, typeOf(task.mpp));
    tasksByKey.set(key, [...(tasksByKey.get(key) ?? []), task]);
  }
  const unbound = readable.filter(({ record }) => !boundTasks.has(boundKey(record.kind, record.mppId)));
  const recordsByKey = new Map();
  for (const entry of unbound) {
    const key = matchKey(entry.fields.project, entry.fields.date, typeOf(entry.record));
    recordsByKey.set(key, [...(recordsByKey.get(key) ?? []), entry]);
  }

  const boundNow = new Set();
  for (const { record, fields } of readable) {
    for (const task of (boundTasks.get(boundKey(record.kind, record.mppId)) ?? []).filter((candidate) => !sending(candidate))) {
      write(task.id, boundTaskData(task, record, fields, now));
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
      write(task.id, boundTaskData(task, record, fields, now));
      summary.updated += 1;
      boundNow.add(task.id);
    }
  }
  for (const task of roundOne.filter((candidate) => !boundNow.has(candidate.id))) {
    write(task.id, mergeTask(task, { mpp: { ...task.mpp, status: "needs_check", message: MAYBE_AT_MPP } }));
  }

  const listedKeys = new Set(listed.map((row) => boundKey(row.kind, row.mppId)));
  for (const [key, bound] of boundTasks) {
    if (listedKeys.has(key)) continue;
    for (const task of bound.filter((candidate) => inYear(candidate) && !sending(candidate))) {
      deletes.push(task.id);
      summary.deleted += 1;
    }
  }
  return { writes, deletes, summary };
}

const MISSION_TYPES = [1, 2, 3, 4, 5, 6];
// As scripts/mpp-sync.mjs: MPP lists 20 rows a page, so 100 pages hold any real year.
const MAX_PAGES = 100;

// Every row of one type's list for the CE year `yr`. A list that ends short of MPP's own count,
// or a row without an id, fails: a partial list would mark the unlisted tasks missing.
async function listAll(list, type, yr) {
  const rows = [];
  const seen = new Set();
  let count = null;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const answer = await list({ yr, page });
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
 * Every row of MPP's lists for a Buddhist-era fiscal year: missions of types 1 to 6, then the
 * self-development courses, every list page and no detail. Any relay failure rejects.
 */
export async function listMppRows({ relay, beYear }) {
  const yr = beYear - 543;
  const rows = [];
  for (const type of MISSION_TYPES) {
    const missions = await listAll((query) => relay.listMissions({ type, ...query }), type, yr);
    for (const row of missions) rows.push({ kind: "mission", type, id: row.id, title: row.title, dateText: row.dateText });
  }
  const courses = await listAll((query) => relay.listDevelopment(query), "development", yr);
  for (const row of courses) rows.push({ kind: "development", id: row.id, title: row.title, dateText: row.dateText });
  return rows;
}

// Progress groups: a mission type, or "development".
const groupOf = (row) => (row.kind === "development" ? "development" : row.type);

/**
 * Reads the edit-page values and files of the given list rows. A record deleted between its list
 * row and its detail is left out. Any relay failure rejects the whole read, so the caller writes
 * nothing. `onProgress({type, done, total})` follows each detail; `total` counts the given rows
 * of that group. Each record keeps its list row's title as `listTitle`.
 */
export async function readMppRecords({ relay, rows, onProgress = () => {} }) {
  const totals = new Map();
  for (const row of rows) totals.set(groupOf(row), (totals.get(groupOf(row)) ?? 0) + 1);
  const done = new Map();
  const records = [];
  for (const row of rows) {
    const course = row.kind === "development";
    const detail = course
      ? await relay.developmentForm({ id: row.id })
      : await relay.missionDetail({ type: row.type, id: row.id });
    if (detail.status !== "not_found") {
      records.push({
        kind: row.kind,
        ...(course ? {} : { type: row.type }),
        mppId: row.id,
        title: course ? row.title : detail.title || row.title,
        listTitle: row.title,
        dateText: row.dateText,
        values: detail.values,
        attachments: detail.attachments,
      });
    }
    const group = groupOf(row);
    done.set(group, (done.get(group) ?? 0) + 1);
    onProgress({ type: group, done: done.get(group), total: totals.get(group) });
  }
  return records;
}

/**
 * The list rows whose detail a light run must read: a row no task is bound to, or one whose
 * bound task has no stored list signature or a different one (title or date text changed).
 */
export function rowsToRead({ rows, tasks }) {
  const boundTasks = new Map();
  for (const task of tasks.filter((candidate) => candidate.mpp?.mppId)) {
    const key = boundKey(task.mpp.kind, task.mpp.mppId);
    boundTasks.set(key, [...(boundTasks.get(key) ?? []), task]);
  }
  return rows.filter((row) => {
    const bound = boundTasks.get(boundKey(row.kind, row.id));
    if (!bound) return true;
    return bound.some(({ mpp }) => mpp.listRow?.title !== row.title || mpp.listRow?.dateText !== row.dateText);
  });
}

/**
 * Reads every mission of a Buddhist-era fiscal year from MPP through the relay: the lists, then
 * each record's edit-page values and files. See `listMppRows` and `readMppRecords`.
 */
export async function collectMppRecords({ relay, beYear, onProgress = () => {} }) {
  const rows = await listMppRows({ relay, beYear });
  return readMppRecords({ relay, rows, onProgress });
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
