import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getFirestore,
  connectFirestoreEmulator,
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  deleteField,
  onSnapshot,
  runTransaction,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import {
  getAuth,
  connectAuthEmulator,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";
import { chunk } from "./domain/chunk.js";
import { buildOperations, dropChangedDocs } from "./domain/sync-writes.js";
import { prepareSync } from "./domain/mpp-autosync.js";
import { backupFileName, buildBackup } from "./domain/sync-backup.js";
import { LEASE_MS, SYNC_INTERVAL_MS, claimLease, finishRecord } from "./domain/sync-lease.js";
import { createRelayClient } from "./domain/mpp-relay-client.js";
import {
  assembleDevelopment,
  assembleDevelopmentEdit,
  assembleEdit,
  assembleMission,
  appliesTo,
  autoFieldNames,
  fieldsOf,
} from "./domain/mpp-form.js";
import * as calendar from "./domain/calendar.js";
import { initShell, setFestive } from "./shell.js";
import { courseBandsIn, courseRangeText } from "./domain/development.js";
import { MPP_TYPES } from "./domain/mpp.js";
import { buildTemplate, seedFromTemplate } from "./domain/templates.js";
import { bangkokToday, bangkokYearMonth, thaiStamp } from "./domain/bangkok-time.js";
import { HOLIDAY_DETAIL, holidayRemovePlan, holidayStatusText } from "./domain/mpp-holidays.js";
import {
  EDIT_FILE_TYPES,
  attachmentsFrom,
  canAddFiles,
  developmentAttachmentsFrom,
  developmentFileRules,
  fileProblem,
  missionFileRule,
} from "./domain/mpp-files.js";
import {
  OTHER_PERSON,
  STAKEHOLDER_COLUMNS,
  STAKEHOLDER_COLUMN_LABELS,
  stakeholderOptions,
  stakeholderRows,
} from "./domain/stakeholders.js";
import {
  editValues,
  effectiveMpp,
  keepsMppTable,
  mppDeletePlan,
  mppEditStatus,
  mppSaveAction,
} from "./domain/mpp-sync.js";
import {
  SLOTS,
  pad,
  ymd,
  thaiTimeRange,
  thaiDate,
  isWeekend,
  mergeTask,
} from "./domain/calendar.js";

// "?emulators" in the URL points the app at the local Firebase emulators (see
// firebase.json) under a demo project, so e2e tests never touch real data.
const useEmulators = new URLSearchParams(location.search).has("emulators");
const firebaseApp = initializeApp(
  useEmulators ? { ...firebaseConfig, projectId: "demo-mpp-planner" } : firebaseConfig,
);
const db = getFirestore(firebaseApp);
const auth = getAuth(firebaseApp);
if (useEmulators) {
  connectFirestoreEmulator(db, "127.0.0.1", 4180);
  connectAuthEmulator(auth, "http://127.0.0.1:4183", { disableWarnings: true });
}

// The calendar opens on Bangkok's month wherever the browser runs.
const opening = bangkokYearMonth();
const state = {
  year: opening.year,
  month: opening.month, // 0-based
  tasks: [],
  holidays: new Map(), // weekday holiday docs by "YYYY-MM-DD" (the doc id): {date, source?, mpp?}
  workdays: new Set(), // weekend days the user has marked as working days
  templates: [], // saved task templates, sorted by name; kept out of COLLECTIONS so they never gate the first render
  selected: null, // ISO date picked in the calendar, or null
  filterType: null, // mission type (0-6) the sidebar dims the rest to, or null
  onlyUnsent: false, // dim tasks MPP already holds
  loaded: new Set(), // collections whose first snapshot (or error) has arrived
};
const COLLECTIONS = ["tasks", "holidays", "workdays"];

// ---------- helpers ----------

const $ = (id) => document.getElementById(id);
const monthPrefix = () => `${state.year}-${pad(state.month + 1)}`;
// state holds {tasks, holidays, workdays}, so it serves as the calendar for the domain rules.
const isRest = (iso) => calendar.isRest(iso, state);
const tasksOn = (iso) => calendar.tasksOn(state.tasks, iso);
const addBlockReason = (iso, slot, excludeId) =>
  calendar.addBlockReason(state, iso, slot, excludeId);

// Builds DOM nodes with textContent, so user-entered text is never parsed as HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(
    ...children
      .flat()
      .filter((c) => c !== null && c !== undefined && c !== false),
  );
  return node;
}

function showModal(id, open) {
  if (!open) closeDatePicker({ restoreFocus: false });
  const modal = $(id);
  if (open) {
    if (!modal.open) modal.showModal();
  } else {
    if (modal.open) modal.close();
  }
}

// In-page confirm dialog — replaces browser confirm() so the UI stays consistent.
function confirmDialog(message) {
  return new Promise((resolve) => {
    $("confirm-msg").textContent = message;
    const modal = $("confirm-modal");
    modal.showModal();

    function finish(result) {
      resolve(result);
      if (modal.open) modal.close();
    }
    // Prevent the browser from auto-closing on Escape before we resolve the promise.
    modal.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); }, { once: true });
    $("confirm-ok").addEventListener("click", () => finish(true), { once: true });
    $("confirm-cancel").addEventListener("click", () => finish(false), { once: true });
  });
}

let toastTimer;
function toast(message, kind = "ok") {
  const node = $("toast");
  $("toast-msg").textContent = message;
  node.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("show"), 3000);
}

// Runs a Firestore write and reports failure to the user instead of failing silently.
async function persist(action, successMessage, onDone) {
  try {
    await action();
    onDone?.();
    toast(successMessage);
  } catch (err) {
    console.error(err);
    toast("บันทึกไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง", "error");
  }
}

// ---------- rendering ----------

function render() {
  // Until every collection has answered once, an empty calendar would look like lost data.
  const loading = !COLLECTIONS.every((name) => state.loaded.has(name));
  $("loading").hidden = !loading;
  document.querySelector(".calendar").hidden = loading;
  $("month-hero").hidden = loading;
  $("list").hidden = loading;
  $("course-bands").hidden = loading;
  setFestive(state.month);
  if (loading) return;
  renderCourseBands();
  renderSideFilters();
  renderHero();
  renderGrid();
  renderDayPanel();
  renderList();
  if ($("holiday-modal").open) renderHolidayList();
  if ($("settings-modal").open) renderSyncLast();
}

// A course of several days has no slot, so it shows as one strip above the grid, in every month it touches.
function renderCourseBands() {
  $("course-bands").replaceChildren(...courseBandsIn(state.tasks, state.year, state.month).map(courseBand));
}

function courseBand(task) {
  const marker = mppNodeClass(task);
  const parts = ["หลักสูตร", task.project, courseRangeText(task.date, task.endDate), mppStatusText(effectiveMpp(task.mpp))];
  return el(
    "button",
    {
      type: "button",
      class: `course-band${marker ? ` ${marker}` : ""}${dims(task) ? " dim" : ""}`,
      onclick: () => openTaskModal(task.id),
    },
    parts.filter(Boolean).join(" · "),
  );
}

// Weeks are separate rounded sheets of seven cells; the last week is padded to seven.
function renderGrid() {
  const grid = $("grid");
  grid.replaceChildren();
  const today = bangkokToday();
  const isos = calendar.monthCells(state.year, state.month);
  while (isos.length % 7 !== 0) isos.push(null);

  for (let start = 0; start < isos.length; start += 7) {
    grid.append(
      el("div", { class: "week" }, ...isos.slice(start, start + 7).map((iso) => dayCell(iso, today))),
    );
  }
}

function dayCell(iso, today) {
  if (!iso) return el("div", { class: "cell pad" });
  const rest = isRest(iso);
  const items = tasksOn(iso);
  const holiday = state.holidays.get(iso);
  const classes = ["cell"];
  if (rest) classes.push("rest");
  if (holiday) classes.push("holiday");
  if (iso === today) classes.push("today");
  if (iso === state.selected) classes.push("selected");
  const cell = el(
    "div",
    { class: classes.join(" "), "data-iso": iso },
    el(
      "div",
      { class: "cell-head" },
      el(
        "button",
        { type: "button", class: "daynum", title: "ดูรายละเอียดของวัน", onclick: () => selectDay(iso) },
        String(Number(iso.slice(8))),
      ),
      iso === today ? el("span", { class: "today-mark" }, "วันนี้") : null,
      rest ? null : loadGauge(iso),
    ),
    holiday ? el("span", { class: "holiday-pill", title: holiday.name ?? "วันหยุด" }, holiday.name || "วันหยุด") : null,
    el("div", { class: "items" }, ...items.map(badge)),
  );
  cell.addEventListener("click", (event) => {
    if (event.target.closest("button")) return;
    selectDay(iso);
  });
  return cell;
}

// The day's two halves as two squares, filled when a task holds that half; "เต็ม" when both are.
function loadGauge(iso) {
  const load = calendar.dayLoad(state.tasks, iso);
  if (!load.morning && !load.afternoon) return null;
  return el(
    "span",
    { class: "gauge", title: load.full ? "เต็มวัน" : load.morning ? "มีงานช่วงเช้า" : "มีงานช่วงบ่าย" },
    el("i", { class: load.morning ? "on" : "" }),
    el("i", { class: load.afternoon ? "on" : "" }),
    load.full ? el("em", {}, "เต็ม") : null,
  );
}

// Month summary: how many working days are full, how many can still take work, one cell per day.
function renderHero() {
  const load = calendar.monthLoad(state, state.year, state.month);
  const prefix = monthPrefix();
  const monthTasks = state.tasks.filter((t) => t.date.startsWith(prefix) && !calendar.isCourseBand(t));
  const sent = monthTasks.filter((t) => t.mpp && effectiveMpp(t.mpp).status === "sent").length;
  const today = bangkokToday();
  $("month-hero").replaceChildren(
    el(
      "div",
      { class: "hero-counts" },
      el("div", { class: "hero-n" }, el("b", {}, String(load.full)), el("span", {}, "วันเต็มแล้ว")),
      el(
        "div",
        { class: "hero-n hero-free" },
        el("b", {}, String(load.free + load.half)),
        el("span", {}, "วันที่ยังรับงานได้"),
        el("small", {}, `ว่างทั้งวัน ${load.free} · ว่างครึ่งวัน ${load.half}`),
      ),
    ),
    el(
      "div",
      { class: "hero-bars" },
      el(
        "div",
        { class: "hero-bar", role: "list", "aria-label": "ภาระงานรายวัน" },
        ...load.days.map(({ iso, load: day }) => {
          const kind = day.full ? "full" : day.morning || day.afternoon ? "half" : "free";
          const label = { full: "เต็ม", half: "ว่างครึ่งวัน", free: "ว่าง" }[kind];
          return el(
            "div",
            { class: "hero-day", role: "listitem" },
            el("button", {
              type: "button",
              class: `hero-seg ${kind}${iso === today ? " today" : ""}`,
              title: `${thaiDate(iso)} · ${label}`,
              "aria-label": `${thaiDate(iso)} ${label}`,
              onclick: () => selectDay(iso),
            }),
            el("span", {}, String(Number(iso.slice(8)))),
          );
        }),
      ),
      el(
        "p",
        { class: "hero-legend" },
        el("span", { class: "key full" }, "เต็มวัน"),
        el("span", { class: "key half" }, "มีงานครึ่งวัน"),
        el("span", { class: "key free" }, "ว่าง"),
        el(
          "span",
          { class: "hero-foot" },
          `วันทำการ ${load.days.length} วัน (ไม่นับเสาร์–อาทิตย์และวันหยุด) · งาน ${monthTasks.length} · ส่งแล้ว ${sent}`,
        ),
      ),
    ),
  );
}

// The grid is rebuilt on every change, so the day number the user activated is gone afterwards:
// put keyboard focus back on that day's number, whether the panel opened or closed.
function selectDay(iso) {
  const target = iso ?? state.selected;
  state.selected = iso && state.selected !== iso ? iso : null;
  renderGrid();
  renderDayPanel();
  if (target) document.querySelector(`.cell[data-iso="${target}"] .daynum`)?.focus();
}

const PANEL_SLOTS = [
  ["MORNING", "ช่วงเช้า"],
  ["AFTERNOON", "ช่วงบ่าย"],
  ["FULL_DAY", "ทั้งวัน"],
];

