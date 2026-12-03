import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getFirestore,
  connectFirestoreEmulator,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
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
import { createRelayClient } from "./domain/mpp-relay-client.js";
import { MPP_FIELD_SCHEMA, assembleMission, autoFieldNames } from "./domain/mpp-form.js";
import * as calendar from "./domain/calendar.js";
import { MPP_TYPES, mppDayMap } from "./domain/mpp.js";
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

const today = new Date();
const state = {
  year: today.getFullYear(),
  month: today.getMonth(), // 0-based
  tasks: [],
  holidays: new Set(), // weekday holidays; doc id = "YYYY-MM-DD"
  workdays: new Set(), // weekend days the user has marked as working days
  loaded: new Set(), // collections whose first snapshot (or error) has arrived
  mpp: { missions: new Map(), holidays: new Map(), development: new Map() }, // read-only rows from the MPP sync file
  profile: null, // the saved MPP profile (mppProfile/default), or null before it exists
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
  $("list").hidden = loading;
  if (loading) return;
  renderGrid();
  renderList();
  if ($("holiday-modal").open) renderHolidayList();
}

function renderGrid() {
  const grid = $("grid");
  grid.replaceChildren();

  for (const iso of calendar.monthCells(state.year, state.month)) {
    if (!iso) {
      grid.append(el("div", { class: "cell pad" }));
      continue;
    }
    const d = Number(iso.slice(8));
    const rest = isRest(iso);
    const items = tasksOn(iso);
    const bySlot = (slot) => items.filter((t) => t.slot === slot);
    const full = bySlot("FULL_DAY");
    const morning = bySlot("MORNING");
    const afternoon = bySlot("AFTERNOON");
    const dayHasFullDay = full.length > 0;
    const mppHolidays = state.mpp.holidays.get(iso) ?? [];
    const mppMissions = state.mpp.missions.get(iso) ?? [];
    const mppDevelopment = state.mpp.development.get(iso) ?? [];

    grid.append(
      el(
        "div",
        { class: rest ? "cell rest" : "cell" },
        el(
          "button",
          {
            type: "button",
            class: "daynum",
            title: dayToggleLabel(iso),
            onclick: () => toggleRest(iso),
          },
          String(d),
        ),
        rest && items.length === 0
          ? el("span", { class: "rest-note" }, "วันหยุดพักผ่อน")
          : null,
        el(
          "div",
          { class: "items" },
          ...mppHolidays.map(mppHolidayNode),
          ...mppMissions.map(mppMissionNode),
          ...mppDevelopment.map(mppDevelopmentNode),
          ...full.map(badge),
          ...slotBlock(
            iso,
            "MORNING",
            morning,
            rest || dayHasFullDay,
            "+ เช้าว่าง",
          ),
          ...slotBlock(
            iso,
            "AFTERNOON",
            afternoon,
            rest || dayHasFullDay,
            "+ บ่ายว่าง",
          ),
        ),
      ),
    );
  }
}

function dayToggleLabel(iso) {
  if (state.holidays.has(iso)) return "ยกเลิกวันหยุด";
  if (isWeekend(iso))
    return state.workdays.has(iso) ? "ตั้งเป็นวันหยุด" : "ตั้งเป็นวันทำงาน";
  return "ตั้งเป็นวันหยุด";
}

// Read-only rows from MPP: no click target, no slot, never written back.
function mppMissionNode(entry) {
  return el(
    "div",
    {
      class: "mpp-item",
      title: `${MPP_TYPES[entry.type] ?? "ภารกิจ"} · ${entry.status}`,
    },
    `MPP · ${entry.topic}`,
  );
}

function mppHolidayNode(entry) {
  return el(
    "div",
    { class: "mpp-item holiday", title: "วันหยุดจาก MPP" },
    `MPP · ${entry.detail}`,
  );
}

// Self-development ("การพัฒนาตนเอง") is a separate MPP section, not one of the six missions.
function mppDevelopmentNode(entry) {
  return el(
    "div",
    { class: "mpp-item development", title: entry.category },
    `MPP · ${entry.title}`,
  );
}

function badge(task) {
  const slot = SLOTS[task.slot] ?? SLOTS.MORNING;
  const marker = MPP_NODE_CLASS[task.mpp?.status];
  return el(
    "button",
    {
      type: "button",
      class: `badge ${slot.cls}${marker ? ` ${marker}` : ""}`,
      title: task.project,
      onclick: () => openTaskModal(task.id),
    },
    el("span", { class: "time" }, thaiTimeRange(task)),
    el("span", { class: "proj" }, task.project),
    mppMarkerNode(task),
  );
}

