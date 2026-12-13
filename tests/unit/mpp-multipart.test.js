// ABOUTME: Unit tests for the relay's streaming multipart reader and splicer.
// ABOUTME: Real Request and FormData bodies; a counting stream proves file bytes are not read early.
import test from "node:test";
import assert from "node:assert/strict";
import { MultipartError, readLeadingFields, spliceMultipart } from "../../cloudflare/mpp-relay/src/multipart.js";

const URL_ROOT = "https://relay.example.test/missions";

async function encoded(form) {
  const response = new Response(form);
  return {
    bytes: new Uint8Array(await response.arrayBuffer()),
    contentType: response.headers.get("content-type"),
  };
}

async function multipartRequest(form, { withLength = true } = {}) {
  const { bytes, contentType } = await encoded(form);
  const headers = { "content-type": contentType };
  if (withLength) headers["content-length"] = String(bytes.byteLength);
  return new Request(URL_ROOT, { method: "POST", body: bytes, headers });
}

function missionForm({ files = [] } = {}) {
  const form = new FormData();
  form.append("type", "4");
  form.append("entries", JSON.stringify([["prjct_name", "กิจกรรม"]]));
  form.append("manifest", JSON.stringify(files.map((file) => ({ field: "pic[]", name: file.name, type: file.type, size: file.size }))));
  for (const file of files) form.append("pic[]", file);
  return form;
}

async function decode(spliced) {
  const bytes = new Uint8Array(await new Response(spliced.body).arrayBuffer());
  const form = await new Response(bytes, { headers: { "content-type": spliced.contentType } }).formData();
  return { bytes, form };
}

async function rejectsWith(promise, status) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof MultipartError, String(error));
    assert.equal(error.status, status);
    return true;
  });
}

test("leading text parts are read and the file part is left in rest", async () => {
  const file = new File([new Uint8Array([1, 2, 3])], "รูป.png", { type: "image/png" });
  const read = await readLeadingFields(await multipartRequest(missionForm({ files: [file] })));

  assert.equal(read.fields.get("type"), "4");
  assert.deepEqual(JSON.parse(read.fields.get("entries")), [["prjct_name", "กิจกรรม"]]);
  assert.equal(read.fileField, "pic[]");
  assert.equal(read.fileType, "image/png");

  const spliced = spliceMultipart({ boundary: read.boundary, prefix: [["token", "t"], ["topic", "หัวข้อ"]], rest: read.rest, restLength: read.restLength });
  const { bytes, form } = await decode(spliced);
  assert.equal(spliced.length, bytes.byteLength);
  assert.match(spliced.contentType, /^multipart\/form-data; boundary=/);
  assert.deepEqual([...form.keys()], ["token", "topic", "pic[]"]);
  assert.equal(form.get("topic"), "หัวข้อ");
  const sent = form.get("pic[]");
  assert.equal(sent.name, "รูป.png");
  assert.equal(sent.type, "image/png");
  assert.deepEqual([...new Uint8Array(await sent.arrayBuffer())], [1, 2, 3]);
});

test("a body with no file parts splices to a form holding only the prefix", async () => {
  const read = await readLeadingFields(await multipartRequest(missionForm()));
  assert.equal(read.fileField, null);
  const spliced = spliceMultipart({ boundary: read.boundary, prefix: [["token", "t"]], rest: read.rest, restLength: read.restLength });
  const { bytes, form } = await decode(spliced);
  assert.equal(spliced.length, bytes.byteLength);
  assert.deepEqual([...form.entries()], [["token", "t"]]);
});

test("a body with files and no Content-Length is 411", async () => {
  const file = new File(["abc"], "a.png", { type: "image/png" });
  await rejectsWith(readLeadingFields(await multipartRequest(missionForm({ files: [file] }), { withLength: false })), 411);
});