// The right-hand panel for the selected day: its tasks by slot, an add button per half, and the
// rest-day toggle. Hidden (and the column collapsed) while no day is selected.
function renderDayPanel() {
  const panel = $("day-panel");
  const iso = state.selected;
  const shown = Boolean(iso) && iso.startsWith(monthPrefix());
  if (!shown) state.selected = null;
  $("shell").classList.toggle("has-panel", shown);
  panel.hidden = !shown;
  if (!shown) return;

  const items = tasksOn(iso);
  const holiday = state.holidays.get(iso);
  const rest = isRest(iso);
  const sections = PANEL_SLOTS.map(([slot, label]) => {
    const tasks = items.filter((t) => t.slot === slot);
    if (slot === "FULL_DAY" && tasks.length === 0) return null;
    const blocked = slot === "FULL_DAY" ? true : addBlockReason(iso, slot);
    return el(
      "section",
      { class: "panel-slot" },
      el("h3", {}, label),
      ...tasks.map(panelCard),
      !rest && !blocked
        ? el(
            "button",
            { type: "button", class: "panel-add", onclick: () => openTaskModal(null, iso, slot) },
            `+ เพิ่มงาน${label}`,
          )
        : null,
    );
  });

  panel.replaceChildren(
    ...[
    el(
      "div",
      { class: "panel-head" },
      el("h2", {}, thaiDate(iso)),
      el("button", { type: "button", class: "icon", id: "day-close", "aria-label": "ปิดรายละเอียดของวัน", onclick: () => selectDay(null) }, "✕"),
    ),
    holiday
      ? el("p", { class: "panel-banner" }, holiday.name ? `วันหยุด · ${holiday.name}` : "วันหยุด")
      : rest
        ? el("p", { class: "panel-banner" }, "วันหยุดสุดสัปดาห์")
        : null,
    ...sections,
    el("button", { type: "button", class: "ghost wide", id: "day-toggle-rest", onclick: () => toggleRest(iso) }, dayToggleLabel(iso)),
    ].filter(Boolean),
  );
}

function panelCard(task) {
  const marker = mppNodeClass(task);
  return el(
    "button",
    {
      type: "button",
      class: `panel-card${marker ? ` ${marker}` : ""}${calendar.isSentToMpp(task) ? "" : " unsent"}${dims(task) ? " dim" : ""}`,
      style: `--type: ${typeColor(task)}`,
      onclick: () => openTaskModal(task.id),
    },
    el("span", { class: "time" }, thaiTimeRange(task)),
    el("span", { class: "proj" }, el("i", { class: "dot", "aria-hidden": "true" }), el("span", {}, task.project)),
    mppMarkerNode(task),
  );
}

function dayToggleLabel(iso) {
  if (state.holidays.has(iso)) return "ยกเลิกวันหยุด";
  if (isWeekend(iso))
    return state.workdays.has(iso) ? "ตั้งเป็นวันหยุด" : "ตั้งเป็นวันทำงาน";
  return "ตั้งเป็นวันหยุด";
}

// Why the day rules would refuse this task today: an import may land a task on a holiday. A
// course of several days is a band and takes no slot, so it has none.
function conflictReason(task) {
  return task.endDate ? null : addBlockReason(task.date, task.slot, task.id);
}

const dims = (task) => !calendar.matchesFilter(task, { type: state.filterType, unsent: state.onlyUnsent });

// Sidebar: dim the calendar to one mission type, or to tasks MPP has not received.
function renderSideFilters() {
  const counts = calendar.filterCounts(state.tasks, monthPrefix());
  const types = [...Object.entries(MPP_TYPES).map(([n, label]) => [Number(n), label]), [0, "การพัฒนาตนเอง"]];
  const pick = (type) => {
    state.filterType = state.filterType === type ? null : type;
    render();
  };
  $("side-filters").replaceChildren(
    el("h2", { class: "side-h" }, "กรองตามประเภท"),
    ...types.map(([type, label]) =>
      el(
        "button",
        {
          type: "button",
          class: "filter-row",
          style: `--type: ${type === 0 ? "var(--t0)" : `var(--t${type})`}`,
          "aria-pressed": String(state.filterType === type),
          onclick: () => pick(type),
        },
        el("i", { class: "dot", "aria-hidden": "true" }),
        el("span", { class: "nm" }, label),
        el("b", {}, String(counts.byType.get(type) ?? 0)),
      ),
    ),
    el(
      "button",
      {
        type: "button",
        class: "filter-row unsent-row",
        "aria-pressed": String(state.onlyUnsent),
        onclick: () => {
          state.onlyUnsent = !state.onlyUnsent;
          render();
        },
      },
      el("i", { class: "dot hollow", "aria-hidden": "true" }),
      el("span", { class: "nm" }, "ยังไม่ส่ง MPP"),
      el("b", {}, String(counts.unsent)),
    ),
  );
}

function typeColor(task) {
  const type = calendar.taskType(task);
  return type ? `var(--t${type})` : "var(--t0)";
}

// A task row in the calendar: start time over the name, a dot in the mission type's colour
// (hollow while MPP has not heard of the task) and the MPP status marker.
function badge(task) {
  const slot = SLOTS[task.slot] ?? SLOTS.MORNING;
  const marker = mppNodeClass(task);
  const conflict = conflictReason(task);
  return el(
    "button",
    {
      type: "button",
      class: `badge ${slot.cls}${marker ? ` ${marker}` : ""}${calendar.isSentToMpp(task) ? "" : " unsent"}${conflict ? " conflict" : ""}${dims(task) ? " dim" : ""}`,
      style: `--type: ${typeColor(task)}`,
      title: conflict ?? task.project,
      onclick: () => openTaskModal(task.id),
    },
    el("span", { class: "time" }, task.timeStart.replace(":", ".")),
    el("span", { class: "proj" }, el("i", { class: "dot", "aria-hidden": "true" }), el("span", {}, task.project)),
    mppMarkerNode(task),
  );
}

function renderList() {
  const list = $("list");
  list.replaceChildren();

  const days = new Date(state.year, state.month + 1, 0).getDate();
  for (let d = 1; d <= days; d++) {
    const iso = ymd(state.year, state.month, d);
    const items = tasksOn(iso);

    if (items.length > 0) {
      items.forEach((task) => list.append(listRow(iso, task)));
    } else if (state.holidays.has(iso)) {
      list.append(
        el(
          "button",
          {
            type: "button",
            class: "row rest-row",
            onclick: () => toggleRest(iso),
          },
          el("span", {}, `${thaiDate(iso)} · วันหยุด`),
          el("span", { class: "accent" }, "เปลี่ยนสถานะ"),
        ),
      );
    } else if (isRest(iso)) {
      list.append(
        el(
          "div",
          { class: "row rest-row static" },
          el("span", {}, `${thaiDate(iso)} · วันหยุดสุดสัปดาห์`),
        ),
      );
    } else {
      list.append(
        el(
          "button",
          {
            type: "button",
            class: "row empty",
            onclick: () => openTaskModal(null, iso),
          },
          el("span", {}, `${thaiDate(iso)} · ว่าง`),
          el("span", { class: "accent" }, "+ เพิ่มงาน"),
        ),
      );
    }
  }
}

function listRow(iso, task) {
  const slot = SLOTS[task.slot] ?? SLOTS.MORNING;
  const marker = mppNodeClass(task);
  const conflict = conflictReason(task);
  return el(
    "button",
    {
      type: "button",
      class: `row ${slot.cls}${marker ? ` ${marker}` : ""}${conflict ? " conflict" : ""}`,
      title: conflict,
      onclick: () => openTaskModal(task.id),
    },
    el(
      "div",
      {},
      el(
        "small",
        {},
        `${thaiDate(iso)} · ${slot.label} · ${thaiTimeRange(task)}`,
      ),
      el("strong", {}, task.project),
      mppMarkerNode(task),
    ),
  );
}


function populateYears() {
  const select = $("select-year");
  select.replaceChildren();
  for (const y of calendar.yearOptions(Number(bangkokToday().slice(0, 4)), state.year)) {
    select.append(el("option", { value: y }, String(y + 543)));
  }
}

function syncMonthControls() {
  populateYears();
  $("select-month").value = state.month;
  $("select-year").value = state.year;
}

function shiftMonth(delta) {
  const next = new Date(state.year, state.month + delta, 1);
  state.year = next.getFullYear();
  state.month = next.getMonth();
  syncMonthControls();
  render();
}

// ---------- Thai date fields ----------
// The text field shows dd/mm/BE; callers only ever see CE ISO dates.

function writeThaiDate(id, iso) {
  const input = $(id);
  input.value = iso ? calendar.formatThaiInput(iso) : "";
  input.setCustomValidity("");
}

// Returns the CE ISO date in the field, or null after showing the user why not.
function readThaiDate(id) {
  const input = $(id);
  const iso = calendar.parseThaiDate(input.value);
  if (!iso) {
    input.setCustomValidity(
      "กรอกวันที่เป็น วว/ดด/ปปปป ปี พ.ศ. เช่น 10/11/2569",
    );
    input.reportValidity();
    return null;
  }
  input.setCustomValidity("");
  return iso;
}

// A time field is an hour select and a minute select, so it always shows 24-hour numbers
// whatever the browser locale. Its value is the stored "HH:MM".
function fillTimeSelects() {
  const options = (count) =>
    Array.from({ length: count }, (_, n) => el("option", { value: calendar.pad(n) }, calendar.pad(n)));
  for (const id of ["task-time-start", "task-time-end"]) {
    $(`${id}-h`).replaceChildren(...options(24));
    $(`${id}-m`).replaceChildren(...options(60));
  }
}

function writeTime(id, hhmm) {
  const [h, m] = hhmm.split(":");
  $(`${id}-h`).value = h;
  $(`${id}-m`).value = m;
}

function readTime(id) {
  return `${$(`${id}-h`).value}:${$(`${id}-m`).value}`;
}

// One popup month picker, shared by every Thai date field. It shows BE years,
// which the browser's own date picker cannot.
const WEEKDAYS_SHORT = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const picker = { node: null, input: null, button: null, year: 0, month: 0 };

function closeDatePicker({ restoreFocus = true } = {}) {
  if (!picker.node) return;
  picker.node.remove();
  picker.node = null;
  if (restoreFocus) picker.button.focus();
}

function shiftPickerMonth(delta) {
  const next = new Date(picker.year, picker.month + delta, 1);
  picker.year = next.getFullYear();
  picker.month = next.getMonth();
  renderDatePicker();
}

function renderDatePicker() {
  const selected = calendar.parseThaiDate(picker.input.value);
  const todayIso = bangkokToday();
  const days = calendar.monthCells(picker.year, picker.month).map((iso) => {
    if (!iso) return el("span");
    const classes = ["dp-day"];
    if (iso === selected) classes.push("selected");
    if (iso === todayIso) classes.push("today");
    return el(
      "button",
      {
        type: "button",
        class: classes.join(" "),
        "aria-label": thaiDate(iso),
        "aria-pressed": String(iso === selected),
        onclick: () => {
          writeThaiDate(picker.input.id, iso);
          closeDatePicker();
        },
      },
      String(Number(iso.slice(8))),
    );
  });

  picker.node.replaceChildren(
    el(
      "div",
      { class: "dp-head" },
      el("button", { type: "button", class: "icon", "aria-label": "เดือนก่อน", onclick: () => shiftPickerMonth(-1) }, "‹"),
      el("strong", { "aria-live": "polite" }, calendar.thaiMonthYear(picker.year, picker.month)),
      el("button", { type: "button", class: "icon", "aria-label": "เดือนถัดไป", onclick: () => shiftPickerMonth(1) }, "›"),
    ),
    el(
      "div",
      { class: "dp-grid" },
      WEEKDAYS_SHORT.map((w) => el("span", { class: "dp-weekday" }, w)),
      days,
    ),
  );
}

function openDatePicker(input, button) {
  closeDatePicker({ restoreFocus: false });
  const shown = calendar.parseThaiDate(input.value);
  const [y, m] = shown ? shown.split("-").map(Number) : [state.year, state.month + 1];
  Object.assign(picker, { input, button, year: y, month: m - 1 });
  picker.node = el("div", {
    class: "date-popup",
    role: "dialog",
    "aria-label": "เลือกวันที่",
  });
  button.parentElement.append(picker.node);
  renderDatePicker();
  (picker.node.querySelector(".dp-day.selected") ?? picker.node.querySelector(".dp-day")).focus();
}

