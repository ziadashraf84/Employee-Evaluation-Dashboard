import assert from "node:assert/strict";
import { offsetMonth, statisticsPeriod } from "../artifacts/api-server/src/lib/performance-periods.ts";
import { nextStatisticsRefresh, statisticsRangeStart } from "../artifacts/employee-performance/src/lib/statistics-period.ts";

assert.equal(offsetMonth("2026-01", -1), "2025-12");
assert.equal(offsetMonth("2024-02", 1), "2024-03");
assert.deepEqual(statisticsPeriod("2026-01-01", "6"), { start: "2025-06-01", end: "2026-01-01" });
assert.deepEqual(statisticsPeriod("2026-01-01", "12"), { start: "2024-12-01", end: "2026-01-01" });
assert.deepEqual(statisticsPeriod("2026-01-01", "all"), { start: undefined, end: "2026-01-01" });
assert.equal(statisticsRangeStart("2026-01-01", "6"), "2025-07");
assert.equal(statisticsRangeStart("2026-01-01", "12"), "2025-01");
assert.equal(nextStatisticsRefresh(new Date("2024-02-29T20:59:59Z")), 2000, "Leap-day Riyadh rollover");
assert.equal(nextStatisticsRefresh(new Date("2026-12-31T20:59:59Z")), 2000, "Year-end Riyadh rollover");
assert.equal(nextStatisticsRefresh(new Date("2026-12-31T21:00:00Z")), 2_147_483_647, "Long waits respect browser timer limit");
assert.ok(nextStatisticsRefresh(new Date("2026-11-20T00:00:00Z")) > 60_000, "Closed months are not polled every minute");
console.log("PASS: statistics bounds, extra comparison month, leap year, Riyadh month/year rollover and timer limit.");
