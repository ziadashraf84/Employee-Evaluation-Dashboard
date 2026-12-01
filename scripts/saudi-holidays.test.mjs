import assert from "node:assert/strict";
import { createRequire } from "node:module";
const requireApi = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const { build } = requireApi("esbuild");
async function load(entry) {
  const result = await build({ entryPoints: [entry], tsconfig: "artifacts/employee-performance/tsconfig.json", bundle: true, write: false, platform: "node", format: "esm" });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
}
const [server, ui, roster] = await Promise.all([
  load("artifacts/api-server/src/lib/saudi-holidays.ts"),
  load("artifacts/employee-performance/src/lib/holidays.ts"),
  load("artifacts/employee-performance/src/lib/schedule.ts"),
]);
const defaults = server.defaultSaudiHolidays(2026);
const find = (entries, kind) => entries.find(e => e.kind === kind);
assert.equal(find(defaults, "national-day").startDate, "2026-09-23");
assert.equal(find(defaults, "founding-day").startDate, "2026-02-22");
assert.equal(find(defaults, "eid-fitr").startDate, "2026-03-20");
assert.equal(find(defaults, "eid-adha").startDate, "2026-05-27");
assert.equal(find(defaults, "eid-fitr").status, "estimated");
assert.equal(find(defaults, "eid-adha").status, "estimated");
assert.equal(find(server.defaultSaudiHolidays(2027), "eid-fitr").startDate, "2027-03-09");
assert.equal(server.defaultSaudiHolidays(2033).filter(e => e.kind === "eid-fitr").length, 2);
for (let year = 1900; year <= 2100; year++) {
  const holidays = server.defaultSaudiHolidays(year);
  assert.equal(server.holidayValidationError(year, holidays), null);
  assert(holidays.every(h => h.startDate === h.endDate), "Defaults never invent leave periods.");
}
const input = defaults.map(h => ({ ...h }));
const holiday = find(input, "founding-day");
holiday.name = " Team holiday ";
holiday.startDate = "2026-01-31";
holiday.endDate = "2026-02-02";
assert.equal(find(server.defaultSaudiHolidays(2026), "founding-day").name, "Founding Day", "Cached defaults cannot be mutated by a caller.");
assert.equal(server.holidayValidationError(2026, input), null);
assert.deepEqual(ui.validateHolidays(input, "2026"), {});
assert.equal(find(server.normalizeHolidays(input), "founding-day").name, "Team holiday");
for (const [startDate, endDate] of [
  ["2026-02-30", "2026-03-01"], ["2026-02-03", "2026-02-02"],
  ["2027-02-01", "2027-02-02"], ["2026-02-01", "2026-03-04"],
]) {
  const invalid = input.map(h => h.id === holiday.id ? { ...h, startDate, endDate } : h);
  assert(server.holidayValidationError(2026, invalid));
  assert(Object.keys(ui.validateHolidays(invalid, "2026")).length);
}
const longest = input.map(h => h.id === holiday.id ? { ...h, startDate: "2026-02-01", endDate: "2026-03-03" } : h);
assert.equal(server.holidayValidationError(2026, longest), null);
assert.deepEqual(ui.validateHolidays(longest, "2026"), {});
assert(server.holidayValidationError(2026, [...input.slice(0, -1), input[0]]));
const base = {
  month: "2026-01", revision: 7, updatedAt: null, holidayRevision: 2,
  holidays: input, carryInHolidays: [],
  shifts: [
    { key: "morning", startTime: "08:00", endTime: "16:00" },
    { key: "evening", startTime: "16:00", endTime: "00:00" },
    { key: "night", startTime: "00:00", endTime: "08:00" },
  ],
  employees: [{ employeeId: 1, name: "Holiday fixture", jobPosition: "Supervisor", defaultShift: "morning", weeklyDaysOff: [5, 6], overrides: [{ day: 31, assignment: "night" }] }],
};
assert.equal(ui.dayMarker(ui.holidaysOnDay(ui.monthHolidays(base), base.month, 31)), "FD");
assert.equal(ui.monthHolidays({ ...base, holidays: input.map(h => ({ ...h, enabled: false })) }).length, 0);
const feb = { ...base, month: "2026-02" };
assert.equal(ui.holidaysOnDay(ui.monthHolidays(feb), feb.month, 2).length, 1);
assert.equal(ui.holidaysOnDay(ui.monthHolidays(feb), feb.month, 3).length, 0);
const carry = { ...holiday, id: "founding-day-2025", startDate: "2025-12-31", endDate: "2026-01-02" };
const fresh = { ...base, holidayRevision: 3, holidays: input.map(h => ({ ...h, name: `${h.name} updated` })), carryInHolidays: [carry] };
const draft = { ...base, shifts: base.shifts.map(h => ({ ...h, startTime: "09:00" })), employees: base.employees.map(e => ({ ...e, weeklyDaysOff: [0, 1] })) };
const merged = ui.mergeHolidayRefresh(draft, base, fresh);
assert.deepEqual(merged.shifts, draft.shifts);
assert.deepEqual(merged.employees, draft.employees);
assert.equal(merged.revision, draft.revision, "Calendar refresh must not bypass month revision protection.");
assert.equal(merged.holidayRevision, 3);
assert.deepEqual(merged.holidays, fresh.holidays);
assert.deepEqual(merged.carryInHolidays, [carry]);
const holidayDraft = { ...draft, holidays: input.map(h => ({ ...h, name: "My unsaved name" })) };
const guarded = ui.mergeHolidayRefresh(holidayDraft, base, fresh);
assert.deepEqual(guarded.holidays, holidayDraft.holidays);
assert.equal(guarded.holidayRevision, 2, "Unsaved annual edits keep their expected revision and must conflict rather than overwrite.");
assert.deepEqual(guarded.shifts, draft.shifts);
assert.deepEqual(guarded.carryInHolidays, [carry], "Read-only previous-year ranges can refresh even while this year's data is dirty.");
const csv = roster.buildScheduleCsv(base);
const rows = csv.replace(/^\uFEFF/, "").split("\r\n").map(r => r.split(","));
const markerRow = rows.find(r => r.includes("Holiday marker"));
const headerRow = rows.find(r => r[0] === "Shift group");
const staffRow = rows.find(r => r[1] === "Holiday fixture");
assert.equal(headerRow.length, 36);
assert.equal(markerRow.length, 36);
assert.equal(staffRow.length, 36);
assert.equal(markerRow[35], "FD", "Holiday markers align with the final day, after all five metadata columns.");
assert.equal(staffRow[35], "N", "Holiday annotation never replaces an override assignment.");
assert(csv.includes("2026-01-31 to 2026-02-02"));
assert(csv.includes("Confirmed by team"));
assert.deepEqual(base.employees[0].weeklyDaysOff, [5, 6]);
assert.equal(ui.monthHolidays({ ...base, carryInHolidays: [carry] }).find(h => h.id === carry.id).carryIn, true);
console.log("Saudi calendar, validation, cross-month/year markers, protected drafts and 31-day CSV checks passed.");