function bindThaiDateFields() {
  for (const button of document.querySelectorAll("[data-pick]")) {
    const input = $(button.dataset.pick);
    input.addEventListener("input", () => input.setCustomValidity(""));
    button.addEventListener("click", () =>
      picker.node && picker.input === input
        ? closeDatePicker()
        : openDatePicker(input, button),
    );
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && picker.node) {
      e.stopPropagation();
      closeDatePicker();
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (picker.node && !picker.node.parentElement.contains(e.target))
      closeDatePicker({ restoreFocus: false });
  });
}

// ---------- task modal ----------

function applySlotTimes() {
  const slot = SLOTS[$("task-slot").value];
  if (!slot) return;
  writeTime("task-time-start", slot.start);
  writeTime("task-time-end", slot.end);
}

function openTaskModal(taskId = null, date = null, slot = "MORNING") {
  const form = $("task-form");
  form.reset();
  $("btn-delete").hidden = true;
  $("task-save").disabled = false;

  let task = null;
  if (taskId) {
    task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    $("modal-title").textContent = "แก้ไขข้อมูลงาน";
    $("task-id").value = task.id;
    writeThaiDate("task-date", task.date);
    writeThaiDate("task-end-date", task.endDate);
    $("task-slot").value = task.slot;
    writeTime("task-time-start", task.timeStart);
    writeTime("task-time-end", task.timeEnd);
    $("task-project").value = task.project;
    $("btn-delete").hidden = false;
  } else {
    $("modal-title").textContent = "เพิ่มงานใหม่";
    // A hidden input's value survives form.reset(), so clear the previous task's id here.
    $("task-id").value = "";
    writeThaiDate("task-date", date ?? ymd(state.year, state.month, 1));
    writeThaiDate("task-end-date", null);
    $("task-slot").value = slot;
    applySlotTimes();
  }
  setupMppSection(task);
  $("template-row").hidden = Boolean(task);
  renderTemplateOptions();
  showModal("task-modal", true);
  $("task-project").focus();
}

// ---------- task templates ----------

// Toasts and answers false when the task ends at or before it starts.
function endsAfterStart(timeStart, timeEnd) {
  if (timeEnd > timeStart) return true;
  toast("เวลาจบต้องอยู่หลังเวลาเริ่ม", "error");
  return false;
}

function renderTemplateOptions() {
  const select = $("task-template");
  const chosen = select.value;
  select.replaceChildren(el("option", { value: "" }, "ไม่ใช้แม่แบบ"));
  for (const template of state.templates) select.append(el("option", { value: template.id }, template.name));
  select.value = state.templates.some((t) => t.id === chosen) ? chosen : "";
  $("btn-template-delete").hidden = select.value === "";
}

// Fills the new task's project, slot, times and MPP form from the picked template; the date stays.
function pickTemplate() {
  const template = state.templates.find((t) => t.id === $("task-template").value);
  $("btn-template-delete").hidden = !template;
  if (!template) return;
  const seed = seedFromTemplate(template);
  $("task-project").value = seed.project;
  $("task-slot").value = seed.slot;
  writeTime("task-time-start", seed.timeStart);
  writeTime("task-time-end", seed.timeEnd);
  setupMppSection(null, seed.mpp);
}

async function saveTemplate() {
  const project = $("task-project").value.trim();
  if (!project) {
    $("task-project").focus();
    return;
  }
  const timeStart = readTime("task-time-start");
  const timeEnd = readTime("task-time-end");
  if (!endsAfterStart(timeStart, timeEnd)) return;
  const picked = pickedType();
  const template = buildTemplate({
    project,
    slot: $("task-slot").value,
    timeStart,
    timeEnd,
    ...(picked === DEVELOPMENT ? { kind: DEVELOPMENT } : { type: picked }),
    values: readMppValues(),
  });
  try {
    await setDoc(doc(collection(db, "templates")), template);
  } catch (err) {
    console.error(err);
    toast("บันทึกแม่แบบไม่สำเร็จ", "error");
    return;
  }
  toast("บันทึกแม่แบบแล้ว");
}

async function deleteTemplate() {
  const template = state.templates.find((t) => t.id === $("task-template").value);
  if (!template) return;
  if (!await confirmDialog(`ลบแม่แบบ "${template.name}"?`)) return;
  try {
    await deleteDoc(doc(db, "templates", template.id));
  } catch (err) {
    console.error(err);
    toast("ลบแม่แบบไม่สำเร็จ", "error");
  }
}

async function saveTask(event) {
  event.preventDefault();
  const project = $("task-project").value.trim();
  const timeStart = readTime("task-time-start");
  const timeEnd = readTime("task-time-end");

  if (!project) {
    $("task-project").focus();
    return;
  }
  if (!endsAfterStart(timeStart, timeEnd)) return;

  const id = $("task-id").value || doc(collection(db, "tasks")).id;
  $("task-id").value = id; // the MPP status update finds this task by the same id
  const date = readThaiDate("task-date");
  if (!date) return;
  const slot = $("task-slot").value;
  const existing = state.tasks.find((t) => t.id === id);

  const kind = pickedType();
  const isCourse = kind === DEVELOPMENT;
  // A course runs from `date` to its end date; a one-day course keeps no end date of its own.
  let endDate;
  if (isCourse && $("task-end-date").value.trim() !== "") {
    const end = readThaiDate("task-end-date");
    if (!end) return;
    if (end < date) {
      blockMppSave("วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม");
      return;
    }
    if (end > date) endDate = end;
  }

  // Day rules apply when the task is new, or its date or slot changes. A course of several
  // days is a band over the calendar, so it takes no slot.
  if (!endDate && (!existing || existing.date !== date || existing.slot !== slot)) {
    const reason = addBlockReason(date, slot, id);
    if (reason) {
      toast(reason, "error");
      return;
    }
  }

  // The task is the source of truth, so it is saved with the MPP values before any relay call.
  // A task bound to an MPP id is edited there; one at MPP without an id is never sent twice.
  // A create or edit is stored as "sending" until the relay answers, so a reload mid-send
  // reads it as needs_check.
  const stored = existing?.mpp ?? null;
  const previous = stored ? effectiveMpp(stored) : null;
  const action = mppSaveAction(previous);

  // The form is a mission form or the course form, so the task always carries one of them.
  const values = readMppValues();
  const { missing } = isCourse
    ? assembleDevelopment({ task: { date, endDate, timeStart, timeEnd, project }, values })
    : assembleMission({
      type: kind,
      task: { date, timeStart, timeEnd, project },
      values,
      emptyGroups: emptyPersonGroups(),
      keepMppTable: keepsMppTable(action, stored?.values),
    });
  if (missing.length > 0) {
    blockMppSave(`กรอกข้อมูลไม่ครบ: ${missing.map((field) => field.label).join(", ")}`);
    return;
  }
  // Files go to MPP only, never to Firestore, so they are checked before anything is saved.
  const files = pickedFiles(kind);
  const fileError = pickedFileProblem(kind, files);
  if (fileError) {
    blockMppSave(fileError);
    return;
  }
  // A file input cannot be refilled, so a create that failed with files would otherwise be sent
  // again without them; that takes the files picked again or the user's word.
  const unsent = action === "create" ? (stored?.unsentFiles ?? []) : [];
  if (files.length === 0 && unsent.length > 0 && !$("task-files-skip").checked) {
    blockMppSave(unsentFilesNote(unsent));
    return;
  }

  // A course is stored by `kind` alone and a mission by `type` alone, never both.
  const kindFields = isCourse ? { kind: DEVELOPMENT } : { type: kind };
  let mpp = { ...kindFields, values, status: "sending" };
  if (action === "edit") {
    const shown = new Set(mppFieldControls.keys());
    mpp = { ...stored, values: editValues(mppTypeOf(stored), stored.values, values, shown), status: "sending" };
  } else if (action === "local") {
    mpp = { ...stored, values, status: previous.status };
    delete mpp.type;
    delete mpp.kind;
    Object.assign(mpp, kindFields);
  }
  const sending = action !== "local";

  const data = mergeTask(existing, {
    id,
    date,
    slot,
    timeStart,
    timeEnd,
    project,
    mpp,
  });
  if (endDate) data.endDate = endDate;
  else delete data.endDate;
  // The type stays put while MPP works; writeTaskMpp sets the lock again from the answer.
  if (sending) {
    $("task-save").disabled = true;
    $("task-mpp-type").disabled = true;
  }
  try {
    await setDoc(doc(db, "tasks", id), data);
  } catch (err) {
    console.error(err);
    $("task-save").disabled = false;
    lockMppType(Boolean(stored?.mppId));
    toast("บันทึกไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง", "error");
    return;
  }
  toast("บันทึกข้อมูลสำเร็จ");
  if (sending) {
    showMppStatus({ status: "sending" });
    if (action === "edit") await sendTaskEditToMpp(id, data, files);
    else await sendTaskToMpp(id, data, files);
    $("task-save").disabled = false;
    return; // keep the modal open so the send result is visible
  }
  showModal("task-modal", false);
}

// A bound mission is deleted in MPP first; the task goes only once MPP has no such mission,
// so a refused delete never leaves a mission in MPP that the planner no longer shows.
async function deleteTask() {
  const id = $("task-id").value;
  if (!id) return;
  const task = state.tasks.find((t) => t.id === id);
  const stored = task?.mpp ?? null;
  const typeLabel = MPP_TYPES[stored?.type ?? $("task-mpp-type").value];
  const plan = mppDeletePlan(
    { project: task?.project ?? $("task-project").value.trim(), date: task?.date, endDate: task?.endDate, mpp: stored },
    typeLabel,
  );
  if (!await confirmDialog(plan.confirmText)) return;
  if (plan.mode === "mpp") {
    $("btn-delete").disabled = true;
    try {
      const answer = stored.kind === DEVELOPMENT
        ? await relay.deleteDevelopment({ id: stored.mppId })
        : await relay.deleteMission({ type: stored.type, id: stored.mppId });
      if (answer?.status !== "success" && answer?.status !== "not_found") {
        const reason = answer?.message || `MPP ตอบกลับสถานะ ${answer?.status ?? "ไม่ทราบ"}`;
        toast(`ลบใน MPP ไม่สำเร็จ งานยังอยู่ใน planner: ${reason}`, "error");
        return;
      }
    } catch (err) {
      console.error(err);
      toast(`ลบใน MPP ไม่สำเร็จ งานยังอยู่ใน planner: ${err.message}`, "error");
      return;
    } finally {
      $("btn-delete").disabled = false;
    }
  }
  await persist(
    () => deleteDoc(doc(db, "tasks", id)),
    "ลบงานเรียบร้อยแล้ว",
    () => showModal("task-modal", false),
  );
}

// ---------- rest days (holidays and weekend workdays) ----------

// Day-number click and mobile row click both come here.
// Weekday: toggles holiday. Weekend: toggles working-day override.
async function toggleRest(iso) {
  if (state.holidays.has(iso)) {
    return removeHoliday(iso);
  }
  // A working day here becomes a rest day (weekday holiday, or weekend losing its workday mark).
  if (!isRest(iso)) {
    const reason = calendar.restBlockReason(state, iso);
    if (reason) return toast(reason, "error");
  }
  if (isWeekend(iso)) {
    if (state.workdays.has(iso)) {
      return persist(
        () => deleteDoc(doc(db, "workdays", iso)),
        `ตั้ง ${thaiDate(iso)} เป็นวันหยุดแล้ว`,
      );
    }
    return persist(
      () => setDoc(doc(db, "workdays", iso), { date: iso }),
      `ตั้ง ${thaiDate(iso)} เป็นวันทำงานแล้ว`,
    );
  }
  return setWeekdayHoliday(iso, `ตั้ง ${thaiDate(iso)} เป็นวันหยุดแล้ว`);
}

// The holiday is stored first, then sent to MPP; a refused send leaves it set with a status.
function setWeekdayHoliday(iso, message, name = "") {
  return persist(
    () => setDoc(doc(db, "holidays", iso), { date: iso, source: "planner", ...(name ? { name } : {}) }),
    message,
    () => sendHolidayToMpp(iso),
  );
}

async function sendHolidayToMpp(iso) {
  let mpp;
  try {
    const answer = await relay.addHoliday({ date: iso, detail: HOLIDAY_DETAIL });
    mpp = answer.status === "success"
      ? { status: "sent", id: answer.id }
      : { status: "needs_check", message: answer.message || `MPP ตอบกลับสถานะ ${answer.status ?? "ไม่ทราบ"}` };
  } catch (err) {
    console.error(err);
    mpp = { status: "error", message: err.message };
  }
  await writeHolidayMpp(iso, mpp);
}

