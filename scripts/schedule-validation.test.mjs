import assert from "node:assert/strict";
import { scheduleMonthDays, scheduleValidationError } from "../artifacts/api-server/src/lib/schedule-validation.ts";

const fixture = () => ({
  shifts: [
    { key: "morning", startTime: "08:00", endTime: "16:00" },
    { key: "evening", startTime: "16:00", endTime: "00:00" },
    { key: "night", startTime: "00:00", endTime: "08:00" },
  ],
  employees: [
    { employeeId: 1, name: "Test", weeklyDaysOff: [5, 6], overrides: [] },
  ],
});
assert.equal(scheduleMonthDays("2024-02"), 29);
assert.equal(scheduleMonthDays("2026-02"), 28);
assert.equal(scheduleMonthDays("2026-11"), 30);
assert.equal(scheduleMonthDays("2026-12"), 31);
for (const month of ["2026-00", "2026-13", "26-11", "2026-1", "0000-01", "2101-01"]) {
  assert.equal(scheduleMonthDays(month), null);
}
assert.equal(scheduleValidationError("2026-11", fixture()), null, "Overnight shift accepted");
let data = fixture();
data.shifts[0].endTime = "08:00";
assert.match(scheduleValidationError("2026-11", data), /must differ/);
data = fixture(); data.shifts[2].key = "morning";
assert.match(scheduleValidationError("2026-11", data), /exactly once/);
data = fixture(); data.employees.push({ ...data.employees[0] });
assert.match(scheduleValidationError("2026-11", data), /only once/);
data = fixture(); data.employees[0].weeklyDaysOff = [5, 5];
assert.match(scheduleValidationError("2026-11", data), /must be unique/);
data = fixture(); data.employees[0].overrides = [{ day: 29, assignment: "off" }];
assert.match(scheduleValidationError("2026-02", data), /does not exist/);
assert.equal(scheduleValidationError("2024-02", data), null);
data.employees[0].overrides.push({ day: 29, assignment: "night" });
assert.match(scheduleValidationError("2024-02", data), /only one override/);
console.log("PASS: schedule calendars, leap years, overnight shifts and duplicate/date validation.");
