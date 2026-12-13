// ABOUTME: Reads an MPP mission edit page into its id, current values and allowed field names.
// ABOUTME: Also holds the attribute and text helpers the relay's other MPP page parsers share.
import { decodeEntities } from "../../../scripts/lib/mpp-parse.mjs";

const ATTRIBUTE_RE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
export const INPUT_RE = /<input\b([^>]*)>/gi;
const CONTROL_RE = /<input\b([^>]*)>|<select\b([^>]*)>([\s\S]*?)<\/select>|<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/gi;
const OPTION_TAG_RE = /<option\b([^>]*)>/gi;
const REPEATER_LIST_RE = /data-repeater-list\s*=\s*"([^"]+)"/gi;
const REPEATER_ITEM_RE = /data-repeater-item\b/gi;
// Names the edit post handles itself: `id` is read separately, `token` never belongs on an edit.
const RESERVED_NAMES = new Set(["id", "token"]);
const SKIPPED_INPUT_TYPES = new Set(["file", "button", "submit", "reset", "image"]);

/** Parses a tag's attribute source; the first of a repeated attribute wins, as in a browser. */
export function attributes(source) {
  const attrs = {};
  for (const match of source.matchAll(ATTRIBUTE_RE)) {
    const name = match[1].toLowerCase();
    if (Object.hasOwn(attrs, name)) continue;
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

export function textOf(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function formSection(html) {
  const start = html.search(/<form\b/i);
  if (start < 0) return html;
  const end = html.indexOf("</form>", start);
  return end < 0 ? html.slice(start) : html.slice(start, end);
}

// MPP's jquery.repeater renames each item's controls to list[<index>][name] before submit,
// counting items from 0 in page order. A list ends at its "add item" button.
function repeaterItems(html) {
  const items = [];
  for (const list of html.matchAll(REPEATER_LIST_RE)) {
    const create = html.indexOf("data-repeater-create", list.index);
    const end = create < 0 ? html.length : create;
    const starts = [...html.slice(list.index, end).matchAll(REPEATER_ITEM_RE)]
      .map((item) => list.index + item.index);
    starts.forEach((start, index) => {
      items.push({ list: list[1], index, start, end: starts[index + 1] ?? end });
    });
  }
  return items;
}

function submittedName(name, at, items) {
  const item = items.find((candidate) => candidate.start <= at && at < candidate.end);
  if (!item) return name;
  const base = name.endsWith("[]") ? name.slice(0, -2) : name;
  return `${item.list}[${item.index}][${base}]${name.endsWith("[]") ? "[]" : ""}`;
}

// An option's end tag is optional, so its text runs to the next option tag or the end.
function optionsOf(optionsHtml) {
  return [...optionsHtml.matchAll(OPTION_TAG_RE)].map((match) => {
    const attrs = attributes(match[1]);
    const rest = optionsHtml.slice(match.index + match[0].length);
    const textEnd = rest.search(/<\/?option\b|<\/?optgroup\b/i);
    return {
      // An option without a value attribute submits its text, whitespace collapsed.
      value: attrs.value ?? textOf(textEnd < 0 ? rest : rest.slice(0, textEnd)),
      selected: Object.hasOwn(attrs, "selected"),
      disabled: Object.hasOwn(attrs, "disabled"),
    };
  });
}

/**
 * The values a browser submits for a select: every selected enabled option of a multiple
 * select; for a single select, the last selected option, or else the first enabled one.
 * A selected disabled option stays the selection but submits nothing.
 */
function selectedValues(optionsHtml, multiple) {
  const options = optionsOf(optionsHtml);
  if (multiple) return options.filter((option) => option.selected && !option.disabled).map((option) => option.value);
  const chosen = options.findLast((option) => option.selected) ?? options.find((option) => !option.disabled);
  return chosen && !chosen.disabled ? [chosen.value] : [];
}

function textareaValue(body) {
  return decodeEntities(body.replace(/<[^>]*>/g, "")).replace(/\r\n?/g, "\n").trim();
}

/**
 * Reads an MPP mission edit page.
 * `id` is the hidden id's value, or null when the page has none (MPP's not-found page has no form).
 * `fieldNames` is every control MPP would submit except id, token and file inputs; it is the
 * allowlist for an edit. Disabled controls are left out of both, as a browser never posts them.
 * `values` holds what MPP would submit now: checked boxes only, the selected options, textarea
 * text; a `[]` name or a multiple select is always an array, and a select that would post
 * nothing has no entry.
 */
export function parseEditForm(html) {
  const source = formSection(String(html ?? ""));
  const items = repeaterItems(source);
  let id = null;
  const values = {};
  const fieldNames = new Set();

  for (const match of source.matchAll(CONTROL_RE)) {
    const [, inputAttrs, selectAttrs, optionsHtml, textareaAttrs, textareaBody] = match;
    const attrs = attributes(inputAttrs ?? selectAttrs ?? textareaAttrs);
    if (!attrs.name) continue;
    if (attrs.name === "id" && inputAttrs !== undefined) {
      id = attrs.value ? attrs.value : null;
      continue;
    }
    if (RESERVED_NAMES.has(attrs.name) || Object.hasOwn(attrs, "disabled")) continue;
    const type = (attrs.type ?? "text").toLowerCase();
    if (inputAttrs !== undefined && SKIPPED_INPUT_TYPES.has(type)) continue;

    const name = submittedName(attrs.name, match.index, items);
    const multiple = selectAttrs !== undefined && Object.hasOwn(attrs, "multiple");
    const isArray = name.endsWith("[]") || multiple;
    fieldNames.add(name);
    if (isArray && !Object.hasOwn(values, name)) values[name] = [];

    if (selectAttrs !== undefined) {
      const selected = selectedValues(optionsHtml, multiple);
      if (isArray) values[name].push(...selected);
      else if (selected.length > 0) values[name] = selected[0];
      continue;
    }

    let value;
    if (textareaAttrs !== undefined) value = textareaValue(textareaBody);
    else if (type === "checkbox" || type === "radio") {
      if (!Object.hasOwn(attrs, "checked")) continue;
      value = attrs.value ?? "on";
    } else value = attrs.value ?? "";

    if (isArray) values[name].push(value);
    else values[name] = value;
  }
  return { id, values, fieldNames };
}