// A holiday cancelled while the send was in flight stays gone, as writeTaskMpp does for tasks.
async function writeHolidayMpp(iso, mpp) {
  try {
    const ref = doc(db, "holidays", iso);
    const fields = mpp.status === "sent" ? { ...mpp, message: deleteField() } : mpp;
    await runTransaction(db, async (tx) => {
      if (!(await tx.get(ref)).exists()) return;
      tx.set(ref, { mpp: fields }, { merge: true });
    });
  } catch (err) {
    console.error(err);
    toast("บันทึกสถานะ MPP ของวันหยุดไม่สำเร็จ", "error");
  }
}

// A holiday MPP holds is deleted there first; it goes from the planner only once MPP agrees.
async function removeHoliday(iso) {
  const stored = state.holidays.get(iso);
  const plan = holidayRemovePlan(stored, iso, thaiDate(iso));
  if (!await confirmDialog(plan.confirmText)) return;
  if (plan.mode === "mpp") {
    try {
      const answer = await relay.deleteHoliday({ id: stored.mpp.id });
      if (answer?.status !== "success") {
        const reason = answer?.message || `MPP ตอบกลับสถานะ ${answer?.status ?? "ไม่ทราบ"}`;
        toast(`ลบวันหยุดใน MPP ไม่สำเร็จ วันหยุดยังอยู่: ${reason}`, "error");
        return;
      }
    } catch (err) {
      console.error(err);
      toast(`ลบวันหยุดใน MPP ไม่สำเร็จ วันหยุดยังอยู่: ${err.message}`, "error");
      return;
    }
  }
  await persist(() => deleteDoc(doc(db, "holidays", iso)), "ยกเลิกวันหยุดแล้ว");
}

function openHolidayModal() {
  editingHoliday = null;
  editingDraft = null;
  $("holiday-name").value = "";
  writeThaiDate("holiday-picker", ymd(state.year, state.month, 1));
  renderHolidayList();
  showModal("holiday-modal", true);
}

async function addHolidayFromPicker() {
  const iso = readThaiDate("holiday-picker");
  if (!iso) return;
  if (!isRest(iso)) {
    const reason = calendar.restBlockReason(state, iso);
    if (reason) return toast(reason, "error");
  }
  if (isWeekend(iso)) {
    if (!state.workdays.has(iso)) {
      toast("วันนี้เป็นวันหยุดสุดสัปดาห์อยู่แล้ว", "error");
      return;
    }
    // Weekend day was marked as a working day; removing that mark restores it as rest.
    await persist(
      () => deleteDoc(doc(db, "workdays", iso)),
      `ตั้ง ${thaiDate(iso)} เป็นวันหยุดแล้ว`,
    );
    return;
  }
  if (state.holidays.has(iso)) {
    toast("วันที่นี้เป็นวันหยุดอยู่แล้ว", "error");
    return;
  }
  const name = $("holiday-name").value.trim();
  await setWeekdayHoliday(iso, "บันทึกวันหยุดแล้ว", name);
  $("holiday-name").value = "";
}

// The name is the planner's own; MPP is only ever sent HOLIDAY_DETAIL.
function renameHoliday(iso, name) {
  editingHoliday = null;
  editingDraft = null;
  // A holiday removed while its name was open must stay gone: merge would recreate it as a bare doc.
  if (!state.holidays.has(iso)) {
    renderHolidayList();
    return toast("วันหยุดนี้ถูกลบไปแล้ว", "error");
  }
  return persist(
    () => updateDoc(doc(db, "holidays", iso), { name: name || deleteField() }),
    name ? "บันทึกชื่อวันหยุดแล้ว" : "ลบชื่อวันหยุดแล้ว",
  );
}

let editingHoliday = null; // ISO date of the holiday whose name is being edited, or null
// What the owner has typed so far. A sync snapshot redraws the list mid-edit and must not wipe it.
let editingDraft = null;

function holidayNameCell(iso, stored) {
  if (editingHoliday !== iso) {
    return el(
      "span",
      { class: `hol-name${stored.name ? "" : " unnamed"}` },
      stored.name || "ยังไม่ตั้งชื่อ",
    );
  }
  const input = el("input", { type: "text", maxlength: "40", value: editingDraft ?? stored.name ?? "", "aria-label": "ชื่อวันหยุด" });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") renameHoliday(iso, input.value.trim());
    else if (event.key === "Escape") {
      event.stopPropagation();
      editingHoliday = null;
      editingDraft = null;
      renderHolidayList();
    }
  });
  queueMicrotask(() => input.focus());
  return el(
    "span",
    { class: "hol-edit" },
    input,
    el("button", { type: "button", class: "text-btn accent", onclick: () => renameHoliday(iso, input.value.trim()) }, "เก็บชื่อ"),
  );
}

function renderHolidayList() {
  const box = $("holiday-list");
  const typing = box.querySelector(".hol-edit input");
  if (typing) editingDraft = typing.value;
  box.replaceChildren();
  const prefix = monthPrefix();
  const monthHolidays = [...state.holidays.keys()]
    .filter((h) => h.startsWith(prefix))
    .sort();

  if (monthHolidays.length === 0) {
    box.append(el("p", { class: "muted" }, "ยังไม่มีวันหยุดในเดือนนี้"));
    return;
  }
  monthHolidays.forEach((iso) => {
    box.append(
      el(
        "div",
        { class: "hol-row" },
        holidayNameCell(iso, state.holidays.get(iso)),
        el("span", { class: "hol-date" }, thaiDate(iso)),
        el("span", { class: "hol-status" }, holidayStatusText(state.holidays.get(iso))),
        el(
          "button",
          {
            type: "button",
            class: "text-btn accent",
            onclick: () => {
              editingHoliday = iso;
              editingDraft = null;
              renderHolidayList();
            },
          },
          state.holidays.get(iso).name ? "แก้ชื่อ" : "ตั้งชื่อ",
        ),
        el(
          "button",
          {
            type: "button",
            class: "text-btn danger-text",
            onclick: () => removeHoliday(iso),
          },
          "ลบ",
        ),
      ),
    );
  });
}

// ---------- MPP relay ----------

// The client awaits the getter, so it must hand back a token string, never the User object.
const relay = createRelayClient({
  getIdToken: () => auth.currentUser?.getIdToken(),
});

// ---------- MPP sync ----------

// One id per browser tab, so the lease tells this tab's own renewals from another tab's run.
// It survives a reload (sessionStorage), so a reload takes back the lease the old page left.
const TAB_ID = (() => {
  let id = sessionStorage.getItem("syncTabId");
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem("syncTabId", id);
  }
  return id;
})();
let syncRunning = false;
let syncTimer = null;
let syncRecord; // sync/state as last read: lease, last run, wipe marker
let backupSaved = false; // the owner downloaded a backup in this page, which unlocks the wipe

function renderSyncLast() {
  const { lastRunAt, lastOk, lastSummary } = syncRecord ?? {};
  $("sync-last").textContent = lastRunAt
    ? `${lastOk ? "ซิงก์ล่าสุด" : "ซิงก์ล้มเหลว"} ${thaiStamp(lastRunAt)} · ${lastSummary}`
    : "ยังไม่เคยซิงก์";
  renderWipe();
}

// The wipe is one-time: it shows until `wipedAt` is set, and works only after a backup download.
function renderWipe() {
  const button = $("sync-wipe");
  button.hidden = Boolean(syncRecord?.wipedAt);
  button.disabled = !backupSaved || syncRunning;
}

function downloadBackup() {
  const now = new Date();
  const backup = buildBackup({ tasks: state.tasks, holidays: state.holidays, workdays: state.workdays, now });
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const link = el("a", { href: URL.createObjectURL(blob), download: backupFileName(now) });
  link.click();
  // Some browsers start the download after click() returns, so the URL must outlive it.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  backupSaved = true;
  renderWipe();
}

// Deletes every task and holiday (workdays stay), marks the wipe done, then syncs from MPP.
// The lease keeps another open page from syncing in between.
async function wipeAndSync() {
  if (syncRunning || !backupSaved) return;
  const message = `จะลบ ${state.tasks.length} งาน และ ${state.holidays.size} วันหยุด ออกจาก planner แล้วซิงก์ใหม่จาก MPP (ดาวน์โหลดสำรองข้อมูลแล้ว) ยืนยันหรือไม่?`;
  if (!await confirmDialog(message)) return;
  syncRunning = true;
  renderWipe();
  let wiped = false;
  let leased = false;
  try {
    if ((await getDoc(syncStateRef())).data()?.wipedAt) {
      toast("ล้างข้อมูลไปแล้ว", "error");
      return;
    }
    leased = await takeLease();
    if (!leased) {
      toast("มีอีกหน้าซิงก์อยู่", "error");
      return;
    }
    const summary = `ล้างแล้ว ${state.tasks.length} งาน ${state.holidays.size} วันหยุด`;
    const operations = [
      ...state.tasks.map((task) => ({ kind: "delete", collection: "tasks", id: task.id })),
      ...[...state.holidays.keys()].map((iso) => ({ kind: "delete", collection: "holidays", id: iso })),
    ];
    await writeImport(operations, () => {});
    await runTransaction(db, async (tx) => {
      const record = (await tx.get(syncStateRef())).data();
      tx.set(syncStateRef(), { ...finishRecord({ record, now: Date.now(), mode: "wipe", ok: true, summary }), wipedAt: new Date().toISOString() });
    });
    wiped = true;
  } catch (err) {
    console.error(err);
    toast(`ล้างข้อมูลไม่สำเร็จ: ${err.message}`, "error");
    if (leased) await releaseLease({ mode: "wipe", ok: false, summary: `ล้างไม่สำเร็จ: ${err.message}` }).catch(console.error);
  } finally {
    syncRunning = false;
    renderWipe();
  }
  if (wiped) await runSync("full");
}

function openSettings() {
  renderSyncLast();
  showModal("settings-modal", true);
}

// The status bar never blocks editing: an empty text hides it.
function showSyncBar(text, failed = false) {
  const bar = $("sync-bar");
  bar.textContent = text;
  bar.hidden = text === "";
  bar.classList.toggle("error", failed);
}

function importProgressText({ type, done, total }) {
  const what = type === "development" ? "หลักสูตรพัฒนาตนเอง" : `ประเภท ${type}`;
  return `กำลังอ่าน MPP ${what}: ${done}/${total}`;
}

function importSummaryText(plan, holidayPlan, weekend) {
  const { found, updated, created, deleted, needsCheck, skipped } = plan.summary;
  const holidays = holidayPlan.summary;
  const text = `พบ ${found} · อัปเดต ${updated} · สร้าง ${created} · ลบ ${deleted} · ต้องตรวจ ${needsCheck} · อ่านวันที่ไม่ได้ ${skipped} · วันหยุดใหม่ ${holidays.created} · ผูก id ${holidays.bound} · วันหยุดที่หาย ${holidays.deleted} · เพิ่มวันหยุด ${weekend.added} · ลบวันหยุด ${weekend.removed}`;
  return weekend.failed.length > 0 ? `${text} · วันหยุดใน MPP ไม่สำเร็จ ${weekend.failed.length}` : text;
}

// Applies the operations in batches of 500, the most Firestore takes at once.
// A batch is all-or-nothing, so `onCommitted` tells the caller how many operations are safe if a later batch fails.
async function writeImport(operations, onCommitted) {
  for (const group of chunk(operations, 500)) {
    const batch = writeBatch(db);
    for (const { kind, collection: name, id, data } of group) {
      const ref = doc(db, name, id);
      if (kind === "delete") batch.delete(ref);
      else batch.set(ref, data);
    }
    await batch.commit();
    onCommitted(group.length);
  }
}

const syncStateRef = () => doc(db, "sync", "state");

// True when this page now holds the lease; false while another page's younger lease stands.
function takeLease() {
  return runTransaction(db, async (tx) => {
    const { ok, next } = claimLease({ record: (await tx.get(syncStateRef())).data(), now: Date.now(), tabId: TAB_ID });
    if (ok) tx.set(syncStateRef(), next);
    return ok;
  });
}

function releaseLease({ mode, ok, summary }) {
  return runTransaction(db, async (tx) => {
    const record = (await tx.get(syncStateRef())).data();
    tx.set(syncStateRef(), finishRecord({ record, now: Date.now(), mode, ok, summary }));
  });
}

