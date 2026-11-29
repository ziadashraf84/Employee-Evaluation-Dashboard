import assert from "node:assert/strict";
import { createRequire } from "node:module";
const requireApi = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const { build } = requireApi("esbuild");
const output = await build({
  entryPoints: ["artifacts/employee-performance/src/lib/schedule.ts"],
  tsconfig: "artifacts/employee-performance/tsconfig.json",
  bundle: true, write: false, platform: "node", format: "esm",
});
const calendar = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString("base64")}`);
const days = calendar.monthDays("2026-11");
assert.equal(days.length, 30);
assert.deepEqual(days[0], { day: 1, dow: 0 });
assert.equal(calendar.monthDays("2024-02").length, 29);
assert.equal(calendar.monthDays("2026-02").length, 28);
assert.equal(calendar.monthDays("2026-12").length, 31);
const employee = { employeeId: 1, name: '=HYPERLINK("test")', defaultShift: "morning", weeklyDaysOff: [5, 6], overrides: [] };
assert.deepEqual(calendar.assignmentFor(employee, 6, 5), { a: "off", overridden: false });
assert.deepEqual(calendar.assignmentFor({ ...employee, employeeId: 2, weeklyDaysOff: [0] }, 6, 5), { a: "morning", overridden: false });
assert.deepEqual(calendar.assignmentFor({ ...employee, overrides: [{ day: 6, assignment: "night" }] }, 6, 5), { a: "night", overridden: true });
assert.equal(calendar.shiftDuration({ key: "night", startTime: "23:00", endTime: "07:00" }), 8);
assert.equal(calendar.crossesMidnight({ key: "night", startTime: "23:00", endTime: "07:00" }), true);
assert.equal(calendar.shiftHoursValid({ key: "morning", startTime: "08:00", endTime: "08:00" }), false);
const csv = calendar.buildScheduleCsv({
  month: "2026-12", revision: 1, updatedAt: null,
  shifts: [
    { key: "morning", startTime: "08:00", endTime: "16:00" },
    { key: "evening", startTime: "16:00", endTime: "00:00" },
    { key: "night", startTime: "23:00", endTime: "07:00" },
  ],
  employees: [employee],
});
assert.ok(csv.startsWith("\uFEFF"));
assert.ok(csv.includes("31 Thu"), "CSV contains the final day of a long month.");
assert.ok(csv.includes("23:00 - 07:00 (+1 day)"));
assert.ok(csv.includes("'=HYPERLINK"), "Editable names cannot execute spreadsheet formulas.");
assert.ok(csv.includes("Fri Sat"));
console.log("PASS: schedule weekdays, independent days off, overrides, overnight hours and complete formula-safe CSV.");
