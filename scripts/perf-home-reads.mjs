// Node 24+ from the repo root. Run once per revision in a fresh process.
// GOOGLE_APPLICATION_CREDENTIALS=... node scripts/perf-home-reads.mjs [staffCode]
// Copy this script to the old checkout to compare. --ledger measures KPI alone.
// Read-only: no browser, external Sheets/StoreHub calls, transactions or writes.
// Counts returned docs, not minimum charges for empty queries or index entries.
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { createHash } from "node:crypto";
import { Query, Firestore, DocumentReference, WriteBatch } from "firebase-admin/firestore";

if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  const key = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"));
  process.env.FIREBASE_PROJECT_ID = key.project_id;
  process.env.FIREBASE_CLIENT_EMAIL = key.client_email;
  process.env.FIREBASE_PRIVATE_KEY = key.private_key;
}
if (!process.env.FIREBASE_PRIVATE_KEY || !process.env.FIREBASE_CLIENT_EMAIL || !process.env.FIREBASE_PROJECT_ID) {
  throw new Error("Firebase Admin credentials required");
}

// Stand in for a single RSC request in Node, where React.cache is otherwise a no-op.
const require = createRequire(import.meta.url);
let requestCache = new Map();
require("react").cache = (fn) => (...args) => {
  if (!requestCache) return fn(...args);
  if (!requestCache.has(fn)) requestCache.set(fn, new Map());
  const calls = requestCache.get(fn);
  const key = JSON.stringify(args);
  if (!calls.has(key)) calls.set(key, fn(...args));
  return calls.get(key);
};
const stub = (code) => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(code) });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return stub("");
    if (specifier === "next/server") return stub("export const NextResponse = Response");
    if (specifier.endsWith("/auth.ts")) return stub("export const requireUser = async () => globalThis.viewer");
    if (specifier === "google-auth-library" && context.parentURL?.endsWith("/customer-orders-server.ts")) {
      return stub("export class JWT { async getAccessToken() { return {} } }");
    }
    return next(specifier, context);
  }
});

let phase = "server";
const counts = {};
const failures = [];
function count(name, docs) {
  const row = counts[phase + "/" + name] ??= { calls: 0, docs: 0 };
  row.calls++;
  row.docs += docs;
}
const get = Query.prototype.get;
Query.prototype.get = async function (...args) {
  try {
    const snap = await get.apply(this, args);
    count(this._queryOptions.collectionId, snap.size);
    return snap;
  } catch (err) { failures.push(err.code); throw err; }
};
const getAll = Firestore.prototype.getAll;
Firestore.prototype.getAll = async function (...args) {
  try {
    const docs = await getAll.apply(this, args);
    count(docs[0].ref.parent.id, docs.filter(d => d.exists).length);
    return docs;
  } catch (err) { failures.push(err.code); throw err; }
};
const blocked = async () => { throw new Error("Read-only benchmark"); };
WriteBatch.prototype.commit = blocked;
for (const method of ["update", "create", "delete", "set"]) DocumentReference.prototype[method] = blocked;
// Skip the StoreHub rate limiter transaction. Supply empty external responses so
// SalesProgress still issues the real Firestore queries for its current month.
Firestore.prototype.runTransaction = async () => 0;
process.env.STOREHUB_USER = process.env.STOREHUB_PASS = "benchmark";
const routes = new Map();
globalThis.fetch = async (url, options) => {
  if (options?.method && options.method !== "GET") return blocked();
  if (url.startsWith("https://sheets.googleapis.com/")) return Response.json({ values: [] });
  if (url.startsWith("https://api.storehubhq.com/")) return Response.json([]);
  const request = new Request(new URL(url, "http://localhost"));
  const path = new URL(request.url).pathname;
  const route = routes.get(path);
  if (!route) throw new Error("Unexpected request: " + path);
  const response = await route.GET(request);
  if (!response.ok) throw new Error(path + " failed: " + response.status);
  return response;
};

