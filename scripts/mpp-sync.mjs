// ABOUTME: Read-only pull of MPP (mpp.sbpac.go.th) mission and holiday lists into a JSON file.
// ABOUTME: Signs in with MPP_USER/MPP_PASS, never writes to MPP, and prints only counts.
import { mkdir, writeFile } from "node:fs/promises";
import {
  parseDevelopmentRows,
  parseHolidayRows,
  parseMissionRows,
  parseRowCount,
} from "./lib/mpp-parse.mjs";
import { signIn } from "./lib/mpp-session.mjs";
import { bangkokToday, fiscalYearBE } from "../js/domain/bangkok-time.js";

const BASE = process.env.MPP_BASE_URL ?? "https://mpp.sbpac.go.th";
const MISSION_TYPES = [1, 2, 3, 4, 5, 6];
const MAX_PAGES = 100;
// The planner fetches this file from its own origin; it is gitignored because it holds names.
const SERVE_FILE = "mpp-data.json";

function usage() {
  console.log(`Usage: node scripts/mpp-sync.mjs [--year 2570] [--out-dir backups/mpp]

Reads MPP mission lists (ทั้ง 6 ประเภท) and the holiday list for one Thai fiscal year.
--year is the Thai (BE) year shown in the UI; the API receives it as CE (BE - 543).
Requires MPP_USER and MPP_PASS in the environment. Writes one archive file in --out-dir
and mpp-data.json next to the app; never changes MPP.`);
}

// The fiscal year (October to September) of Bangkok's today, whatever zone the machine runs in.
function currentFiscalYear() {
  return fiscalYearBE(bangkokToday());
}

function parseArgs(argv) {
  const args = { year: String(currentFiscalYear()), outDir: "backups/mpp" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    } else if (arg === "--year") {
      args.year = argv[++i];
    } else if (arg === "--out-dir") {
      args.outDir = argv[++i];
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (!/^\d{4}$/.test(args.year) || Number(args.year) < 2400) {
    throw new Error(`--year must be a 4-digit Thai year, got ${args.year}`);
  }
  return args;
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function postForm(cookie, path, params) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie,
      "x-requested-with": "XMLHttpRequest",
    },
    body: new URLSearchParams(params),
  });
  const text = await res.text();
  if (res.status !== 200) throw new Error(`${path} answered HTTP ${res.status}`);
  return text;
}

async function readAllPages(cookie, path, params, parseRows) {
  const rows = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const html = await postForm(cookie, path, { ...params, page: String(page) });
    const total = parseRowCount(html);
    const pageRows = parseRows(html);
    rows.push(...pageRows);
    if (pageRows.length === 0) break;
    if (total !== null && rows.length >= total) break;
  }
  return rows;
}

function missionFilter(apiYear) {
  return {
    yr_bg: apiYear,
    topic: "",
    province_id: "",
    district_id: "",
    tambon_id: "",
    date_b: "",
    date_e: "",
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const user = requireEnv("MPP_USER");
  const pass = requireEnv("MPP_PASS");

  const beYear = Number(args.year);
  const apiYear = beYear - 543;

  console.log(`MPP ${BASE}, ปีงบประมาณ ${beYear} (API yr_bg=${apiYear})`);
  const cookie = await signIn({ base: BASE, user, pass });
  console.log("sign-in ok");

  const dump = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE,
    year: beYear,
    apiYear,
    holidays: [],
    development: [],
    missions: {},
  };

  // The holiday endpoint ignores an unrecognised year and answers 0 rows, so ask without one.
  dump.holidays = await readAllPages(
    cookie,
    "/api/mission/holiday_list",
    { yr: "", holiday_dt: "" },
    parseHolidayRows
  );
  console.log(`holidays: ${dump.holidays.length}`);

  for (const type of MISSION_TYPES) {
    const rows = await readAllPages(
      cookie,
      `/api/mission/mission${type}_list`,
      missionFilter(apiYear),
      parseMissionRows
    );
    dump.missions[`mission${type}`] = rows;
    console.log(`mission${type}: ${rows.length}`);
  }

  // Self-development is its own MPP section ("การพัฒนาตนเอง"), outside the six missions.
  dump.development = await readAllPages(
    cookie,
    "/api/devlp/devslf_list",
    { dev_type_id: "", dev_name: "", yr_bg: apiYear },
    parseDevelopmentRows
  );
  console.log(`development: ${dump.development.length}`);

  const stamp = dump.generatedAt.replace(/[:.]/g, "-");
  const file = `${args.outDir}/${stamp}.json`;
  await mkdir(args.outDir, { recursive: true });
  const json = JSON.stringify(dump, null, 2);
  await writeFile(file, json);
  await writeFile(SERVE_FILE, json);
  console.log(`wrote ${file}`);
  console.log(`wrote ${SERVE_FILE} (the planner reads this file)`);
}

main().catch((err) => {
  console.error(`mpp-sync failed: ${err.message}`);
  process.exitCode = 1;
});