test("a body without files needs no Content-Length", async () => {
  const read = await readLeadingFields(await multipartRequest(missionForm(), { withLength: false }));
  assert.equal(read.fields.get("type"), "4");
  assert.equal(read.fileField, null);
});

test("leading parts over the limit are 413", async () => {
  const form = new FormData();
  form.append("entries", "x".repeat(2000));
  await rejectsWith(readLeadingFields(await multipartRequest(form), { maxBytes: 1024 }), 413);
});

// The reader pulls a chunk only while the part it looks for is not yet buffered, so the buffer
// passes the limit only when the leading parts do; a chunk running into file bytes is fine.
test("a large chunk holding small fields and file bytes is read under a small limit", async () => {
  const file = new File([new Uint8Array(64 * 1024)], "a.png", { type: "image/png" });
  const { bytes, contentType } = await encoded(missionForm({ files: [file] }));
  const pieces = [bytes.subarray(0, 10), bytes.subarray(10)];
  const source = new ReadableStream({
    pull(controller) {
      if (pieces.length > 0) controller.enqueue(pieces.shift());
      else controller.close();
    },
  }, { highWaterMark: 0 });
  const request = new Request(URL_ROOT, {
    method: "POST",
    body: source,
    duplex: "half",
    headers: { "content-type": contentType, "content-length": String(bytes.byteLength) },
  });

  const read = await readLeadingFields(request, { maxBytes: 1024 });
  assert.equal(read.fileField, "pic[]");
  assert.equal(read.fields.get("type"), "4");
});

test("a body that is not multipart is 400", async () => {
  const request = new Request(URL_ROOT, {
    method: "POST",
    body: "{}",
    headers: { "content-type": "application/json", "content-length": "2" },
  });
  await rejectsWith(readLeadingFields(request), 400);
});

test("a multipart body that never closes is 400", async () => {
  const body = "--zzz\r\nContent-Disposition: form-data; name=\"type\"\r\n\r\n4";
  const request = new Request(URL_ROOT, {
    method: "POST",
    body,
    headers: { "content-type": "multipart/form-data; boundary=zzz", "content-length": String(body.length) },
  });
  await rejectsWith(readLeadingFields(request), 400);
});

test("a spliced value holding the boundary is 400", async () => {
  const read = await readLeadingFields(await multipartRequest(missionForm()));
  assert.throws(
    () => spliceMultipart({ boundary: read.boundary, prefix: [["topic", `x\r\n--${read.boundary}`]], rest: read.rest, restLength: read.restLength }),
    (error) => error instanceof MultipartError && error.status === 400,
  );
});

test("the reader never pulls file bytes before rest is read", async () => {
  const big = new File([new Uint8Array(5 * 1024 * 1024)], "big.png", { type: "image/png" });
  const { bytes, contentType } = await encoded(missionForm({ files: [big] }));
  const chunk = 64 * 1024;
  let pulled = 0;
  const source = new ReadableStream({
    pull(controller) {
      if (pulled >= bytes.byteLength) {
        controller.close();
        return;
      }
      const piece = bytes.subarray(pulled, pulled + chunk);
      pulled += piece.byteLength;
      controller.enqueue(piece);
    },
  }, { highWaterMark: 0 });
  const request = new Request(URL_ROOT, {
    method: "POST",
    body: source,
    duplex: "half",
    headers: { "content-type": contentType, "content-length": String(bytes.byteLength) },
  });

  const read = await readLeadingFields(request);
  assert.ok(pulled < 256 * 1024 + chunk, `pulled ${pulled} bytes before rest was read`);
  assert.ok(read.restLength > 5 * 1024 * 1024 && read.restLength < bytes.byteLength);

  const spliced = spliceMultipart({ boundary: read.boundary, prefix: [["token", "t"]], rest: read.rest, restLength: read.restLength });
  const { bytes: out, form } = await decode(spliced);
  assert.equal(out.byteLength, spliced.length);
  assert.equal(form.get("pic[]").size, 5 * 1024 * 1024);
});