const lib = name => import("../lib/" + name + ".ts");
const ledger = await lib("performance-daily-store");
const fingerprint = data => createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 16);
async function home() {
  const [staff, manual, feed, delivery, orders, targets, docs, flower, notes, mistakes, exams, exam,
    schedule, tasks, projects, assignments, parcels, checklist, records, keys, workflow, weekly, events] =
    await Promise.all(["staff-store", "performance-service-records", "assigned-work-feed", "delivery-tasks-server",
      "customer-orders-server", "team-targets-server", "staff-documents-server", "flower-target-server",
      "meeting-notes", "kpi-v2-store", "exam-run-store", "exam-run", "shift-schedule-store", "store-tasks-store",
      "work-projects-store", "work-assignments-store", "parcel-orders-store", "daily-checklist-store",
      "work-records-client", "work-records", "workflow-records", "weekly-event-store", "weekly-event-tasks"].map(lib));
  for (const name of ["schedule", "store-tasks", "work-projects", "work-tasks", "parcel-orders", "checklist-config", "work-records"]) {
    routes.set("/api/" + name, await import("../app/api/" + name + "/route.ts"));
  }
  const page = readFileSync("app/(dashboard)/page.tsx", "utf8");
  const summary = readFileSync("components/TodaySummary.tsx", "utf8");
  const code = process.argv[2] || "UP-003";
  const date = workflow.formatWorkDate();
  const { DELIVERY_BRANCH } = await lib("delivery-tasks");
  const start = performance.now();
  const viewer = (await staff.ensureStaffLoaded()).find(row => row.active && row.onRoster && row.code === code);
  if (!viewer) throw new Error("Choose an active staff code");
  globalThis.viewer = { email: viewer.email, role: viewer.role };
  const [daily, branch] = await Promise.all([
    page.includes("fetchPerformanceDailyStore()") ? ledger.fetchPerformanceDailyStore().then(s =>
      manual.assignedWorkRecordsForDate(s.assignedWorkRecords, date)) : manual.fetchAssignedWorkRecords(date),
    delivery.workBranchFor(code, date)
  ]);
  const sync = branch === DELIVERY_BRANCH ? delivery.syncDeliveryTasks(new Date(), true) : [];
  const [shift, raw] = await Promise.all([delivery.fetchShiftForStaff(branch, date, code), feed.fetchAssignedWorkFeed(branch, date, code)]);
  const visible = feed.assignedWorkFeedForViewer(raw, { isAdmin: false, employeeCode: code });
  const coreMs = Math.round(performance.now() - start);
  const [deliveries, customer, sales] = await Promise.all([
    sync, orders.fetchCustomerOrders(), targets.loadTeamTargets(date.slice(0, 7)),
    docs.staffForEmail(viewer.email).then(person => person && docs.getDocRecord(docs.docIdFor(person))),
    flower.getFlowerMonth(), notes.fetchMeetingNotes(), mistakes.fetchMistakes(code),
    Promise.all([exams.fetchOpenSetSummaries(), exams.fetchAttemptSummaries(code)]).then(([sets, attempts]) =>
      exams.fetchSetSummaries(attempts.filter(a => !exam.isSubmitted(a, Date.now()) && !sets.some(s => s.id === a.setId)).map(a => a.setId)))
  ]);
  if (customer.errors.length) throw new Error("Incomplete order feed");
  const serverMs = Math.round(performance.now() - start);
  const serverDocs = Object.values(counts).reduce((sum, row) => sum + row.docs, 0);
  phase = "client";
  requestCache = null;
  // Replay initial client effects together. Both siblings call each of these
  // three loaders. Let the actual client stores decide whether to share a GET.
  const siblings = () => [tasks.fetchStoreTasks(branch, date), projects.fetchProjectsForStaff(branch, code),
    schedule.fetchShiftForStaffDate(branch, date, code)];
  const days = summary.includes("days: 0") ? 0 : workflow.WORKFLOW_HISTORY_DAYS;
  await Promise.all([...siblings(), ...siblings(), checklist.fetchChecklistConfig(branch), parcels.fetchParcelFeed(branch),
    assignments.fetchMyAssignments(branch, date, code), assignments.fetchOpenHandoffs(branch),
    records.fetchWorkRecordRange("daily", keys.dailyScopeKey(keys.shiftWorkDate(date, -days)), keys.dailyScopeKey(date)),
    branch === "bangkae" && events.weeklyEventsActiveOn(date).length ? weekly.fetchWeeklyEventPayload(date) : null]);
  return { date, branch, coreMs, serverDocs, serverMs, totalMs: Math.round(performance.now() - start),
    sampleHash: fingerprint([daily, visible, shift, deliveries, customer.orders, sales.progress]) };
}
async function measureLedger() {
  const start = performance.now();
  const result = await ledger.fetchPerformanceDailyStore();
  return { totalMs: Math.round(performance.now() - start), ledgerHash: fingerprint(result) };
}
const result = await (process.argv[2] === "--ledger" ? measureLedger() : home());
if (failures.length) throw new Error("Firestore reads failed: " + failures.join(","));
console.table(counts);
console.log({ ...result, docs: Object.values(counts).reduce((sum, row) => sum + row.docs, 0) });
