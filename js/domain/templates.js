// ABOUTME: Task templates: the reusable part of a task's MPP form, saved under a name to start new tasks from.
// ABOUTME: Pure domain code; the date, end date and MPP id belong to one task and never enter a template.

const NAME_LENGTH = 60;

// The label a template gets: the first line of the project text.
export function templateName(project) {
  return project.split("\n")[0].trim().slice(0, NAME_LENGTH);
}

// `kind` is "development" for a course; otherwise `type` is the mission type. Never both.
export function buildTemplate({ project, slot, timeStart, timeEnd, kind, type, values }) {
  const mpp = kind === undefined ? { type, values: { ...values } } : { kind, values: { ...values } };
  return { name: templateName(project), project, slot, timeStart, timeEnd, mpp };
}

// What a new task takes from a template, with its own copy of the values.
export function seedFromTemplate({ project, slot, timeStart, timeEnd, mpp }) {
  const { values, ...rest } = mpp;
  return { project, slot, timeStart, timeEnd, mpp: { ...rest, values: { ...values } } };
}
