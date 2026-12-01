// Development-only; claims an unused year and cleans up only its own calendar/rows.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const requireDb = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = requireDb("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let auth, year, employeeId;
const ownedMonths = [];
const body = s => ({ revision: s.revision, shifts: s.shifts, employees: s.employees, holidays: s.holidays, holidayRevision: s.holidayRevision });
async function request(month, input, status = 200) {
  const response = await fetch(`http://localhost:80/api/schedules${input ? `/${month}` : `?month=${month}`}`, {
    method: input ? "PUT" : "GET", headers: { "Content-Type": "application/json", ...auth.headers },
    ...(input ? { body: JSON.stringify(input) } : {}),
  });
  assert.equal(response.status, status, `Schedule ${input ? "save" : "read"} returned ${response.status}, expected ${status}.`);
  return response.json();
}
try {
  auth = await createDevelopmentAccessSession("admin");
  for (let candidate = 1905; candidate < 1950 && !year; candidate++) {
    const occupied = await pool.query("SELECT 1 FROM monthly_schedules WHERE month LIKE $1 LIMIT 1", [`${candidate}-%`]);
    if (occupied.rowCount) continue;
    const unsaved = await request(`${candidate}-01`);
    assert.equal(unsaved.holidays.length >= 4, true);
    const claimed = await pool.query(
      "INSERT INTO schedule_holiday_years(year,revision,holidays) VALUES($1,1,$2::jsonb) ON CONFLICT DO NOTHING RETURNING year",
      [candidate, JSON.stringify(unsaved.holidays)],
    );
    if (claimed.rowCount) year = candidate;
  }
  assert(year, "No unused fixture year is available.");
  const inserted = await pool.query("INSERT INTO employees(name,shift,sort_order) VALUES('Holiday regression fixture','morning',0) RETURNING id");
  employeeId = inserted.rows[0].id;
  for (const suffix of ["01", "02"]) {
    const month = `${year}-${suffix}`;
    const result = await pool.query(
      "INSERT INTO monthly_schedules(month,configuration,revision) VALUES($1,$2::jsonb,1) ON CONFLICT DO NOTHING RETURNING month",
      [month, JSON.stringify({
        shifts: [
          { key: "morning", startTime: "08:00", endTime: "16:00" },
          { key: "evening", startTime: "16:00", endTime: "00:00" },
          { key: "night", startTime: "00:00", endTime: "08:00" },
        ],
        employees: suffix === "01" ? [{ employeeId, name: "Holiday regression fixture", defaultShift: "morning", weeklyDaysOff: [5, 6], overrides: [{ day: 31, assignment: "night" }] }] : [],
      })],
    );
    assert.equal(result.rowCount, 1, "A fixture month was claimed concurrently; do not touch it.");
    ownedMonths.push(month);
  }
  const january = `${year}-01`, february = `${year}-02`;
  const jan0 = await request(january), feb0 = await request(february);
  const originalPatterns = structuredClone(jan0.employees);
  const custom = body(jan0);
  custom.shifts = custom.shifts.map(s => s.key === "morning" ? { ...s, startTime: "09:00" } : s);
  custom.holidays = custom.holidays.map(h => h.kind === "founding-day"
    ? { ...h, name: "Founding fixture", startDate: `${year}-01-31`, endDate: `${year}-02-02`, status: "estimated" } : h);
  let jan = await request(january, custom);
  assert.equal(jan.holidayRevision, 2);
  assert.deepEqual(jan.employees, originalPatterns, "Holiday edits preserve employee names, classifications, weekly days off and overrides.");
  assert.deepEqual(jan.shifts, custom.shifts, "Holiday saves retain simultaneous shift-hour edits.");
  let feb = await request(february);
  assert.equal(feb.holidays.find(h => h.kind === "founding-day").name, "Founding fixture");
  assert.equal(feb.holidayRevision, 2);
  await request(february, body(feb0), 409);
  assert.equal((await request(february)).revision, feb0.revision, "Annual conflicts roll back the accompanying month save.");
  await request(january, { ...body(jan0), holidayRevision: jan.holidayRevision }, 409);
  assert.equal((await request(january)).holidayRevision, 2, "A stale month cannot change the annual calendar.");
  for (const patch of [
    { startDate: `${year}-02-30`, endDate: `${year}-03-01` },
    { startDate: `${year}-03-03`, endDate: `${year}-03-02` },
    { startDate: `${year + 1}-01-01`, endDate: `${year + 1}-01-02` },
    { startDate: `${year}-01-01`, endDate: `${year}-02-01` },
    { name: "  " },
  ]) {
    await request(january, { ...body(jan), holidays: jan.holidays.map((h, i) => i === 0 ? { ...h, ...patch } : h) }, 400);
  }
  await request(january, { ...body(jan), holidayRevision: undefined }, 400);
  await request(january, { ...body(jan), holidays: jan.holidays.map((h, i) => i === 0 ? { ...h, id: "unknown-holiday" } : h) }, 400);
  jan = await request(january, { ...body(jan), holidays: jan.holidays.map(h => h.kind === "founding-day" ? { ...h, enabled: false } : h) });
  assert.equal((await request(february)).holidays.find(h => h.kind === "founding-day").enabled, false);
  const annualBeforeLegacy = jan.holidays;
  const annualRevisionBeforeLegacy = jan.holidayRevision;
  jan = await request(january, { revision: jan.revision, shifts: jan.shifts, employees: jan.employees });
  assert.deepEqual(jan.holidays, annualBeforeLegacy, "Clients omitting holiday fields never erase them.");
  assert.equal(jan.holidayRevision, annualRevisionBeforeLegacy);
  await pool.query("UPDATE access_users SET role='viewer' WHERE clerk_user_id=$1", [auth.userId]);
  const viewer = await request(january);
  assert.deepEqual(viewer.holidays, annualBeforeLegacy);
  await request(january, body(viewer), 403);
  await pool.query("UPDATE access_users SET role='evaluator' WHERE clerk_user_id=$1", [auth.userId]);
  jan = await request(january, { ...body(jan), holidays: jan.holidays.map(h => h.kind === "eid-fitr"
    ? { ...h, name: "Cross-year fixture", startDate: `${year}-12-31`, endDate: `${year + 1}-01-02` } : h) });
  const nextJanuary = await request(`${year + 1}-01`);
  assert(nextJanuary.carryInHolidays.some(h => h.name === "Cross-year fixture" && h.endDate === `${year + 1}-01-02`));
  jan = await request(january); feb = await request(february);
  const parallel = await Promise.all([
    request(january, { ...body(jan), holidays: jan.holidays.map(h => ({ ...h, name: `First ${h.kind}` })) }).then(() => 200).catch(e => {
      if (e.message.includes("returned 409")) return 409; throw e;
    }),
    request(february, { ...body(feb), holidays: feb.holidays.map(h => ({ ...h, name: `Second ${h.kind}` })) }).then(() => 200).catch(e => {
      if (e.message.includes("returned 409")) return 409; throw e;
    }),
  ]);
  assert.deepEqual(parallel.sort(), [200, 409], "Concurrent annual changes from different months must not overwrite one another.");
  console.log("Holiday persistence, legacy preservation, role permissions, range validation, cross-year carry-in and annual/month conflicts passed.");
} finally {
  for (const month of ownedMonths) await pool.query("DELETE FROM monthly_schedules WHERE month=$1", [month]);
  if (year) await pool.query("DELETE FROM schedule_holiday_years WHERE year=$1", [year]);
  if (employeeId) await pool.query("DELETE FROM employees WHERE id=$1", [employeeId]);
  if (auth) await auth.cleanup();
  await pool.end();
}
