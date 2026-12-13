// ABOUTME: Unit tests for MPP's mission file rules: kinds, counts, sizes and when files may be added.
// ABOUTME: Pure domain checks shared by the task form and the relay Worker.
import test from "node:test";
import assert from "node:assert/strict";
import {
  EDIT_FILE_TYPES,
  MB,
  attachmentsFrom,
  canAddFiles,
  fileProblem,
  matchesAccept,
  missionFileRule,
} from "../../js/domain/mpp-files.js";

test("type 1 takes one PDF up to 60 MB", () => {
  assert.deepEqual(missionFileRule(1), {
    field: "pic[]", kind: "pdf", accept: "application/pdf", max: 1, maxBytes: 60 * MB,
  });
});

test("types 2 to 5 take up to two images of 10 MB each", () => {
  for (const type of [2, 3, 4, 5]) {
    assert.deepEqual(missionFileRule(type), {
      field: "pic[]", kind: "image", accept: "image/*", max: 2, maxBytes: 10 * MB,
    }, `type ${type}`);
  }
});

test("type 6 takes one video up to 60 MB", () => {
  assert.deepEqual(missionFileRule(6), {
    field: "pic[]", kind: "video", accept: "video/mp4,video/quicktime,video/x-msvideo", max: 1, maxBytes: 60 * MB,
  });
});

test("an unknown type has no file rule", () => {
  assert.throws(() => missionFileRule(7), /type 7/);
});

test("MB is a binary megabyte and edit uploads are open to types 2 to 5 only", () => {
  assert.equal(MB, 1_048_576);
  assert.deepEqual([...EDIT_FILE_TYPES].sort(), [2, 3, 4, 5]);
});

test("matchesAccept takes an exact type or a prefix wildcard from the list", () => {
  assert.equal(matchesAccept("image/*", "image/png"), true);
  assert.equal(matchesAccept("image/*", "application/pdf"), false);
  assert.equal(matchesAccept("application/pdf", "application/pdf"), true);
  assert.equal(matchesAccept("video/mp4,video/quicktime,video/x-msvideo", "video/quicktime"), true);
  assert.equal(matchesAccept("video/mp4,video/quicktime,video/x-msvideo", "video/webm"), false);
  assert.equal(matchesAccept("image/*", ""), false);
});

test("fileProblem passes files within the rule", () => {
  const rule = missionFileRule(4);
  assert.equal(fileProblem(rule, []), null);
  assert.equal(fileProblem(rule, [
    { name: "a.jpg", type: "image/jpeg", size: 10 * MB },
    { name: "b.png", type: "image/png", size: 1 },
  ]), null);
});

test("fileProblem refuses more files than the rule allows", () => {
  const files = [1, 2, 3].map((n) => ({ name: `${n}.png`, type: "image/png", size: 1 }));
  assert.equal(fileProblem(missionFileRule(4), files), "แนบได้ไม่เกิน 2 ไฟล์");
});

test("fileProblem refuses a type MPP does not accept, naming the allowed kinds", () => {
  assert.equal(
    fileProblem(missionFileRule(4), [{ name: "a.pdf", type: "application/pdf", size: 1 }]),
    "ไฟล์ a.pdf ไม่ใช่ชนิดที่ MPP รับ (image/*)",
  );
});

test("a HEIC photo with an empty browser type is refused", () => {
  assert.equal(
    fileProblem(missionFileRule(4), [{ name: "a.heic", type: "", size: 10 }]),
    "ไฟล์ a.heic ไม่ใช่ชนิดที่ MPP รับ (image/*)",
  );
});

test("fileProblem refuses a file one byte over the limit", () => {
  assert.equal(
    fileProblem(missionFileRule(4), [{ name: "big.jpg", type: "image/jpeg", size: 10 * MB + 1 }]),
    "ไฟล์ big.jpg ใหญ่เกิน 10MB",
  );
  assert.equal(
    fileProblem(missionFileRule(1), [{ name: "big.pdf", type: "application/pdf", size: 60 * MB + 1 }]),
    "ไฟล์ big.pdf ใหญ่เกิน 60MB",
  );
});

test("canAddFiles is true for a task MPP has no id for", () => {
  assert.equal(canAddFiles(null, 1), true);
  assert.equal(canAddFiles(undefined, 6), true);
  assert.equal(canAddFiles({ status: "error", message: "x" }, 1), true);
});

test("canAddFiles on a bound mission without files follows the edit types", () => {
  const sent = { status: "sent", mppId: "m-1", attachments: [] };
  assert.equal(canAddFiles(sent, 4), true);
  assert.equal(canAddFiles(sent, 1), false);
  assert.equal(canAddFiles(sent, 6), false);
  assert.equal(canAddFiles({ status: "sent", mppId: "m-1" }, 4), true);
});

test("canAddFiles is false once a bound mission has a file", () => {
  const mpp = { status: "sent", mppId: "m-1", attachments: [{ kind: "image", name: "a.jpg", url: "u" }] };
  assert.equal(canAddFiles(mpp, 4), false);
});

test("attachmentsFrom names each URL by its decoded last segment", () => {
  assert.deepEqual(
    attachmentsFrom(4, ["https://mpp.example.test/files/mission4/%E0%B8%A3%E0%B8%B9%E0%B8%9B.jpg"]),
    [{ kind: "image", name: "รูป.jpg", url: "https://mpp.example.test/files/mission4/%E0%B8%A3%E0%B8%B9%E0%B8%9B.jpg" }],
  );
  assert.deepEqual(
    attachmentsFrom(1, ["https://mpp.example.test/files/mission1/a.pdf"]),
    [{ kind: "pdf", name: "a.pdf", url: "https://mpp.example.test/files/mission1/a.pdf" }],
  );
  assert.deepEqual(attachmentsFrom(6, []), []);
});