// Every MPP read finishes before the first Firestore write, so a failed read leaves the planner as it was.
async function runSync(mode) {
  if (syncRunning) return;
  syncRunning = true;
  renderWipe();
  const button = $("sync-import");
  const progress = $("sync-progress");
  const summary = $("sync-summary");
  button.disabled = true;
  summary.textContent = "";
  showSyncBar("กำลังซิงก์");
  let leased = false;
  let written = 0;
  let total = 0;
  let renewedAt = Date.now();
  try {
    leased = await takeLease();
    if (!leased) {
      showSyncBar("มีอีกหน้าซิงก์อยู่");
      return;
    }
    const tasksBefore = new Map(state.tasks.map((task) => [task.id, task]));
    const prepared = await prepareSync({
      relay,
      tasks: state.tasks,
      holidays: state.holidays,
      workdays: state.workdays,
      mode,
      today: bangkokToday(),
      now: new Date().toISOString(),
      onProgress: (step) => {
        progress.textContent = importProgressText(step);
        showSyncBar(`กำลังซิงก์ ${step.doneAll}/${step.totalAll}`);
        // A long run keeps its lease, or a second page could start a parallel sync.
        if (Date.now() - renewedAt > LEASE_MS / 5) {
          renewedAt = Date.now();
          takeLease().catch(console.error);
        }
      },
    });
    const { holidayPlan, weekend } = prepared;
    const plan = dropChangedDocs({ plan: prepared.plan, before: tasksBefore, now: new Map(state.tasks.map((task) => [task.id, task])) });
    const operations = buildOperations({ plan, holidayPlan, newTaskId: () => doc(collection(db, "tasks")).id });
    total = operations.length;
    await writeImport(operations, (count) => { written += count; });
    summary.textContent = importSummaryText(plan, holidayPlan, weekend);
    await releaseLease({ mode, ok: true, summary: summary.textContent });
    showSyncBar("");
  } catch (err) {
    console.error(err);
    summary.textContent = written === 0
      ? `ซิงก์ไม่สำเร็จ ยังไม่ได้บันทึกอะไร: ${err.message}`
      : `ซิงก์ไม่สำเร็จ บันทึกไปแล้ว ${written} จาก ${total} รายการ รอบหน้าจะทำต่อ: ${err.message}`;
    showSyncBar("ซิงก์ล้มเหลว รอบหน้าจะลองใหม่", true);
    if (leased) await releaseLease({ mode, ok: false, summary: summary.textContent }).catch(console.error);
  } finally {
    progress.textContent = "";
    button.disabled = false;
    syncRunning = false;
    renderWipe();
  }
}

// A full run once the planner's own data has loaded, then a light run every 30 minutes while signed in.
function startAutoSync() {
  if (syncTimer) return;
  syncTimer = setInterval(() => runSync("light"), SYNC_INTERVAL_MS);
  runSync("full");
}

// ---------- MPP send ----------

const MPP_DEFAULT_TYPE = 4;
// The task modal's type picker value for a self-development course; missions use their number.
const DEVELOPMENT = "development";
const COURSE_FILE_INPUT = { file_cert: "task-file-cert", file_pic: "task-file-pic" };
const MPP_STATUS_TEXT = {
  sent: "ส่งเข้า MPP แล้ว",
  needs_check: "ส่งแล้ว แต่ต้องตรวจสอบใน MPP",
  sending: "กำลังส่ง...",
  missing: "ไม่พบภารกิจนี้ใน MPP",
};
// The states a calendar or list task node can wear.
const MPP_NODE_CLASS = {
  sent: "mpp-sent",
  needs_check: "mpp-needs-check",
  error: "mpp-error",
  missing: "mpp-missing",
};
const MPP_FIELDS_PLACEHOLDER = "— เลือก —";
const FILES_ATTACHED_NOTE = "MPP ไม่รองรับการเพิ่มหรือแทนไฟล์ของภารกิจที่มีไฟล์แล้ว";
const FILES_CREATE_ONLY_NOTE = "ประเภทนี้แนบไฟล์ได้ตอนสร้างภารกิจเท่านั้น";
// Names the files a failed create carried and the checkbox (its label lives in index.html) that sends without them.
function unsentFilesNote(names) {
  const skip = $("task-files-skip-box").textContent.trim();
  return `MPP ยังไม่ได้รับไฟล์ ${names.join(", ")}: บันทึกอีกครั้งพร้อมไฟล์ หรือเลือก "${skip}"`;
}

let mppFieldsSeq = 0; // bumped on every render, so stale option answers are dropped
const mppFieldControls = new Map(); // field name -> its live control in the open modal

function mppStatusText(mpp) {
  if (!mpp) return "";
  if (mpp.status === "error") return mpp.message || "ส่งเข้า MPP ไม่สำเร็จ";
  return MPP_STATUS_TEXT[mpp.status] ?? "";
}

function showMppStatus(mpp) {
  const node = $("task-mpp-status");
  node.textContent = mppStatusText(mpp);
  node.className = mpp?.status === "error" ? "error" : "";
}

function showMppMessage(message) {
  const node = $("task-mpp-status");
  node.textContent = message;
  node.className = "error";
}

// A save refused before the task is written: the status line stays readable after the toast fades.
function blockMppSave(message) {
  toast(message, "error");
  showMppMessage(message);
}

function populateMppTypes() {
  const select = $("task-mpp-type");
  select.replaceChildren();
  // The picker speaks MPP's own categories, so the chosen number always matches the label.
  for (const [value, label] of Object.entries(MPP_TYPES)) {
    select.append(el("option", { value }, label));
  }
  select.append(el("option", { value: DEVELOPMENT }, "การพัฒนาตนเอง"));
  select.value = String(MPP_DEFAULT_TYPE);
}

// What the picker says: a mission type number, or DEVELOPMENT.
function pickedType() {
  const value = $("task-mpp-type").value;
  return value === DEVELOPMENT ? DEVELOPMENT : Number(value);
}

// What a stored task's `mpp` is: a course carries `kind`, a mission its `type`.
function mppTypeOf(mpp) {
  return mpp.kind === DEVELOPMENT ? DEVELOPMENT : Number(mpp.type);
}

// Only a course has an end date.
function syncCourseFields() {
  $("task-end-date-row").hidden = pickedType() !== DEVELOPMENT;
}

function clearFileInputs() {
  for (const id of ["task-files", ...Object.values(COURSE_FILE_INPUT)]) $(id).value = "";
}

// The files picked in the open modal as { field, file }. A hidden input offers none.
function pickedFiles(kind) {
  if (kind !== DEVELOPMENT) {
    return $("task-files").hidden ? [] : [...$("task-files").files].map((file) => ({ field: "pic[]", file }));
  }
  return developmentFileRules().flatMap(({ field }) => {
    const input = $(COURSE_FILE_INPUT[field]);
    return input.closest("label").hidden ? [] : [...input.files].map((file) => ({ field, file }));
  });
}

// The first reason MPP's rules refuse the picked files, or null.
function pickedFileProblem(kind, picked) {
  const rules = kind === DEVELOPMENT ? developmentFileRules() : [missionFileRule(kind)];
  for (const rule of rules) {
    const files = picked.filter(({ field }) => field === rule.field).map(({ file }) => file);
    const problem = fileProblem(rule, files);
    if (problem) return problem;
  }
  return null;
}

function mppFieldValue(value) {
  if (Array.isArray(value)) return value.join(", ");
  return value == null ? "" : String(value);
}

// Text, textarea and number controls, plus the text stand-in a form-option control starts as.
function mppFieldInput(field, value) {
  if (field.kind === "textarea") {
    const node = el("textarea", { rows: 2, "data-field": field.name });
    node.value = mppFieldValue(value);
    return node;
  }
  return el("input", {
    type: field.kind === "number" ? "number" : "text",
    "data-field": field.name,
    value: mppFieldValue(value),
  });
}

// A loaded form-option control: a select, or a checkbox group when the schema asks for many.
function mppChoiceInput(field, value, options) {
  if (field.kind === "checkboxes") {
    const chosen = Array.isArray(value) ? value : String(value ?? "").split(",").map((v) => v.trim());
    const group = el("div", { class: "mpp-checks", "data-field": field.name, "data-group": "1" });
    for (const option of options) {
      const box = el("input", { type: "checkbox", value: option.value });
      box.checked = chosen.includes(option.value);
      group.append(el("label", { class: "mpp-check" }, box, option.label));
    }
    return group;
  }
  if (field.searchable) return mppCombobox(field, value, options);
  const select = el("select", { "data-field": field.name });
  select.append(el("option", { value: "" }, MPP_FIELDS_PLACEHOLDER));
  for (const option of options) select.append(el("option", { value: option.value }, option.label));
  select.value = mppFieldValue(value);
  return select;
}

