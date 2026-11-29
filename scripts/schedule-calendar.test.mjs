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
const schedule = {
  month: "2026-12", revision: 1, updatedAt: null,
  shifts: [
    { key: "morning", startTime: "08:00", endTime: "16:00" },
    { key: "evening", startTime: "16:00", endTime: "00:00" },
    { key: "night", startTime: "23:00", endTime: "07:00" },
  ],
  employees: [employee],
};
const csv = calendar.buildScheduleCsv(schedule);
assert.ok(csv.startsWith("\uFEFF"));
assert.ok(csv.includes("31 Thu"), "CSV contains the final day of a long month.");
assert.ok(csv.includes("23:00 - 07:00 (+1 day)"));
assert.ok(csv.includes("'=HYPERLINK"), "Editable names cannot execute spreadsheet formulas.");
assert.ok(csv.includes("Fri Sat"));
const active = [
  { id: 100002, name: "New colleague", shift: "night", sortOrder: 0 },
  { id: employee.employeeId, name: "Renamed colleague", shift: "evening", sortOrder: 1 },
];
const dirtySchedule = {
  ...schedule,
  shifts: schedule.shifts.map(s => s.key === "morning" ? { ...s, startTime: "09:30" } : s),
  employees: [{ ...employee, weeklyDaysOff: [0, 1], overrides: [{ day: 20, assignment: "vacation" }] }],
};
const synced = calendar.reconcileRoster(dirtySchedule, active);
assert.deepEqual(synced.employees.map(e => e.employeeId), active.map(e => e.id), "Active roster order is retained.");
assert.deepEqual(synced.employees[1].weeklyDaysOff, [0, 1], "Unsaved weekly pattern survives synchronization.");
assert.deepEqual(synced.employees[1].overrides, [{ day: 20, assignment: "vacation" }], "Unsaved individual day edit survives.");
assert.equal(synced.shifts[0].startTime, "09:30", "Unsaved hours survive.");
assert.equal(synced.employees[1].name, "Renamed colleague");
assert.equal(synced.employees[1].defaultShift, employee.defaultShift, "Personal schedule assignment is not reset by master-shift edits.");
assert.deepEqual(synced.employees[0].weeklyDaysOff, []);
assert.equal(calendar.reconcileRoster(synced, active), synced, "Repeated roster refresh is a no-op.");
assert.deepEqual(calendar.reconcileRoster(synced, active.slice(0, 1)).employees.map(e => e.employeeId), [100002]);
console.log("PASS: calendar/off/overnight/CSV rules plus automatic roster order, rename, add/remove and preservation of unsaved hours and day patterns.");
