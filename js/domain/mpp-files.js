// ABOUTME: MPP's mission file rules: which kind each type takes, how many, how large, and when files may be added.
// ABOUTME: Pure domain code shared by the task form and the relay Worker, which bundles it.

export const MB = 1024 * 1024;

// Copied from each type's add page (`accept` and `multiple` on file_attch); MPP's JS posts the
// files as pic[]. The size ceilings are the planner's own (spec "แนบไฟล์").
const PDF = { field: "pic[]", kind: "pdf", accept: "application/pdf", max: 1, maxBytes: 60 * MB };
const IMAGES = { field: "pic[]", kind: "image", accept: "image/*", max: 2, maxBytes: 10 * MB };
const VIDEO = {
  field: "pic[]", kind: "video", accept: "video/mp4,video/quicktime,video/x-msvideo", max: 1, maxBytes: 60 * MB,
};
const RULES = { 1: PDF, 2: IMAGES, 3: IMAGES, 4: IMAGES, 5: IMAGES, 6: VIDEO };

// Types whose edit upload has been tried on MPP (type 4, live 2026-12-05). Types 1 and 6 join
// only after live acceptance shows MPP stores a file sent with an edit.
export const EDIT_FILE_TYPES = new Set([2, 3, 4, 5]);

export function missionFileRule(type) {
  const rule = RULES[Number(type)];
  if (!rule) throw new Error(`mission type ${type} has no file rule`);
  return { ...rule };
}

/** True when `mime` is one of the comma-separated `accept` entries, exactly or as `prefix/*`. */
export function matchesAccept(accept, mime) {
  if (!mime) return false;
  return accept.split(",").map((entry) => entry.trim()).some((entry) =>
    entry.endsWith("/*") ? mime.startsWith(entry.slice(0, -1)) : entry === mime
  );
}

/** Returns the first reason MPP's rule refuses `files` (Thai, for the user), or null. */
export function fileProblem(rule, files) {
  if (files.length > rule.max) return `แนบได้ไม่เกิน ${rule.max} ไฟล์`;
  for (const file of files) {
    if (!matchesAccept(rule.accept, file.type)) return `ไฟล์ ${file.name} ไม่ใช่ชนิดที่ MPP รับ (${rule.accept})`;
    if (file.size > rule.maxBytes) return `ไฟล์ ${file.name} ใหญ่เกิน ${rule.maxBytes / MB}MB`;
  }
  return null;
}

// MPP loses images when an edit uploads to a mission that already has some (gotcha
// 2026-12-05), so a bound mission takes files only while it has none.
export function canAddFiles(mpp, type) {
  if (!mpp?.mppId) return true;
  return (mpp.attachments ?? []).length === 0 && EDIT_FILE_TYPES.has(Number(type));
}

function lastSegment(url) {
  const segment = new URL(url).pathname.split("/").pop() ?? "";
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Turns MPP's file URLs for a mission of `type` into the task's stored attachments. */
export function attachmentsFrom(type, urls) {
  const { kind } = missionFileRule(type);
  return urls.map((url) => ({ kind, name: lastSegment(url), url }));
}

// A course's two files go under MPP's own part names (devslf_add.js), never pic[]. The picture
// takes what MPP's validator takes: jpeg, jpg and png.
const COURSE_FILE_RULES = [
  { field: "file_cert", kind: "cert", accept: "application/pdf", max: 1, maxBytes: 60 * MB },
  { field: "file_pic", kind: "image", accept: "image/jpeg,image/png", max: 1, maxBytes: 10 * MB },
];

export function developmentFileRules() {
  return COURSE_FILE_RULES.map((rule) => ({ ...rule }));
}

/** Turns MPP's file URLs for a course into the task's stored attachments: a PDF is the certificate. */
export function developmentAttachmentsFrom(urls) {
  return urls.map((url) => {
    const name = lastSegment(url);
    return { kind: /\.pdf$/i.test(name) ? "cert" : "image", name, url };
  });
}
