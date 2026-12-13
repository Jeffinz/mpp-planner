// ABOUTME: Unit tests for the read-only MPP page capture tool and the shared MPP sign-in.
// ABOUTME: Proves the capture refuses write endpoints and sign-in never leaks credentials.
import test from "node:test";
import assert from "node:assert/strict";
import { parseCaptureArgs } from "../../scripts/mpp-capture.mjs";
import { signIn } from "../../scripts/lib/mpp-session.mjs";

test("capture accepts only read-only page paths", () => {
  assert.deepEqual(parseCaptureArgs(["/mission/mission4_edit?id=abc"]).paths, ["/mission/mission4_edit?id=abc"]);
  for (const bad of [
    "/api/mission/mission4_del",
    "/api/mission/mission4_edit",
    "/api/devlp/devslf_add",
    "/api/devlp/devslf_del",
    "https://evil/x",
    "/mission/mission4_del?id=abc",
    "/mission/updt_st",
    "/mission/../api/mission/mission4_del",
  ]) {
    assert.throws(() => parseCaptureArgs([bad]), /read-only/, bad);
  }
});

test("capture accepts MPP form scripts under /js_script/mission/", () => {
  assert.deepEqual(
    parseCaptureArgs(["/js_script/mission/mission1_add.js"]).paths,
    ["/js_script/mission/mission1_add.js"],
  );
  assert.throws(() => parseCaptureArgs(["/js_script/other/x.js"]), /read-only/);
});

test("capture accepts a mission list read, never another /api/ path", () => {
  const list = "/api/mission/mission4_list?yr_bg=2027&page=1";
  assert.deepEqual(parseCaptureArgs([list]).paths, [list]);
  for (const bad of ["/api/mission/mission7_list", "/api/mission/mission4_listx", "/api/mission/mission4_add"]) {
    assert.throws(() => parseCaptureArgs([bad]), /read-only/, bad);
  }
});

test("capture accepts a self-development list read and its form scripts", () => {
  const list = "/api/devlp/devslf_list?yr_bg=2027&page=1";
  assert.deepEqual(parseCaptureArgs([list]).paths, [list]);
  assert.throws(() => parseCaptureArgs(["/api/devlp/devslf_listx"]), /read-only/);
  const script = "/js_script/devlp/devslf_add.js";
  assert.deepEqual(parseCaptureArgs([script]).paths, [script]);
});

test("capture writes under backups/ by default", () => {
  assert.match(parseCaptureArgs(["/devlp/devslf_add"]).outDir, /^backups\/mpp-fixtures\//);
});

test("capture takes --out-dir and needs at least one path", () => {
  assert.equal(parseCaptureArgs(["--out-dir", "backups/x", "/mission/mission1_add"]).outDir, "backups/x");
  assert.throws(() => parseCaptureArgs([]), /at least one path/);
});

test("signIn posts the credentials form-encoded and returns the session cookie", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ status: "success" }), {
      headers: { "set-cookie": "ci_session=abc; path=/; HttpOnly" },
    });
  };
  const cookie = await signIn({ base: "https://mpp.example", user: "u", pass: "p", fetchImpl });
  assert.equal(cookie, "ci_session=abc");
  assert.equal(calls[0].url, "https://mpp.example/api/login/check_login");
  assert.equal(new URLSearchParams(calls[0].init.body).get("user"), "u");
});

test("a refused sign-in names the status, never the credentials", async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ status: "fail" }));
  await assert.rejects(
    signIn({ base: "https://mpp.example", user: "secret-user", pass: "secret-pass", fetchImpl }),
    (err) => /refused: fail/.test(err.message) && !/secret/.test(err.message),
  );
});
