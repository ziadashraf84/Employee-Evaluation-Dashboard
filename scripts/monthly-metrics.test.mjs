import assert from "node:assert/strict";
import { createRequire } from "node:module";
const requireApi = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const { build } = requireApi("esbuild");
const result = await build({
  entryPoints: ["artifacts/employee-performance/src/lib/perf.ts"],
  tsconfig: "artifacts/employee-performance/tsconfig.json",
  bundle: true, write: false, platform: "node", format: "esm",
});
const metrics = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
assert.deepEqual(metrics.CRITERIA.map(c => c.short), [
  "Quality", "Communication", "Teamwork", "Initiative", "Problem solving", "Time mgmt.", "Compliance", "Goals",
]);
const values = Object.fromEntries(metrics.CRITERIA.map(c => [c.key, 4]));
assert.equal(metrics.scoreOf({ ...values, tasks: 0, tickets: 0 }), 80);
assert.equal(metrics.scoreOf({ ...values, tasks: 1000000, tickets: 9000000 }), 80);
const employee = { id: 1, name: "Monthly fixture", shift: "morning", sortOrder: 0 };
const evaluation = {
  id: null, source: "legacy", month: "2026-11", employeeId: 1,
  tasks: 123, tickets: 456, ...values, score: 80, updatedAt: "2026-11-20T12:00:00Z",
};
const rows = metrics.buildRows([employee], [evaluation]);
assert.equal(rows[0].tasks, 123);
assert.equal(metrics.totals(rows).evaluated, 1);
const csv = metrics.buildCsv(rows, { month: "2026-11", shift: "all", search: "" });
assert.ok(!csv.includes('"Days"') && !csv.includes("Evaluated days"), "No day count in evaluation export.");
for (const key of ["Tasks", "Tickets", ...metrics.CRITERIA.map(c => c.short), "Overall %"]) {
  assert.ok(csv.includes(`"${key}"`), `Monthly export column: ${key}`);
}
assert.ok(csv.includes('"123"') && csv.includes('"456"'));
console.log("PASS: exact monthly metric labels, count-only Tasks/Tickets, single employee-month totals, complete CSV with no Days column.");