// MPP marks its place and agency selects `select-srch`: one box holds the chosen name, and
// typing inside it filters the list that drops below. The box's value stays the option's
// code, so the rest of the form reads it like a native select.
function mppCombobox(field, value, options) {
  const box = el("div", { class: "mpp-combo", "data-field": field.name, "data-combo": "1" });
  const input = el("input", {
    type: "text",
    class: "mpp-combo-input",
    autocomplete: "off",
    role: "combobox",
    "aria-expanded": "false",
    "aria-label": field.label,
    placeholder: MPP_FIELDS_PLACEHOLDER,
  });
  const list = el("ul", { class: "mpp-combo-list", role: "listbox", hidden: true });
  box.append(input, list);

  let current = mppFieldValue(value);
  let active = -1;
  const labelOf = (code) => options.find((option) => option.value === code)?.label ?? "";
  const items = () => [...list.querySelectorAll("li")];

  function renderList(query) {
    const needle = query.trim().toLowerCase();
    list.replaceChildren();
    active = -1;
    for (const option of options) {
      if (needle !== "" && !option.label.toLowerCase().includes(needle)) continue;
      const item = el("li", { role: "option", "data-value": option.value }, option.label);
      if (option.value === current) item.setAttribute("aria-selected", "true");
      // Keep focus in the input, then take the pick on click. The list sits inside the
      // field's <label>, whose default action would forward the click to the input and
      // reopen the list, so the click itself is also cancelled.
      item.addEventListener("mousedown", (event) => event.preventDefault());
      item.addEventListener("click", (event) => {
        event.preventDefault();
        choose(option.value);
      });
      list.append(item);
    }
  }

  function open() {
    renderList("");
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    input.select();
  }

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.value = labelOf(current);
    active = -1;
  }

  function choose(code) {
    current = code;
    close();
    // The change event is what reloads dependent selects and the outside agency field.
    box.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function move(delta) {
    const rows = items();
    if (rows.length === 0) return;
    rows[active]?.classList.remove("active");
    active = (active + delta + rows.length) % rows.length;
    rows[active].classList.add("active");
    rows[active].scrollIntoView({ block: "nearest" });
  }

  input.addEventListener("focus", open);
  input.addEventListener("click", () => {
    if (list.hidden) open();
  });
  input.addEventListener("input", () => {
    if (list.hidden) {
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }
    renderList(input.value);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (list.hidden) open();
      else move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      choose(items()[active].dataset.value);
    } else if (event.key === "Escape") {
      // Escape closes the list only; left to bubble, it would close the task dialog itself.
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  box.addEventListener("focusout", (event) => {
    if (!box.contains(event.relatedTarget)) close();
  });

  // readMppValues and liveMppValue read `value` off any [data-field] control, so the box
  // answers with the selected code and accepts the empty reset the same way a select does.
  Object.defineProperty(box, "value", {
    configurable: true,
    get: () => current,
    set: (next) => {
      current = mppFieldValue(next);
      input.value = labelOf(current);
      if (!list.hidden) renderList("");
    },
  });
  input.value = labelOf(current);

  return box;
}

function mppFieldWrap(field, control) {
  // A checkbox group already holds labels, so it gets a heading instead of a wrapping label.
  if (field.kind === "checkboxes") {
    return el("div", { class: "mpp-group" }, el("span", { class: "mpp-label" }, field.label), control);
  }
  return el("label", {}, field.label, control);
}

// A loaded single-choice control: a native select or a searchable combobox.
function isSelectControl(node) {
  return node?.tagName === "SELECT" || node?.dataset.combo === "1";
}

// Live MPP rows are read by the first key present: form options already use value/label,
// while reference rows vary by endpoint.
const OPTION_VALUE_KEYS = ["value", "district_id", "tambon_id", "mcode", "type_org_list_id", "id"];
const OPTION_LABEL_KEYS = ["label", "district_name_thai", "tambon_name_thai", "moo_name_thai", "type_org_list_name", "group_psn_lst_name", "name"];

// A reference row carries its parent's code too: get_tambon rows hold district_id beside
// tambon_id, so a key-order lookup read the district. The kind decides the value key.
const REFERENCE_VALUE_KEYS = {
  district: "district_id",
  tambon: "tambon_id",
  moo: "mcode",
  orgs: "type_org_list_id",
  psn: "group_psn_lst_id",
};

// MPP's get_moo rows carry separate moo number and name fields, and its own form shows them
// as "ม. <number> <name>"; a plain key lookup would print the bare mcode.
function mooLabel(fields) {
  if (typeof fields.mname !== "string" || fields.mname === "") return null;
  const number = String(fields.mno ?? "").trim();
  return number === "" ? `ม. ${fields.mname}` : `ม. ${number} ${fields.mname}`;
}

function optionOf(row, preferredValueKey) {
  const fields = row ?? {};
  const valueKey = [preferredValueKey, ...OPTION_VALUE_KEYS].find(
    (key) => key !== undefined && fields[key] !== undefined && fields[key] !== null && fields[key] !== "",
  );
  const labelKey = OPTION_LABEL_KEYS.find(
    (key) => typeof fields[key] === "string" && fields[key] !== "",
  );
  const value = valueKey === undefined ? "" : String(fields[valueKey]);
  return { value, label: mooLabel(fields) ?? (labelKey === undefined ? value : fields[labelKey]) };
}

// get_moo answers in no fixed order, so villages read by moo number. The rows carry their
// tambon code, so a list spanning tambons stays grouped by tambon first. Other reference
// lists keep MPP's own order.
function mooNumber(row) {
  const number = Number.parseInt(String(row.mno ?? ""), 10);
  return Number.isNaN(number) ? Number.MAX_SAFE_INTEGER : number;
}

function sortReferenceRows(rows) {
  const villages = rows.every((row) => row && typeof row === "object" && "mno" in row && "mname" in row);
  if (!villages) return rows;
  return [...rows].sort((a, b) => {
    const byTambon = String(a.tcode ?? "").localeCompare(String(b.tcode ?? ""));
    return byTambon !== 0 ? byTambon : mooNumber(a) - mooNumber(b);
  });
}

function optionsOf(rows, preferredValueKey) {
  return sortReferenceRows(Array.isArray(rows) ? rows : [])
    .map((row) => optionOf(row, preferredValueKey))
    .filter((option) => option.value !== "");
}

function mppSchema(type) {
  return fieldsOf(type);
}

// Puts a loaded control where the field's text stand-in stood.
function replaceMppControl(field, replacement) {
  const control = mppFieldControls.get(field.name);
  if (!control) return;
  control.replaceWith(replacement);
  mppFieldControls.set(field.name, replacement);
}

// The value in a control right now. The user may have typed during an options round-trip,
// so a replacement reads this rather than the snapshot taken when the fields were rendered.
function liveMppValue(field, fallback) {
  const control = mppFieldControls.get(field.name);
  if (!control) return fallback;
  if (control.dataset.group === "1") {
    return [...control.querySelectorAll("input[type=checkbox]:checked")].map((box) => box.value);
  }
  return mppFieldValue(control.value);
}

// A value carried into a loaded choice control counts only when the list offers it. An
// unlisted code or unloaded text would stay chosen behind an empty box and be sent to MPP,
// which drops such values without saying so.
function carryChoice(value, options) {
  return options.some((option) => option.value === value) ? value : "";
}

// Loads the add form's own option lists once per render and swaps each stand-in for its
// select or checkbox group. A failed load leaves the stand-ins typeable and says why.
async function loadFormFieldOptions(type, fields, values, seq) {
  let answer;
  try {
    answer = type === DEVELOPMENT ? await relay.developmentForm() : await relay.formOptions(type);
  } catch (err) {
    if (seq !== mppFieldsSeq) return;
    console.error(err);
    showMppMessage(`โหลดตัวเลือกไม่สำเร็จ: ${err.message}`);
    return;
  }
  if (seq !== mppFieldsSeq) return;
  mppFormFields = answer?.fields ?? {};
  for (const field of fields) {
    const options = optionsOf(answer?.fields?.[field.name]);
    if (options.length === 0) continue;
    const carried = carryChoice(liveMppValue(field, values[field.name]), options);
    replaceMppControl(field, mppChoiceInput(field, carried, options));
  }
  applyStakeholderFormOptions(answer?.fields);
  syncOutsideAgencyField(type);
  syncConditionalFields(type, values);
}

// Clears a reference field. A select or combobox falls back to its placeholder; a text
// stand-in is emptied and stays typeable, because a mission control is never disabled.
function clearReferenceField(field) {
  const control = mppFieldControls.get(field.name);
  if (!control) return;
  if (isSelectControl(control)) {
    replaceMppControl(field, mppChoiceInput(field, "", []));
  } else {
    control.value = "";
  }
}

function clearReferenceDescendants(fields, parentName) {
  for (const child of fields.filter((field) => field.parent === parentName)) {
    clearReferenceDescendants(fields, child.name);
    clearReferenceField(child);
  }
}

// Fills one dependent select from GET /reference/:kind, keyed by the parent control's value.
// A parent that changes while an answer is in flight wins; the stale answer is dropped.
async function loadReferenceField(field, selected, seq) {
  const parent = mppFieldControls.get(field.parent);
  const parentValue = parent ? String(parent.value ?? "") : "";
  if (!parentValue) {
    clearReferenceField(field);
    return;
  }
  let rows;
  try {
    rows = await relay.reference(field.referenceKind, { id: parentValue });
  } catch (err) {
    if (seq !== mppFieldsSeq) return;
    console.error(err);
    showMppMessage(`โหลดตัวเลือกไม่สำเร็จ: ${err.message}`);
    return;
  }
  if (seq !== mppFieldsSeq) return;
  const live = mppFieldControls.get(field.parent);
  if ((live ? String(live.value ?? "") : "") !== parentValue) return;
  const options = optionsOf(rows, REFERENCE_VALUE_KEYS[field.referenceKind]);
  if (options.length === 0) {
    // Nothing to choose from: a loaded single-choice control falls back to its placeholder.
    const control = mppFieldControls.get(field.name);
    if (isSelectControl(control)) replaceMppControl(field, mppChoiceInput(field, "", []));
    return;
  }
  const carried = carryChoice(liveMppValue(field, selected), options);
  replaceMppControl(field, mppChoiceInput(field, carried, options));
}

// MPP shows the outside agency's name only when the agency type is the external one, and
// clears it otherwise; the control exists only while that type is chosen, so a hidden value
// can never be sent.
const OUTSIDE_AGENCY_TYPE = "TO-000002";

function syncOutsideAgencyField(type) {
  const field = mppSchema(type).find((item) => item.name === "othr_org");
  if (!field) return;
  const orgType = mppFieldControls.get("type_org_id");
  const show = String(orgType?.value ?? "") === OUTSIDE_AGENCY_TYPE;
  const control = mppFieldControls.get("othr_org");
  if (show && !control) {
    const created = mppFieldInput(field, "");
    mppFieldControls.set(field.name, created);
    const anchor = mppFieldControls.get("type_org_list_id") ?? orgType;
    const wrapper = mppFieldWrap(field, created);
    const label = anchor?.closest("label");
    if (label) label.after(wrapper);
    else $("task-mpp-fields").append(wrapper);
  } else if (!show && control) {
    control.closest("label")?.remove();
    mppFieldControls.delete(field.name);
  }
}

// A conditional field appearing after the form's option lists arrived gets its list at once;
// before they arrive it starts as the usual text stand-in, which loadFormFieldOptions swaps.
function newConditionalControl(field, value) {
  const options = field.options === "form" ? optionsOf(mppFormFields[field.name]) : [];
  if (options.length === 0) return mppFieldInput(field, value);
  return mppChoiceInput(field, carryChoice(value, options), options);
}

// A field with a `when` condition (type 3's cooperation and partner blocks) has a control only while its
// controlling field holds the condition's value, so a hidden value can never be sent.
// `values` seeds a control that appears while a stored task opens.
function syncConditionalFields(type, values = {}) {
  const schema = mppSchema(type);
  for (const field of schema.filter((item) => item.when)) {
    const controller = mppFieldControls.get(field.when.field);
    const show = appliesTo(field, { [field.when.field]: controller?.value });
    const control = mppFieldControls.get(field.name);
    if (show && !control) {
      const created = newConditionalControl(field, values[field.name]);
      mppFieldControls.set(field.name, created);
      const wrapper = mppFieldWrap(field, created);
      // Sit after the nearest field above it in the schema, so a block keeps MPP's order.
      const above = schema.slice(0, schema.indexOf(field)).reverse()
        .map((item) => mppFieldControls.get(item.name)?.closest("label")).find(Boolean);
      if (above) above.after(wrapper);
      else $("task-mpp-fields").append(wrapper);
    } else if (!show && control) {
      control.closest("label")?.remove();
      mppFieldControls.delete(field.name);
    }
  }
}

// ---------- type 1 stakeholder table ----------

// Columns the user picks from a list; the other-person text is typed. The person list belongs
// to the row's group, so it loads per row from GET /reference/psn.
const STAKEHOLDER_CHOICES = [
  "group_psn_id", "group_psn_lst_id", "pwr_inflnc_id", "type_impct_id", "stkhldr_attd_id", "level_pblc_id",
];
let stakeholderFormFields = {}; // the add form's option lists for the table's columns
let mppFormFields = {}; // the add form's option lists, by field name, once loaded
const personLists = new Map(); // group id -> its loaded person options

// Groups whose loaded person list holds no one but the "other" option MPP's script always adds.
// MPP asks for no person in such a group.
function emptyPersonGroups() {
  return new Set([...personLists]
    .filter(([, options]) => options.every((option) => option.value === OTHER_PERSON))
    .map(([group]) => group));
}

const stakeholderRowNodes = (table) => [...table.querySelectorAll(".mpp-stakeholder-row")];
const stakeholderCell = (row, column) => row.querySelector(`[data-column="${column}"]`);

// One cell. Options null means the list has not loaded, so a typeable stand-in holds the value
// until it does; an empty list is a select showing only its placeholder.
function stakeholderControl(index, column, value, options) {
  const field = { name: `stkhldr[${index}][${column}]`, kind: "select" };
  const control = options === null
    ? mppFieldInput({ ...field, kind: "text" }, value)
    : mppChoiceInput(field, carryChoice(value, options), options);
  control.dataset.column = column;
  return control;
}

function stakeholderFormOptions(column) {
  const options = optionsOf(stakeholderOptions(stakeholderFormFields, column));
  return options.length > 0 ? options : null;
}

function stakeholderCellLabel(index, column, value, options) {
  return el("label", { "data-cell": column }, STAKEHOLDER_COLUMN_LABELS[column], stakeholderControl(index, column, value, options));
}

function mppStakeholderRow(index, values) {
  const row = el("div", { class: "mpp-stakeholder-row", "data-index": index },
    el("span", { class: "mpp-label" }, `ผู้มีส่วนเกี่ยวข้อง #${index + 1}`));
  for (const column of STAKEHOLDER_CHOICES) {
    const value = values[column] ?? "";
    const options = column === "group_psn_lst_id"
      ? (personLists.get(values.group_psn_id) ?? (values.group_psn_id ? null : []))
      : stakeholderFormOptions(column);
    row.append(stakeholderCellLabel(index, column, value, options));
  }
  if (values.group_psn_lst_id === OTHER_PERSON) {
    row.append(stakeholderCellLabel(index, "group_psn_othr", values.group_psn_othr ?? "", null));
  }
  row.append(el("button", {
    type: "button", class: "ghost", "data-remove-row": "1", onclick: () => removeStakeholderRow(row),
  }, "ลบแถว"));
  return row;
}

// The last row stays: MPP's own form always carries one.
function refreshStakeholderRemoveButtons(table) {
  const rows = stakeholderRowNodes(table);
  for (const row of rows) row.querySelector("[data-remove-row]").hidden = rows.length === 1;
}

function readStakeholderDom(table) {
  return stakeholderRowNodes(table).map((row) =>
    Object.fromEntries(STAKEHOLDER_COLUMNS.map((column) => [column, String(stakeholderCell(row, column)?.value ?? "").trim()])));
}

function renderStakeholderRows(table, rows) {
  const list = table.querySelector(".mpp-stakeholder-rows");
  list.replaceChildren(...rows.map((values, index) => mppStakeholderRow(index, values)));
  refreshStakeholderRemoveButtons(table);
  for (const row of stakeholderRowNodes(table)) loadStakeholderPersons(row, mppFieldsSeq);
}

function removeStakeholderRow(row) {
  const table = row.closest(".mpp-stakeholders");
  const rows = readStakeholderDom(table);
  rows.splice(stakeholderRowNodes(table).indexOf(row), 1);
  renderStakeholderRows(table, rows);
}

function addStakeholderRow(table) {
  renderStakeholderRows(table, [...readStakeholderDom(table), {}]);
}

function mppStakeholderTable(field, values) {
  const table = el("div", { class: "mpp-group mpp-stakeholders" },
    el("span", { class: "mpp-label" }, field.label),
    el("div", { class: "mpp-stakeholder-rows" }),
    el("button", { type: "button", class: "ghost", onclick: () => addStakeholderRow(table) }, "+ เพิ่มแถว"));
  const rows = stakeholderRows(values);
  renderStakeholderRows(table, rows.length > 0 ? rows : [{}]);
  return table;
}

// The other-person text exists only while its row's person is "other", so a hidden value is never sent.
function syncOtherPerson(row) {
  const index = Number(row.dataset.index);
  const show = stakeholderCell(row, "group_psn_lst_id")?.value === OTHER_PERSON;
  const existing = row.querySelector('[data-cell="group_psn_othr"]');
  if (show && !existing) {
    row.querySelector('[data-cell="group_psn_lst_id"]').after(stakeholderCellLabel(index, "group_psn_othr", "", null));
  } else if (!show && existing) {
    existing.remove();
  }
}

// Fills a row's person list for its group. Only a group picked from MPP's list is looked up:
// a typed stand-in waits for the form's lists. A failed lookup leaves an empty list, so typed
// text is never sent as a person code. A group that changes, or a row that leaves the page,
// while the answer is in flight wins: the stale answer is dropped.
async function loadStakeholderPersons(row, seq) {
  const index = Number(row.dataset.index);
  const groupControl = stakeholderCell(row, "group_psn_id");
  const group = String(groupControl?.value ?? "");
  if (!group || !isSelectControl(groupControl)) return;
  const isCurrent = () => seq === mppFieldsSeq && row.isConnected
    && String(stakeholderCell(row, "group_psn_id")?.value ?? "") === group;
  let options = personLists.get(group);
  if (!options) {
    try {
      options = optionsOf(await relay.reference("psn", { id: group }), REFERENCE_VALUE_KEYS.psn);
      personLists.set(group, options);
    } catch (err) {
      if (seq !== mppFieldsSeq) return;
      console.error(err);
      showMppMessage(`โหลดตัวเลือกไม่สำเร็จ: ${err.message}`);
      options = [];
    }
  }
  if (!isCurrent()) return;
  const person = stakeholderCell(row, "group_psn_lst_id");
  person.replaceWith(stakeholderControl(index, "group_psn_lst_id", person.value, options));
  syncOtherPerson(row);
}

function onStakeholderChange(node) {
  const row = node.closest(".mpp-stakeholder-row");
  if (node.dataset.column === "group_psn_lst_id") {
    syncOtherPerson(row);
    return;
  }
  if (node.dataset.column !== "group_psn_id") return;
  // The person list belongs to the previous group: empty it now, as the place selects do.
  const person = stakeholderCell(row, "group_psn_lst_id");
  person.replaceWith(stakeholderControl(Number(row.dataset.index), "group_psn_lst_id", "", []));
  syncOtherPerson(row);
  loadStakeholderPersons(row, mppFieldsSeq);
}

// The add form's option lists arrived: every list-backed cell becomes a select, keeping its value,
// and a row whose group is now a select loads its person list.
function applyStakeholderFormOptions(fields) {
  stakeholderFormFields = fields ?? {};
  for (const row of $("task-mpp-fields").querySelectorAll(".mpp-stakeholder-row")) {
    const index = Number(row.dataset.index);
    for (const column of STAKEHOLDER_CHOICES.filter((name) => name !== "group_psn_lst_id")) {
      const options = stakeholderFormOptions(column);
      const control = stakeholderCell(row, column);
      if (options && control) control.replaceWith(stakeholderControl(index, column, control.value, options));
    }
    loadStakeholderPersons(row, mppFieldsSeq);
  }
}

// A parent select or combobox changed: its dependent chain resets, then the direct child loads.
function onMppParentChange(event) {
  const node = event.target;
  if (node.dataset.column) {
    onStakeholderChange(node);
    return;
  }
  if (!isSelectControl(node) || !node.dataset.field) return;
  const type = pickedType();
  const fields = mppSchema(type);
  const seq = mppFieldsSeq;
  for (const child of fields.filter((field) => field.parent === node.dataset.field)) {
    clearReferenceDescendants(fields, child.name);
    // Empty the child now: its options belong to the previous parent, so leaving them
    // pickable while the new list loads sends a stale code with the mission.
    clearReferenceField(child);
    loadReferenceField(child, "", seq);
  }
  if (node.dataset.field === "type_org_id") syncOutsideAgencyField(type);
  syncConditionalFields(type);
}

// Renders every mission field the task does not supply, keeping `values` for names that
// exist in the new type. The text stand-ins stay usable while the relay's options arrive,
// so every control accepts input from the moment the modal opens.
function renderMppFields(type, values = {}) {
  const box = $("task-mpp-fields");
  const seq = ++mppFieldsSeq;
  box.replaceChildren();
  mppFieldControls.clear();
  personLists.clear();
  stakeholderFormFields = {};
  mppFormFields = {};
  const auto = autoFieldNames(type);
  const fields = mppSchema(type).filter((field) => !auto.has(field.name));
  for (const field of fields.filter((item) => !item.when)) {
    if (field.kind === "stakeholders") {
      box.append(mppStakeholderTable(field, values));
      continue;
    }
    const control = mppFieldInput(field, values[field.name]);
    mppFieldControls.set(field.name, control);
    box.append(mppFieldWrap(field, control));
  }
  const formFields = fields.filter((field) => field.options === "form");
  if (formFields.length > 0) loadFormFieldOptions(type, formFields, values, seq);
  for (const field of fields) {
    if (field.options === "reference") loadReferenceField(field, values[field.name], seq);
  }
  syncOutsideAgencyField(type);
  syncConditionalFields(type, values);
  updateTaskProgress();
}

// Non-empty values of the rendered controls, keyed by MPP field name; checkbox groups are arrays.
function readMppValues() {
  const values = {};
  for (const node of $("task-mpp-fields").querySelectorAll("[data-field]")) {
    if (node.dataset.group === "1") {
      const chosen = [...node.querySelectorAll("input[type=checkbox]:checked")].map((box) => box.value);
      if (chosen.length > 0) values[node.dataset.field] = chosen;
      continue;
    }
    const value = String(node.value ?? "").trim();
    if (value !== "") values[node.dataset.field] = value;
  }
  return values;
}

// Required MPP fields the form can read, and how many of them hold a value. Stakeholder tables
// and the fields the planner fills itself are not counted.
function mppProgress() {
  const type = pickedType();
  const auto = autoFieldNames(type);
  const values = readMppValues();
  const required = mppSchema(type).filter(
    (f) => f.required && f.kind !== "stakeholders" && !auto.has(f.name) && appliesTo(f, values),
  );
  const missing = required.filter((f) => values[f.name] === undefined);
  return { total: required.length, done: required.length - missing.length, missing };
}

function updateTaskProgress() {
  const { total, done, missing } = mppProgress();
  $("task-progress").hidden = total === 0;
  $("task-progress-text").textContent = `กรอกครบ ${done} จาก ${total} ช่อง`;
  $("task-progress-fill").style.width = total === 0 ? "0%" : `${Math.round((done / total) * 100)}%`;
  $("task-progress-next").hidden = missing.length === 0;
  $("task-foot-hint").textContent =
    total === 0 ? "" : missing.length === 0 ? "ครบแล้ว · ส่งเข้า MPP ได้" : `บันทึกได้เลย · ส่งเข้า MPP ได้เมื่อกรอกครบ (เหลือ ${missing.length} ช่อง)`;
}

// Moves focus to the first required MPP field still empty.
function focusNextMissingField() {
  const [next] = mppProgress().missing;
  const control = next && mppFieldControls.get(next.name);
  if (!control) return;
  (control.querySelector?.("input, select") ?? control).focus();
  control.scrollIntoView({ block: "center" });
}

// An MPP id belongs to one mission type's list, so a bound task cannot change type.
function lockMppType(bound) {
  $("task-mpp-type").disabled = bound;
  $("task-mpp-type-note").hidden = !bound;
}

// `seed` is a template's { type | kind, values }: it fills a new task's form, unbound and unlocked.
function setupMppSection(task, seed = null) {
  const stored = task?.mpp ?? null;
  const shown = stored ?? seed;
  populateMppTypes();
  $("task-mpp-type").value = String(shown ? mppTypeOf(shown) : MPP_DEFAULT_TYPE);
  lockMppType(Boolean(stored?.mppId));
  syncCourseFields();
  renderMppFields(pickedType(), shown?.values ?? {});
  clearFileInputs();
  renderAttachments(stored, pickedType());
  showMppStatus(stored ? effectiveMpp(stored) : null);
}

function attachmentNode({ kind, name, url }) {
  const link = el("a", { href: url, target: "_blank", rel: "noopener" });
  if (kind === "image") link.append(el("img", { src: url, alt: name }));
  else link.textContent = name;
  return link;
}

// Shows the files MPP holds for the mission, from MPP's own URLs, and offers the file input only
// when this save may send files: MPP has no way to remove or replace one file, and an edit that
// uploads to a mission with files loses images (gotcha 2026-12-05). The files the user picked
// stay in the input; callers clear it.
function renderAttachments(mpp, type) {
  const attachments = mpp?.attachments ?? [];
  $("task-attachments").replaceChildren(...attachments.map(attachmentNode));
  const action = mppSaveAction(mpp ? effectiveMpp(mpp) : null);
  const isCourse = type === DEVELOPMENT;
  const offered = isCourse ? showCourseFileInputs(mpp, attachments, action) : showMissionFileInput(mpp, type, action);
  const unsent = action === "create" && offered ? (mpp?.unsentFiles ?? []) : [];
  $("task-files-skip-box").hidden = unsent.length === 0;
  if (unsent.length === 0) $("task-files-skip").checked = false;
  let note = "";
  if (unsent.length > 0) note = unsentFilesNote(unsent);
  else if (!isCourse && mpp?.mppId && attachments.length > 0) note = FILES_ATTACHED_NOTE;
  else if (!isCourse && mpp?.mppId && !EDIT_FILE_TYPES.has(type)) note = FILES_CREATE_ONLY_NOTE;
  $("task-files-note").textContent = note;
  // A box with nothing to show or pick would be an empty frame.
  $("task-files-box").hidden = !offered && attachments.length === 0 && note === "";
}

// The mission's one file input; true when it is offered.
function showMissionFileInput(mpp, type, action) {
  for (const id of Object.values(COURSE_FILE_INPUT)) $(id).closest("label").hidden = true;
  const rule = missionFileRule(type);
  const input = $("task-files");
  input.accept = rule.accept;
  input.multiple = rule.max > 1;
  input.hidden = action === "local" || !canAddFiles(mpp, type);
  return !input.hidden;
}

// A course's certificate and picture inputs; each is offered until MPP holds a file of its kind
// for the bound course. True when either is offered.
function showCourseFileInputs(mpp, attachments, action) {
  $("task-files").hidden = true;
  let offered = false;
  for (const rule of developmentFileRules()) {
    const held = Boolean(mpp?.mppId) && attachments.some(({ kind }) => kind === rule.kind);
    const input = $(COURSE_FILE_INPUT[rule.field]);
    input.accept = rule.accept;
    input.closest("label").hidden = action === "local" || held;
    offered ||= !input.closest("label").hidden;
  }
  return offered;
}

// A task node wears its effective status, so a send that never answered reads as needs_check.
function mppNodeClass(task) {
  return task.mpp ? MPP_NODE_CLASS[effectiveMpp(task.mpp).status] : undefined;
}

function mppMarkerNode(task) {
  if (!mppNodeClass(task)) return null;
  return el("span", { class: "mpp-dot", title: mppStatusText(effectiveMpp(task.mpp)) });
}

// Writes the task's MPP status alone, so the task fields saved a moment earlier are kept.
// The write is a transaction that reads the doc first: a task deleted while its mission was
// in flight stays deleted instead of coming back as an orphan holding only the mpp field.
// The merge keeps map keys the write leaves out, so a sent status deletes an earlier
// failure's message explicitly.
async function writeTaskMpp(taskId, mpp) {
  try {
    const ref = doc(db, "tasks", taskId);
    const fields = mpp.status === "sent" ? { ...mpp, message: deleteField() } : mpp;
    const written = await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists()) return false;
      tx.set(ref, { mpp: fields }, { merge: true });
      return true;
    });
    if (!written) return;
  } catch (err) {
    console.error(err);
    toast("บันทึกสถานะ MPP ไม่สำเร็จ", "error");
  }
  if ($("task-modal").open && $("task-id").value === taskId) {
    showMppStatus(mpp);
    // A create that bound an id locks the type for the next save from this still-open modal.
    lockMppType(Boolean(mpp.mppId));
    // Picked files stay for a save that sends again; once MPP holds them they are done.
    if (mpp.status === "sent") clearFileInputs();
    renderAttachments(mpp, mppTypeOf(mpp));
  }
}

