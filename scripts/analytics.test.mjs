import assert from "node:assert/strict";
import { trackEvent, requestPrint } from "../artifacts/employee-performance/src/lib/analytics.ts";

// No browser (SSR/tooling), no injected tracker, blocked tracker, and async failures
// must all leave business actions unaffected.
trackEvent("schedule_saved", { mode: "created" });
globalThis.window = { print() {} };
trackEvent("schedule_saved", { mode: "updated" });
let printed = 0;
window.print = () => { printed++; };
window.umami = { track() { throw new Error("Tracker blocked"); } };
requestPrint("schedule", "pdf");
assert.equal(printed, 1);
window.umami = { track: () => Promise.reject(new Error("Network unavailable")) };
trackEvent("evaluation_saved", { mode: "upsert" });
await new Promise(resolve => setTimeout(resolve, 0));
const events = [];
window.umami = { track(name, data) { events.push({ name, data }); } };
trackEvent("employee_changed", { action: "archived" });
trackEvent("evaluation_saved", { mode: "upsert" });
trackEvent("schedule_saved", { mode: "created" });
requestPrint("archive");
requestPrint("statistics", "pdf");
assert.equal(printed, 3);
assert.deepEqual(events, [
  { name: "employee_changed", data: { action: "archived" } },
  { name: "evaluation_saved", data: { mode: "upsert" } },
  { name: "schedule_saved", data: { mode: "created" } },
  { name: "export_requested", data: { document_type: "archive", format: "print" } },
  { name: "export_requested", data: { document_type: "statistics", format: "pdf" } },
]);
assert.ok(events.every(e => /^[a-z_]{1,49}$/.test(e.name)));
delete globalThis.window;
console.log("PASS: analytics no-op, blocked/async tracker isolation, fixed event dimensions and preserved printing.");