// Each slot keeps a fixed position in the cell: tasks of that slot, or a placeholder when empty.
function slotBlock(iso, slot, items, hidePlaceholder, placeholderText) {
  if (items.length > 0) return items.map(badge);
  return hidePlaceholder ? [] : [slotAdd(iso, slot, placeholderText)];
}

function slotAdd(iso, slot, text) {
  return el(
    "button",
    {
      type: "button",
      class: "slot-add",
      onclick: () => openTaskModal(null, iso, slot),
    },
    text,
  );
}

function renderList() {
  const list = $("list");
  list.replaceChildren();

  const days = new Date(state.year, state.month + 1, 0).getDate();
  for (let d = 1; d <= days; d++) {
    const iso = ymd(state.year, state.month, d);
    const items = tasksOn(iso);

    for (const entry of state.mpp.holidays.get(iso) ?? []) {
      list.append(mppListRow(iso, "MPP · วันหยุด", entry.detail));
    }
    for (const entry of state.mpp.missions.get(iso) ?? []) {
      list.append(
        mppListRow(
          iso,
          `MPP · ${MPP_TYPES[entry.type] ?? "ภารกิจ"} · ${entry.status}`,
          entry.topic,
        ),
      );
    }

    for (const entry of state.mpp.development.get(iso) ?? []) {
      list.append(mppListRow(iso, `MPP · พัฒนาตนเอง · ${entry.category}`, entry.title));
    }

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
  const marker = MPP_NODE_CLASS[task.mpp?.status];
  return el(
    "button",
    {
      type: "button",
      class: `row ${slot.cls}${marker ? ` ${marker}` : ""}`,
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

// Read-only row for an MPP entry; static, so it never opens the task modal.
function mppListRow(iso, meta, title) {
  return el(
    "div",
    { class: "row mpp" },
    el(
      "div",
      {},
      el("small", {}, `${thaiDate(iso)} · ${meta}`),
      el("strong", {}, title),
    ),
  );
}

function populateYears() {
  const select = $("select-year");
  select.replaceChildren();
  for (const y of calendar.yearOptions(today.getFullYear(), state.year)) {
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
  const todayIso = ymd(today.getFullYear(), today.getMonth(), today.getDate());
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
  $("task-time-start").value = slot.start;
  $("task-time-end").value = slot.end;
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
    $("task-slot").value = task.slot;
    $("task-time-start").value = task.timeStart;
    $("task-time-end").value = task.timeEnd;
    $("task-project").value = task.project;
    $("btn-delete").hidden = false;
  } else {
    $("modal-title").textContent = "เพิ่มงานใหม่";
    writeThaiDate("task-date", date ?? ymd(state.year, state.month, 1));
    $("task-slot").value = slot;
    applySlotTimes();
  }
  setupMppSection(task);
  showModal("task-modal", true);
  $("task-project").focus();
}

async function saveTask(event) {
  event.preventDefault();
  const project = $("task-project").value.trim();
  const timeStart = $("task-time-start").value;
  const timeEnd = $("task-time-end").value;

  if (!project) {
    $("task-project").focus();
    return;
  }
  if (timeEnd <= timeStart) {
    toast("เวลาจบต้องอยู่หลังเวลาเริ่ม", "error");
    return;
  }

  const id = $("task-id").value || doc(collection(db, "tasks")).id;
  $("task-id").value = id; // the MPP status update finds this task by the same id
  const date = readThaiDate("task-date");
  if (!date) return;
  const slot = $("task-slot").value;
  const existing = state.tasks.find((t) => t.id === id);

  // Day rules apply when the task is new, or its date or slot changes.
  if (!existing || existing.date !== date || existing.slot !== slot) {
    const reason = addBlockReason(date, slot, id);
    if (reason) {
      toast(reason, "error");
      return;
    }
  }

  // The task is the source of truth, so it is saved with the MPP values before any relay call.
  const stored = existing?.mpp ?? null;
  const previous = stored ? effectiveMpp(stored) : null;
  let mpp = stored;
  let sending = false;
  if (state.profile && $("task-mpp-enabled").checked) {
    const type = Number($("task-mpp-type").value);
    const values = readMppValues();
    if (previous && (previous.status === "sent" || previous.status === "needs_check")) {
      // Already at MPP, or waiting for the user's check: never send twice from an edit.
      mpp = { ...stored, type, values, status: previous.status };
    } else {
      mpp = { type, values, status: "sending" };
      sending = true;
    }
  }

  const data = mergeTask(existing, {
    id,
    date,
    slot,
    timeStart,
    timeEnd,
    project,
    ...(mpp ? { mpp } : {}),
  });
  if (sending) $("task-save").disabled = true;
  try {
    await setDoc(doc(db, "tasks", id), data);
  } catch (err) {
    console.error(err);
    $("task-save").disabled = false;
    toast("บันทึกไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง", "error");
    return;
  }
  toast("บันทึกข้อมูลสำเร็จ");
  if (sending) {
    showMppStatus({ status: "sending" });
    await sendTaskToMpp(id, data);
    $("task-save").disabled = false;
    return; // keep the modal open so the send result is visible
  }
  showModal("task-modal", false);
}

async function deleteTask() {
  const id = $("task-id").value;
  if (!id || !await confirmDialog("คุณต้องการลบงานนี้ใช่หรือไม่?")) return;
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
  return persist(
    () => setDoc(doc(db, "holidays", iso), { date: iso }),
    `ตั้ง ${thaiDate(iso)} เป็นวันหยุดแล้ว`,
  );
}

async function removeHoliday(iso) {
  if (!await confirmDialog(`ยกเลิกวันหยุด ${thaiDate(iso)} ใช่หรือไม่?`)) return;
  await persist(() => deleteDoc(doc(db, "holidays", iso)), "ยกเลิกวันหยุดแล้ว");
}

function openHolidayModal() {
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
  await persist(
    () => setDoc(doc(db, "holidays", iso), { date: iso }),
    "บันทึกวันหยุดแล้ว",
  );
}

function renderHolidayList() {
  const box = $("holiday-list");
  box.replaceChildren();
  const prefix = monthPrefix();
  const monthHolidays = [...state.holidays]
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
        el("span", {}, thaiDate(iso)),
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

// ---------- settings ----------

async function clearAllTasks() {
  if (!await confirmDialog("ต้องการลบงานทั้งหมดบน Cloud ใช่หรือไม่?")) return;
  await persist(
    async () => {
      // Each batch is all-or-nothing; Firestore caps a batch at 500 writes.
      const snapshot = await getDocs(collection(db, "tasks"));
      for (const group of chunk(snapshot.docs, 500)) {
        const batch = writeBatch(db);
        group.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    },
    "ลบงานทั้งหมดแล้ว",
    () => showModal("settings-modal", false),
  );
}

// ---------- MPP profile ----------

const profileRef = doc(db, "mppProfile", "default");
// The client awaits the getter, so it must hand back a token string, never the User object.
const relay = createRelayClient({
  getIdToken: () => auth.currentUser?.getIdToken(),
});

// Text inputs and selects that make up the profile, and the Firestore field each one holds.
const PROFILE_TEXT_FIELDS = {
  "profile-supervisor-name": "supervisorName",
  "profile-supervisor-pstn": "supervisorPstn",
};
const PROFILE_SELECT_FIELDS = {
  "profile-province": "provinceId",
  "profile-district": "districtId",
  "profile-tambon": "tambonId",
  "profile-mcode": "mcode",
  "profile-type-org": "typeOrgId",
  "profile-org-list": "orgListId",
};
const PROFILE_REQUIRED = [
  ["supervisorName", "ชื่อผู้รับรอง"],
  ["supervisorPstn", "ตำแหน่งผู้รับรอง"],
  ["provinceId", "จังหวัด"],
  ["districtId", "อำเภอ"],
  ["tambonId", "ตำบล"],
  ["mcode", "หมู่บ้าน"],
  ["typeOrgId", "ประเภทหน่วยงาน"],
  ["orgListId", "รายการหน่วยงาน"],
];

// Dependent select -> the reference lookup that fills it, and the select whose value is the lookup id.
const PROFILE_DEPENDENTS = {
  "profile-district": { kind: "district", parent: "profile-province" },
  "profile-tambon": { kind: "tambon", parent: "profile-district" },
  "profile-mcode": { kind: "moo", parent: "profile-tambon" },
  "profile-org-list": { kind: "orgs", parent: "profile-type-org" },
};
// Each parent select and its descendants in load order (immediate child first).
const PROFILE_DESCENDANTS = {
  "profile-province": ["profile-district", "profile-tambon", "profile-mcode"],
  "profile-district": ["profile-tambon", "profile-mcode"],
  "profile-tambon": ["profile-mcode"],
  "profile-type-org": ["profile-org-list"],
};

// Live MPP rows have not been verified yet (Task 7 does that), so each row is read by the
// first key present. Form options already use value/label; reference rows vary by endpoint.
const OPTION_VALUE_KEYS = ["value", "district_id", "tambon_id", "mcode", "id"];
const OPTION_LABEL_KEYS = ["label", "district_name_thai", "tambon_name_thai", "moo_name_thai", "name"];
const PROFILE_PLACEHOLDER = "— เลือก —";

const profileLoadSeq = new Map(); // select id -> newest request number, to drop stale answers
const profileOptionSource = {}; // select id -> parent value its current options were loaded for
let profileBaseLoaded = false;
let profileBaseLoading = null;
// Option passes run one at a time: a snapshot can land while the open-time pass is still
// loading, and out-of-order answers would otherwise leave a select on the placeholder.
let profileRefresh = Promise.resolve();

function setProfileStatus(message, kind = "ok") {
  const node = $("profile-status");
  node.textContent = message;
  node.className = kind === "error" ? "error" : "";
}

function optionOf(row) {
  const fields = row ?? {};
  const valueKey = OPTION_VALUE_KEYS.find(
    (key) => fields[key] !== undefined && fields[key] !== null && fields[key] !== "",
  );
  const labelKey = OPTION_LABEL_KEYS.find(
    (key) => typeof fields[key] === "string" && fields[key] !== "",
  );
  const value = valueKey === undefined ? "" : String(fields[valueKey]);
  return { value, label: labelKey === undefined ? value : fields[labelKey] };
}

function optionsOf(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map(optionOf)
    .filter((option) => option.value !== "");
}

// Rebuilds one select, keeping `selected` only when that value is in the new list.
function setSelectOptions(id, options, selected = "") {
  const select = $(id);
  select.replaceChildren(el("option", { value: "" }, PROFILE_PLACEHOLDER));
  for (const option of options) select.append(el("option", { value: option.value }, option.label));
  select.value = selected;
}

// Drops a select's options and any answer still in flight for it.
function clearProfileSelect(id) {
  profileLoadSeq.set(id, (profileLoadSeq.get(id) ?? 0) + 1);
  profileOptionSource[id] = null;
  const select = $(id);
  select.disabled = false;
  setSelectOptions(id, []);
}

// Fills one select from the relay. A stale answer for an earlier parent choice is dropped,
// and a relay failure lands in the status line instead of escaping the change handler.
async function loadProfileSelect(id, loadRows, selected = "") {
  const select = $(id);
  const seq = (profileLoadSeq.get(id) ?? 0) + 1;
  profileLoadSeq.set(id, seq);
  select.disabled = true;
  try {
    const rows = await loadRows();
    if (profileLoadSeq.get(id) !== seq) return false;
    setSelectOptions(id, optionsOf(rows), selected);
    return true;
  } catch (err) {
    if (profileLoadSeq.get(id) !== seq) return false;
    console.error(err);
    setProfileStatus(`โหลดตัวเลือกไม่สำเร็จ: ${err.message}`, "error");
    setSelectOptions(id, []);
    return false;
  } finally {
    if (profileLoadSeq.get(id) === seq) select.disabled = false;
  }
}

// Province and org type share one form-options call, so they load together.
async function loadProfileBaseOptions(profile) {
  if (profileBaseLoaded) return true;
  if (profileBaseLoading) return profileBaseLoading;
  for (const id of ["profile-province", "profile-type-org"]) $(id).disabled = true;
  profileBaseLoading = (async () => {
    try {
      const { fields } = await relay.formOptions(4);
      setSelectOptions("profile-province", optionsOf(fields?.province_id), profile.provinceId ?? "");
      setSelectOptions("profile-type-org", optionsOf(fields?.type_org_id), profile.typeOrgId ?? "");
      profileBaseLoaded = true;
      return true;
    } catch (err) {
      console.error(err);
      setProfileStatus(`โหลดตัวเลือกไม่สำเร็จ: ${err.message}`, "error");
      setSelectOptions("profile-province", []);
      setSelectOptions("profile-type-org", []);
      return false;
    } finally {
      for (const id of ["profile-province", "profile-type-org"]) $(id).disabled = false;
      profileBaseLoading = null;
    }
  })();
  return profileBaseLoading;
}

async function reloadDependentSelect(id, selected = "") {
  const { kind, parent } = PROFILE_DEPENDENTS[id];
  const parentValue = $(parent).value;
  profileOptionSource[id] = null;
  if (!parentValue) {
    setSelectOptions(id, []);
    return false;
  }
  const loaded = await loadProfileSelect(
    id,
    () => relay.reference(kind, { id: parentValue }),
    selected,
  );
  if (loaded) profileOptionSource[id] = parentValue;
  return loaded;
}

// A parent changed: its whole subtree resets, then the immediate child loads from the new value.
async function onProfileParentChange(parentId) {
  const descendants = PROFILE_DESCENDANTS[parentId] ?? [];
  descendants.forEach(clearProfileSelect);
  if (descendants.length > 0) await reloadDependentSelect(descendants[0]);
}

// Refills the form from the newest state.profile, then loads missing options. Both steps
// run inside the serialized pass, so an open-time load cannot overwrite a later snapshot.
function refreshProfileOptions() {
  profileRefresh = profileRefresh
    .catch(() => {})
    .then(() => {
      fillProfileForm(state.profile ?? {});
      return ensureProfileOptions();
    });
  return profileRefresh;
}

async function ensureProfileOptions() {
  const profile = state.profile ?? {};
  if (!await loadProfileBaseOptions(profile)) return;
  // Options already loaded for the same parent value are reused, so reopening is free.
  for (const [id, { parent }] of Object.entries(PROFILE_DEPENDENTS)) {
    const parentValue = $(parent).value;
    if (!parentValue || profileOptionSource[id] === parentValue) continue;
    await reloadDependentSelect(id, profile[PROFILE_SELECT_FIELDS[id]] ?? "");
  }
}

function fillProfileForm(profile) {
  for (const [id, key] of Object.entries(PROFILE_TEXT_FIELDS)) $(id).value = profile[key] ?? "";
  for (const [id, key] of Object.entries(PROFILE_SELECT_FIELDS)) $(id).value = profile[key] ?? "";
}

function readProfileForm() {
  const profile = {};
  for (const [id, key] of Object.entries(PROFILE_TEXT_FIELDS)) profile[key] = $(id).value.trim();
  for (const [id, key] of Object.entries(PROFILE_SELECT_FIELDS)) profile[key] = $(id).value;
  return profile;
}

async function openSettings() {
  setProfileStatus("");
  showModal("settings-modal", true);
  await refreshProfileOptions();
}

async function saveProfile() {
  const profile = readProfileForm();
  const missing = PROFILE_REQUIRED
    .filter(([key]) => profile[key] === "")
    .map(([, label]) => label);
  if (missing.length > 0) {
    setProfileStatus(`กรอกข้อมูลโปรไฟล์ให้ครบก่อนบันทึก: ${missing.join(", ")}`, "error");
    return;
  }
  await persist(
    () => setDoc(profileRef, profile),
    "บันทึกโปรไฟล์ MPP แล้ว",
    () => setProfileStatus("บันทึกโปรไฟล์ MPP แล้ว"),
  );
}

// ---------- MPP send ----------

const MPP_TYPE_LABELS = {
  1: "วิเคราะห์ความขัดแย้ง",
  2: "พัฒนาคน/ทีม",
  3: "กิจกรรมจิตอาสา",
  4: "โครงการ/ภารกิจ",
  5: "เผยแพร่ประชาสัมพันธ์",
  6: "อื่น ๆ",
};
const MPP_DEFAULT_TYPE = 4;
const MPP_STATUS_TEXT = {
  sent: "ส่งเข้า MPP แล้ว",
  needs_check: "ส่งแล้ว แต่ต้องตรวจสอบใน MPP",
  sending: "กำลังส่ง...",
};
// The three states a calendar or list task node can wear.
const MPP_NODE_CLASS = { sent: "mpp-sent", needs_check: "mpp-needs-check", error: "mpp-error" };
const MPP_FIELDS_PLACEHOLDER = "— เลือก —";

let mppFieldsSeq = 0; // bumped on every render, so stale form-option answers are dropped

// A task saved as "sending" means the page reloaded mid-send: the user must check MPP,
// and the task is never resent on save.
function effectiveMpp(mpp) {
  return mpp.status === "sending" ? { ...mpp, status: "needs_check" } : mpp;
}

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

function populateMppTypes() {
  const select = $("task-mpp-type");
  select.replaceChildren();
  for (const [value, label] of Object.entries(MPP_TYPE_LABELS)) {
    select.append(el("option", { value }, label));
  }
  select.value = String(MPP_DEFAULT_TYPE);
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
  const select = el("select", { "data-field": field.name });
  select.append(el("option", { value: "" }, MPP_FIELDS_PLACEHOLDER));
  for (const option of options) select.append(el("option", { value: option.value }, option.label));
  select.value = mppFieldValue(value);
  return select;
}

function mppFieldWrap(field, control) {
  // A checkbox group already holds labels, so it gets a heading instead of a wrapping label.
  if (field.kind === "checkboxes") {
    return el("div", { class: "mpp-group" }, el("span", { class: "mpp-label" }, field.label), control);
  }
  return el("label", {}, field.label, control);
}

// Replaces a form-option field's text stand-in with its loaded control. A failed load
// leaves the text field usable and reports the reason.
async function loadMppOptions(type, field, control, value, seq) {
  if (!state.profile || !$("task-mpp-enabled").checked) return;
  try {
    const { fields } = await relay.formOptions(type);
    if (seq !== mppFieldsSeq) return;
    const options = optionsOf(fields?.[field.name]);
    if (options.length === 0) return;
    control.replaceWith(mppChoiceInput(field, value, options));
    syncMppEnabled();
  } catch (err) {
    if (seq !== mppFieldsSeq) return;
    console.error(err);
    showMppMessage(`โหลดตัวเลือกไม่สำเร็จ: ${err.message}`);
  }
}

// Renders the per-type fields the task and profile do not supply, keeping `values` for
// names that exist in the new type.
function renderMppFields(type, values = {}) {
  const box = $("task-mpp-fields");
  const seq = ++mppFieldsSeq;
  box.replaceChildren();
  const auto = autoFieldNames(type);
  const fields = Object.hasOwn(MPP_FIELD_SCHEMA, type) ? MPP_FIELD_SCHEMA[type] : [];
  for (const field of fields) {
    if (auto.has(field.name)) continue;
    const control = mppFieldInput(field, values[field.name]);
    box.append(mppFieldWrap(field, control));
    if (field.options === "form" && (field.kind === "select" || field.kind === "checkboxes")) {
      loadMppOptions(type, field, control, values[field.name], seq);
    }
  }
  syncMppEnabled();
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

// The whole section is inert without a profile: the checkbox waits for one, and every
// control inside the section waits for the checkbox.
function syncMppEnabled() {
  const hasProfile = Boolean(state.profile);
  const enabled = hasProfile && $("task-mpp-enabled").checked;
  $("task-mpp-enabled").disabled = !hasProfile;
  $("task-mpp-profile-link").hidden = hasProfile;
  $("task-mpp-type").disabled = !enabled;
  for (const node of $("task-mpp-fields").querySelectorAll("input, select, textarea")) {
    node.disabled = !enabled;
  }
}

function setupMppSection(task) {
  const stored = task?.mpp ?? null;
  populateMppTypes();
  // New tasks default to sending when a profile exists; an edit follows the saved choice.
  $("task-mpp-enabled").checked = Boolean(state.profile) && (task ? Boolean(stored) : true);
  $("task-mpp-type").value = String(stored?.type ?? MPP_DEFAULT_TYPE);
  renderMppFields(Number($("task-mpp-type").value), stored?.values ?? {});
  showMppStatus(stored ? effectiveMpp(stored) : null);
  syncMppEnabled();
}

function mppMarkerNode(task) {
  if (!MPP_NODE_CLASS[task.mpp?.status]) return null;
  return el("span", { class: "mpp-dot", title: mppStatusText(task.mpp) });
}

// Writes the task's MPP status alone, so the task fields saved a moment earlier are kept.
async function writeTaskMpp(taskId, mpp) {
  try {
    await setDoc(doc(db, "tasks", taskId), { mpp }, { merge: true });
  } catch (err) {
    console.error(err);
    toast("บันทึกสถานะ MPP ไม่สำเร็จ", "error");
  }
  if ($("task-modal").open && $("task-id").value === taskId) showMppStatus(mpp);
}

// The only place a mission is sent. `snapshot` is the doc just saved, which Firestore's
// listener may not have delivered yet.
async function sendTaskToMpp(taskId, snapshot = null) {
  const task = snapshot ?? state.tasks.find((t) => t.id === taskId);
  if (!task?.mpp) return;
  const current = task.mpp;
  const { entries, missing } = assembleMission({
    type: current.type,
    task,
    profile: state.profile ?? {},
    values: current.values ?? {},
  });
  if (missing.length > 0) {
    await writeTaskMpp(taskId, {
      ...current,
      status: "error",
      message: `กรอกข้อมูลไม่ครบ: ${missing.map((field) => field.label).join(", ")}`,
    });
    return;
  }
  let answer;
  try {
    answer = await relay.sendMission({ type: current.type, entries });
  } catch (err) {
    console.error(err);
    await writeTaskMpp(taskId, { ...current, status: "error", message: err.message });
    return;
  }
  if (answer?.status === "success") {
    await writeTaskMpp(taskId, {
      ...current,
      status: "sent",
      sentAt: new Date().toISOString(),
      ...(answer.mppId ? { mppId: answer.mppId } : {}),
    });
    return;
  }
  if (answer?.status === "dup_snd" || answer?.status === "duplc") {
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
  });
}

// ---------- wiring ----------

function bindEvents() {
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
  $("task-mpp-enabled").addEventListener("change", () =>
    renderMppFields(Number($("task-mpp-type").value), readMppValues()),
  );
  $("task-mpp-type").addEventListener("change", () => {
    renderMppFields(Number($("task-mpp-type").value), readMppValues());
  });
  $("task-mpp-profile-link").addEventListener("click", openSettings);
  $("btn-delete").addEventListener("click", deleteTask);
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
  $("settings-close").addEventListener("click", () =>
    showModal("settings-modal", false),
  );
  $("btn-clear-all").addEventListener("click", clearAllTasks);
  $("profile-save").addEventListener("click", saveProfile);
  for (const parentId of Object.keys(PROFILE_DESCENDANTS)) {
    $(parentId).addEventListener("change", () => onProfileParentChange(parentId));
  }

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
  const markLoaded = (name) => {
    state.loaded.add(name);
    render();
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
      markLoaded("tasks");
    },
    onError("tasks"),
  ));
  stops.push(onSnapshot(
    collection(db, "holidays"),
    (snapshot) => {
      state.holidays = new Set(snapshot.docs.map((d) => d.id));
      markLoaded("holidays");
    },
    onError("holidays"),
  ));
  stops.push(onSnapshot(
    collection(db, "workdays"),
    (snapshot) => {
      state.workdays = new Set(snapshot.docs.map((d) => d.id));
      markLoaded("workdays");
    },
    onError("workdays"),
  ));
  stops.push(onSnapshot(
    profileRef,
    (snapshot) => {
      state.profile = snapshot.exists() ? snapshot.data() : null;
      // A profile arriving while the task modal is open unblocks its MPP section.
      if ($("task-modal").open) syncMppEnabled();
      if (!$("settings-modal").open) return;
      // The saved profile can arrive after settings opened, when the dependent selects
      // had no options yet; the refresh refills the form and loads their chain.
      refreshProfileOptions();
    },
    onError("mppProfile"),
  ));
  return () => stops.forEach((stop) => stop());
}

// ---------- MPP data ----------

// `npm run mpp:sync` writes mpp-data.json next to the app. It holds real names, so the
// file stays local and gitignored. A missing file simply means no MPP rows are shown.
async function loadMppData() {
  try {
    const res = await fetch("mpp-data.json", { cache: "no-store" });
    if (!res.ok) return;
    state.mpp = mppDayMap(await res.json());
    render();
  } catch (err) {
    console.warn("MPP data not loaded", err);
  }
}

// ---------- sign-in ----------

// Firestore rules admit only the owner, so data loads only after sign-in.
let stopSync = null;
function onAuthChange(user) {
  stopSync?.();
  stopSync = null;
  state.tasks = [];
  state.holidays = new Set();
  state.workdays = new Set();
  state.loaded = new Set();
  state.profile = null;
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
bindEvents();
loadMppData();
$("btn-signin").addEventListener("click", signIn);
$("btn-signout").addEventListener("click", () => signOut(auth));
onAuthStateChanged(auth, onAuthChange);
