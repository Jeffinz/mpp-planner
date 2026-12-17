// ABOUTME: Page shell behaviour: collapsible sidebar rail (kept in localStorage) and the festive backdrop.
// ABOUTME: Pure DOM wiring; the rules (which months are festive) live in domain/calendar.js.
import { isFestiveMonth } from "./domain/calendar.js";

const RAIL_KEY = "sidebarRail";

function readRail() {
  try {
    return localStorage.getItem(RAIL_KEY) === "1";
  } catch {
    return false;
  }
}

function writeRail(on) {
  try {
    localStorage.setItem(RAIL_KEY, on ? "1" : "0");
  } catch {
    // Private mode: the sidebar still works, it just forgets the choice.
  }
}

// Wires the sidebar toggle button and the "[" key.
export function initShell() {
  const shell = document.getElementById("shell");
  const button = document.getElementById("side-toggle");

  const setRail = (on) => {
    shell.classList.toggle("rail", on);
    button.setAttribute("aria-expanded", String(!on));
    button.setAttribute("aria-label", on ? "ขยายแถบเมนู" : "ย่อแถบเมนู");
    writeRail(on);
  };
  setRail(readRail());

  button.addEventListener("click", () => setRail(!shell.classList.contains("rail")));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "[" || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select, dialog[open]")) return;
    setRail(!shell.classList.contains("rail"));
  });
}

// Turns the festive backdrop on for the shown month (0-based).
export function setFestive(month) {
  document.querySelector(".stage").classList.toggle("fest", isFestiveMonth(month));
}