// The only place a mission is sent. `snapshot` is the doc just saved, which Firestore's
// listener may not have delivered yet.
async function sendTaskToMpp(taskId, snapshot = null, files = []) {
  const task = snapshot ?? state.tasks.find((t) => t.id === taskId);
  if (!task?.mpp) return;
  const current = task.mpp;
  // A failed create remembers the names of the files it carried, so its retry cannot drop them unseen.
  const unsent = files.length > 0 ? { unsentFiles: files.map(({ file }) => file.name) } : {};
  const kind = mppTypeOf(current);
  const { entries, missing } = kind === DEVELOPMENT
    ? assembleDevelopment({ task, values: current.values ?? {} })
    : assembleMission({ type: kind, task, values: current.values ?? {}, emptyGroups: emptyPersonGroups() });
  if (missing.length > 0) {
    await writeTaskMpp(taskId, {
      ...current,
      status: "error",
      message: `กรอกข้อมูลไม่ครบ: ${missing.map((field) => field.label).join(", ")}`,
      ...unsent,
    });
    return;
  }
  let answer;
  try {
    answer = kind === DEVELOPMENT
      ? await relay.sendDevelopment({ entries, files })
      : await relay.sendMission({ type: kind, entries, files: files.map(({ file }) => file) });
  } catch (err) {
    console.error(err);
    await writeTaskMpp(taskId, { ...current, status: "error", message: err.message, ...unsent });
    return;
  }
  if (answer?.status === "success") {
    await writeTaskMpp(taskId, {
      ...current,
      status: "sent",
      sentAt: new Date().toISOString(),
      ...(answer.mppId ? { mppId: answer.mppId } : {}),
      ...attachmentsOf(kind, answer),
    });
    return;
  }
  // MPP's "maybe duplicate" answers and the relay's own unconfirmed answer mean the same
  // thing: the mission may exist, so MPP must be checked instead of trusting a retry.
  if (
    answer?.status === "dup_snd" ||
    answer?.status === "duplc" ||
    answer?.status === "needs_check"
  ) {
    await writeTaskMpp(taskId, {
      ...current,
      status: "needs_check",
      ...(answer.message ? { message: answer.message } : {}),
    });
    return;
  }
  await writeTaskMpp(taskId, {
    ...current,
    status: "error",
    message: answer?.message || `MPP ตอบกลับสถานะ ${answer?.status ?? "ไม่ทราบ"}`,
    ...unsent,
  });
}

