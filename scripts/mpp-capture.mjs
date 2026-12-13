// ABOUTME: Saves raw MPP pages (edit/add/detail forms, holiday list) to disk for parser fixtures.
// ABOUTME: Read-only: refuses every write endpoint, signs in from MPP_USER/MPP_PASS, prints only file names and sizes.
import { mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { signIn } from "./lib/mpp-session.mjs";

const BASE = process.env.MPP_BASE_URL ?? "https://mpp.sbpac.go.th";
const PAGE_PREFIXES = ["/mission/", "/iframe/mission/", "/devlp/", "/js_script/mission/"];
// The one list endpoint allowed; MPP serves it only as a POST.
const HOLIDAY_LIST = "/api/mission/holiday_list";
// Write actions MPP exposes; a path naming one is refused even under a page prefix.
const WRITE_MARKERS = ["_del", "updt_st", "/api/"];

function usage() {
  console.log(`Usage: node scripts/mpp-capture.mjs [--out-dir DIR] PATH [PATH...]

Fetches MPP pages read-only and saves each response body as one HTML file, so
parser tests can use real markup. PATH is a site path such as
  /mission/mission4_edit?id=<id>   /mission/mission1_add   /devlp/devslf_add
  ${HOLIDAY_LIST}   (POSTed with page=1)
Any path outside /mission/, /iframe/mission/, /devlp/, /js_script/mission/ and ${HOLIDAY_LIST},
or naming _del, updt_st or another /api/ endpoint, is refused.

Requires MPP_USER and MPP_PASS in the environment. Signs in once; a refused
sign-in stops the run. Default --out-dir is backups/mpp-fixtures/<timestamp>/
(gitignored). The files hold real names: trim and de-identify them by hand before
copying any into tests/fixtures/mpp/.`);
}

function checkReadOnly(path) {
  const refuse = () => {
    throw new Error(`refused ${path}: capture is read-only and takes only MPP page paths`);
  };
  if (!path.startsWith("/")) refuse();
  const url = new URL(path, "https://mpp.invalid");
  // A path that normalises differently (.., encoded dots) could reach another endpoint.
  if (url.pathname + url.search !== path) refuse();
  if (url.pathname === HOLIDAY_LIST) return;
  if (!PAGE_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) refuse();
  if (WRITE_MARKERS.some((marker) => url.pathname.includes(marker))) refuse();
}

export function parseCaptureArgs(argv) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const args = { paths: [], outDir: `backups/mpp-fixtures/${stamp}` };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out-dir") {
      args.outDir = argv[++i];
    } else {
      checkReadOnly(arg);
      args.paths.push(arg);
    }
  }
  if (args.paths.length === 0) throw new Error("give at least one path to capture (see --help)");
  return args;
}

function fileNameOf(path) {
  return `${path.replace(/^\//, "").replace(/[^A-Za-z0-9_-]+/g, "_")}.html`;
}

async function fetchPage(cookie, path) {
  const init = path === HOLIDAY_LIST
    ? {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-requested-with": "XMLHttpRequest", cookie },
      body: new URLSearchParams({ yr: "", holiday_dt: "", page: "1" }),
    }
    : { method: "GET", headers: { cookie } };
  // Redirects are kept, not followed: where MPP sends an unknown id is itself a fixture fact.
  return fetch(`${BASE}${path}`, { ...init, redirect: "manual" });
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    usage();
    return;
  }
  const args = parseCaptureArgs(argv);
  const user = process.env.MPP_USER;
  const pass = process.env.MPP_PASS;
  if (!user || !pass) throw new Error("MPP_USER and MPP_PASS must be set");

  const cookie = await signIn({ base: BASE, user, pass });
  console.log("sign-in ok");
  await mkdir(args.outDir, { recursive: true });
  for (const path of args.paths) {
    const res = await fetchPage(cookie, path);
    const body = await res.text();
    const file = `${args.outDir}/${fileNameOf(path)}`;
    await writeFile(file, body);
    const location = res.headers.get("location");
    const redirect = location ? ` -> ${new URL(location, BASE).pathname}` : "";
    console.log(`${file}: HTTP ${res.status}${redirect}, ${Buffer.byteLength(body)} bytes`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`mpp-capture failed: ${err.message}`);
    process.exitCode = 1;
  });
}
