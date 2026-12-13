// ABOUTME: Streaming multipart/form-data for the relay: reads a request's leading text parts and
// ABOUTME: splices new text parts in front of its untouched file parts, so file bytes are never buffered.

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const CRLF_CRLF = encoder.encode("\r\n\r\n");
const DASH = 45;
const CR = 13;
const LF = 10;

/** A request body the relay cannot read; `status` is the HTTP answer. */
export class MultipartError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "MultipartError";
    this.status = status;
  }
}

function boundaryOf(contentType) {
  const match = /^multipart\/form-data\s*;.*?\bboundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "");
  return match ? (match[1] ?? match[2]) : null;
}

function indexOf(haystack, needle, from) {
  const last = haystack.byteLength - needle.byteLength;
  outer: for (let at = from; at <= last; at++) {
    for (let offset = 0; offset < needle.byteLength; offset++) {
      if (haystack[at + offset] !== needle[offset]) continue outer;
    }
    return at;
  }
  return -1;
}

function concat(left, right) {
  const joined = new Uint8Array(left.byteLength + right.byteLength);
  joined.set(left, 0);
  joined.set(right, left.byteLength);
  return joined;
}

// A stream that yields `first` and then whatever `reader` still holds.
function chained(first, reader, finished) {
  return new ReadableStream({
    start(controller) {
      if (first.byteLength > 0) controller.enqueue(first);
      if (finished) controller.close();
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

/**
 * Reads the text parts at the front of a multipart request, up to the first file part or the
 * closing delimiter, holding at most about `maxBytes` of the body. `rest` streams the body from
 * that point on, file parts and closing delimiter included; `restLength` is its byte count from
 * Content-Length (null when the request has no files and no Content-Length). `fileField` names
 * the first file part, or is null when there is none; `fileType` is that part's Content-Type
 * (null when it has none). Later file parts are never read here.
 */
export async function readLeadingFields(request, { maxBytes = 256 * 1024 } = {}) {
  const boundary = boundaryOf(request.headers.get("content-type"));
  if (!boundary || !request.body) throw new MultipartError(400, "body must be multipart form data");
  const declared = request.headers.get("content-length");
  const contentLength = declared !== null && /^\d+$/.test(declared) ? Number(declared) : null;

  const reader = request.body.getReader();
  let buffer = new Uint8Array(0);
  let finished = false;
  async function more() {
    if (finished) throw new MultipartError(400, "multipart body ended before its closing delimiter");
    if (buffer.byteLength >= maxBytes) throw new MultipartError(413, "form fields before the files are too large");
    const { done, value } = await reader.read();
    if (done) finished = true;
    else buffer = concat(buffer, value);
  }
  async function find(needle, from) {
    let at;
    while ((at = indexOf(buffer, needle, from)) < 0) await more();
    return at;
  }

  function finish(at, fileField, fileType = null) {
    if (fileField !== null && contentLength === null) {
      throw new MultipartError(411, "a body with files needs a Content-Length");
    }
    const leftover = buffer.subarray(at);
    const restLength = contentLength === null ? null : contentLength - at;
    if (restLength !== null && restLength < leftover.byteLength) {
      throw new MultipartError(400, "Content-Length is shorter than the body");
    }
    return { boundary, fields, fileField, fileType, rest: chained(leftover, reader, finished), restLength };
  }

  const dashBoundary = encoder.encode(`--${boundary}`);
  const delimiter = encoder.encode(`\r\n--${boundary}`);
  const fields = new Map();
  let at = await find(dashBoundary, 0);
  for (;;) {
    const after = at + dashBoundary.byteLength;
    while (buffer.byteLength < after + 2) await more();
    if (buffer[after] === DASH && buffer[after + 1] === DASH) return finish(at, null);
    if (buffer[after] !== CR || buffer[after + 1] !== LF) throw new MultipartError(400, "malformed multipart delimiter");

    const headerStart = after + 2;
    const headerEnd = await find(CRLF_CRLF, headerStart);
    const headers = decoder.decode(buffer.subarray(headerStart, headerEnd));
    const name = /\bname="([^"]*)"/i.exec(headers)?.[1];
    if (name === undefined) throw new MultipartError(400, "a multipart part has no name");
    if (/\bfilename\*?=/i.test(headers)) {
      const fileType = /^content-type:\s*([^;\r\n]+)/im.exec(headers)?.[1].trim().toLowerCase() ?? null;
      return finish(at, name, fileType);
    }

    const valueStart = headerEnd + CRLF_CRLF.byteLength;
    const valueEnd = await find(delimiter, valueStart);
    // A large first chunk can hold every field at once, so the limit is checked on the parts too.
    if (valueEnd > maxBytes) throw new MultipartError(413, "form fields before the files are too large");
    fields.set(name, decoder.decode(buffer.subarray(valueStart, valueEnd)));
    at = valueEnd + 2;
  }
}

// The multipart/form-data encoding a browser applies: CRLF line breaks, and in names a quote
// or line break percent-encoded.
function crlf(text) {
  return text.replace(/\r\n|\r|\n/g, "\r\n");
}

function partName(name) {
  return crlf(name).replace(/"/g, "%22").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/**
 * Builds a multipart body with the same boundary: each `prefix` pair as a text part, then `rest`
 * byte for byte. `length` is the body's exact byte count.
 */
export function spliceMultipart({ boundary, prefix, rest, restLength }) {
  const marker = `--${boundary}`;
  let head = "";
  for (const [name, value] of prefix) {
    const text = crlf(String(value ?? ""));
    if (text.includes(marker) || name.includes(marker)) {
      throw new MultipartError(400, `field ${name} holds the multipart boundary`);
    }
    head += `${marker}\r\nContent-Disposition: form-data; name="${partName(name)}"\r\n\r\n${text}\r\n`;
  }
  const headBytes = encoder.encode(head);
  return {
    body: chained(headBytes, rest.getReader(), false),
    length: headBytes.byteLength + restLength,
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

/**
 * Gives a streamed body a fixed length, so the Workers runtime sends Content-Length instead of
 * chunked encoding. Outside Workers (Node tests) the stream is returned as it is.
 */
export function fixedLengthBody(stream, length) {
  if (typeof globalThis.FixedLengthStream !== "function") return stream;
  const fixed = new globalThis.FixedLengthStream(length);
  // A failed pipe errors fixed.readable, and the fetch that reads it reports the failure.
  stream.pipeTo(fixed.writable).catch(() => {});
  return fixed.readable;
}