// The relay lists a mission's files only after a write that sent some, or in the 409 that
// refuses an upload; any other answer keeps the attachments the task already holds.
function attachmentsOf(type, answer) {
  if (!Array.isArray(answer?.attachments)) return {};
  const urls = answer.attachments;
  return { attachments: type === DEVELOPMENT ? developmentAttachmentsFrom(urls) : attachmentsFrom(type, urls) };
}

// Sends a bound task's saved values as an edit of its MPP mission. Whatever fails, the mission
// still exists, so the task ends sent, needs_check or missing, never error; the next save
// of a needs_check task tries the edit again.
async function sendTaskEditToMpp(taskId, snapshot, files = []) {
  const current = snapshot.mpp;
  const kind = mppTypeOf(current);
  const { entries } = kind === DEVELOPMENT
    ? assembleDevelopmentEdit({ task: snapshot, values: current.values ?? {} })
    : assembleEdit({ type: kind, task: snapshot, values: current.values ?? {} });
  let result;
  let answer;
  // The relay refuses files for a mission MPP already holds files for, before writing anything,
  // and names those files, so the task stores them and the form stops offering an upload.
  let refused = false;
  try {
    answer = kind === DEVELOPMENT
      ? await relay.editDevelopment({ id: current.mppId, entries, files })
      : await relay.editMission({ type: kind, id: current.mppId, entries, files: files.map(({ file }) => file) });
    result = mppEditStatus(answer);
  } catch (err) {
    console.error(err);
    refused = err.status === 409 && err.message === "attachment_exists";
    result = refused
      ? { status: "needs_check", message: FILES_ATTACHED_NOTE, ...attachmentsOf(kind, err) }
      : mppEditStatus({ status: "network", message: err.message });
  }
  await writeTaskMpp(taskId, {
    ...current,
    ...result,
    ...(result.status === "sent" ? { sentAt: new Date().toISOString(), ...attachmentsOf(kind, answer) } : {}),
  });
  if (refused && $("task-modal").open && $("task-id").value === taskId) blockMppSave(FILES_ATTACHED_NOTE);
}

// ---------- wiring ----------

function bindEvents() {
  const fieldsBox = $("task-mpp-fields");
  fieldsBox.addEventListener("input", updateTaskProgress);
  fieldsBox.addEventListener("change", updateTaskProgress);
  // Option lists load after the render and swap controls in, which changes what counts as filled.
  new MutationObserver(updateTaskProgress).observe(fieldsBox, { childList: true, subtree: true });
  $("task-progress-next").addEventListener("click", focusNextMissingField);
  $("task-mpp-type").addEventListener("change", updateTaskProgress);
  document.querySelectorAll(".date-chips .chip").forEach((chip) =>
    chip.addEventListener("click", () => writeThaiDate("task-date", calendar.addDays(bangkokToday(), Number(chip.dataset.offset)))),
  );
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.selected && !document.querySelector("dialog[open]")) selectDay(null);
  });
  fillTimeSelects();
  bindThaiDateFields();
  $("btn-prev").addEventListener("click", () => shiftMonth(-1));
  $("btn-next").addEventListener("click", () => shiftMonth(1));
  $("select-month").addEventListener("change", (e) => {
    state.month = Number(e.target.value);
    render();
  });
  $("select-year").addEventListener("change", (e) => {
    state.year = Number(e.target.value);
    render();
  });

  $("btn-new").addEventListener("click", () => openTaskModal());
  $("task-form").addEventListener("submit", saveTask);
  $("task-slot").addEventListener("change", applySlotTimes);
  $("task-mpp-type").addEventListener("change", () => {
    const type = pickedType();
    syncCourseFields();
    renderMppFields(type, readMppValues());
    clearFileInputs();
    renderAttachments(state.tasks.find((t) => t.id === $("task-id").value)?.mpp ?? null, type);
  });
  $("task-mpp-fields").addEventListener("change", onMppParentChange);
  $("btn-delete").addEventListener("click", deleteTask);
  $("task-template").addEventListener("change", pickTemplate);
  $("btn-save-template").addEventListener("click", saveTemplate);
  $("btn-template-delete").addEventListener("click", deleteTemplate);
  $("btn-cancel").addEventListener("click", () =>
    showModal("task-modal", false),
  );
  $("btn-close-task").addEventListener("click", () =>
    showModal("task-modal", false),
  );

  $("btn-holidays").addEventListener("click", openHolidayModal);
  $("holiday-add").addEventListener("click", addHolidayFromPicker);
  $("holiday-close").addEventListener("click", () =>
    showModal("holiday-modal", false),
  );

  $("btn-settings").addEventListener("click", openSettings);
  $("sync-import").addEventListener("click", () => runSync("full"));
  $("sync-backup").addEventListener("click", downloadBackup);
  $("sync-wipe").addEventListener("click", wipeAndSync);
  $("settings-close").addEventListener("click", () =>
    showModal("settings-modal", false),
  );

  // Backdrop click and Escape are handled natively by <dialog>.
  // For backdrop click: clicks on the dialog element itself (outside the .sheet) close it.
  // For Escape: the cancel event fires; we close the date picker first, then let the dialog close.
  for (const id of ["task-modal", "settings-modal", "holiday-modal"]) {
    const d = $(id);
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("cancel", () => closeDatePicker({ restoreFocus: false }));
  }
}

// Returns a function that stops all three listeners.
function startRealtimeSync() {
  // Only a collection that answered without error counts toward the first sync: a failed one shows
  // as empty, and syncing from an empty planner would create every MPP row again.
  const answered = new Set();
  const markLoaded = (name, ok = false) => {
    state.loaded.add(name);
    if (ok) answered.add(name);
    render();
    if (answered.size === COLLECTIONS.length) startAutoSync();
  };
  const onError = (name) => (err) => {
    console.error(err);
    toast("โหลดข้อมูลจาก Cloud ไม่สำเร็จ", "error");
    markLoaded(name); // show the (empty) calendar and the error rather than loading forever
  };
  const stops = [];
  stops.push(onSnapshot(
    collection(db, "tasks"),
    (snapshot) => {
      state.tasks = snapshot.docs.map((d) => d.data());
      markLoaded("tasks", !snapshot.metadata.fromCache);
    },
    onError("tasks"),
  ));
  stops.push(onSnapshot(
    collection(db, "holidays"),
    (snapshot) => {
      state.holidays = new Map(snapshot.docs.map((d) => [d.id, d.data()]));
      markLoaded("holidays", !snapshot.metadata.fromCache);
    },
    onError("holidays"),
  ));
  stops.push(onSnapshot(
    collection(db, "workdays"),
    (snapshot) => {
      state.workdays = new Set(snapshot.docs.map((d) => d.id));
      markLoaded("workdays", !snapshot.metadata.fromCache);
    },
    onError("workdays"),
  ));
  stops.push(onSnapshot(
    collection(db, "templates"),
    (snapshot) => {
      state.templates = snapshot.docs
        .map((d) => ({ ...d.data(), id: d.id }))
        .filter((t) => typeof t.name === "string") // a doc without a name cannot be listed or sorted
        .sort((a, b) => a.name.localeCompare(b.name, "th"));
      renderTemplateOptions();
    },
    (err) => {
      console.error(err);
      toast("โหลดแม่แบบไม่สำเร็จ", "error");
    },
  ));
  stops.push(onSnapshot(
    syncStateRef(),
    (snapshot) => {
      syncRecord = snapshot.data();
      renderSyncLast();
    },
    (err) => console.error(err),
  ));
  return () => stops.forEach((stop) => stop());
}

// ---------- sign-in ----------

// Firestore rules admit only the owner, so data loads only after sign-in.
let stopSync = null;
function onAuthChange(user) {
  stopSync?.();
  stopSync = null;
  clearInterval(syncTimer);
  syncTimer = null;
  syncRecord = undefined;
  state.tasks = [];
  state.holidays = new Map();
  state.workdays = new Set();
  state.loaded = new Set();
  document.querySelectorAll("dialog[open]").forEach((m) => m.close());

  $("signin").hidden = Boolean(user);
  $("app").hidden = !user;
  $("actions").hidden = !user;
  if (user) {
    $("btn-signout").title = user.email ?? "";
    stopSync = startRealtimeSync();
  }
  render();
}

async function signIn() {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (err) {
    if (err.code === "auth/popup-closed-by-user") return;
    console.error(err);
    toast("เข้าสู่ระบบไม่สำเร็จ", "error");
  }
}

syncMonthControls();
initShell();
bindEvents();
$("btn-signin").addEventListener("click", signIn);
$("btn-signout").addEventListener("click", () => signOut(auth));
onAuthStateChanged(auth, onAuthChange);
