// ABOUTME: Firestore security rules tests, run against the Firestore emulator.
// ABOUTME: Only the owner uid named in firestore.rules may read or write the app's collections.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, deleteDoc, setLogLevel } from "firebase/firestore";

// Denied writes are the expected outcome here and assertFails checks each one;
// silence the SDK so it does not log every denial as a stream error.
setLogLevel("silent");

const rules = readFileSync("firestore.rules", "utf8");
// The rules file is the one place the owner uid lives; tests read it from there.
const OWNER = rules.match(/request\.auth\.uid == "([^"]+)"/)[1];

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-mpp-planner",
    firestore: { rules, host: "127.0.0.1", port: 4180 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), "tasks/t1"), { id: "t1", project: "seed" }),
  );
});

const owner = () => env.authenticatedContext(OWNER).firestore();
const stranger = () => env.authenticatedContext("someone-else").firestore();
const anonymous = () => env.unauthenticatedContext().firestore();

for (const name of ["tasks", "holidays", "workdays", "templates"]) {
  test(`owner can read and write ${name}`, async () => {
    await assertSucceeds(setDoc(doc(owner(), `${name}/x`), { date: "2026-11-10" }));
    await assertSucceeds(getDoc(doc(owner(), `${name}/x`)));
    await assertSucceeds(deleteDoc(doc(owner(), `${name}/x`)));
  });
}

test("signed-out visitors cannot read or write", async () => {
  await assertFails(getDoc(doc(anonymous(), "tasks/t1")));
  await assertFails(setDoc(doc(anonymous(), "tasks/t2"), { id: "t2" }));
});

test("other signed-in users cannot read or write", async () => {
  await assertFails(getDoc(doc(stranger(), "tasks/t1")));
  await assertFails(setDoc(doc(stranger(), "holidays/2026-11-10"), {}));
  await assertFails(deleteDoc(doc(stranger(), "tasks/t1")));
});

test("owner cannot write outside the app's collections", async () => {
  await assertFails(setDoc(doc(owner(), "other/x"), {}));
});

test("the retired MPP profile collection is denied to the owner", async () => {
  await assertFails(getDoc(doc(owner(), "mppProfile/default")));
  await assertFails(setDoc(doc(owner(), "mppProfile/default"), { provinceId: "94" }));
});

// Pins the shapes the fiscal-year import writes; the rules admit any shape from the owner.
test("owner can write an imported task and an MPP holiday shape", async () => {
  await assertSucceeds(setDoc(doc(owner(), "tasks/imported"), {
    id: "imported",
    date: "2026-11-05",
    slot: "AFTERNOON",
    timeStart: "13:00",
    timeEnd: "16:30",
    project: "ประชุม",
    mpp: {
      kind: "mission",
      type: 1,
      status: "missing",
      mppId: "TEST-1=",
      values: { "stkhldr[0][group_psn_id]": "GP-000001", "cnflct_axs[]": ["TX-000001"] },
      attachments: [{ kind: "pdf", name: "a.pdf", url: "https://mpp.sbpac.go.th/files/mission1/a.pdf" }],
      lastImportedAt: "2026-12-13T03:00:00.000Z",
    },
  }));
  await assertSucceeds(setDoc(doc(owner(), "holidays/2026-12-05"), {
    date: "2026-12-05",
    source: "mpp",
    mpp: { id: "TEST-H=", status: "sent" },
  }));
});

test("the owner may read and write sync/state", async () => {
  await assertSucceeds(setDoc(doc(owner(), "sync/state"), { leaseBy: "a", leaseUntil: 1 }));
  await assertSucceeds(getDoc(doc(owner(), "sync/state")));
});

test("signed-out visitors and other users cannot touch sync/state", async () => {
  await assertFails(getDoc(doc(anonymous(), "sync/state")));
  await assertFails(setDoc(doc(anonymous(), "sync/state"), { leaseBy: "a" }));
  await assertFails(getDoc(doc(stranger(), "sync/state")));
  await assertFails(setDoc(doc(stranger(), "sync/state"), { leaseBy: "a" }));
});
