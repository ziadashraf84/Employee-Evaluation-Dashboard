// One-shot development-only phases. Private fixture state is ignored by Git.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const requireDb = createRequire(new URL("../lib/db/package.json", import.meta.url));
const requireApi = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const { Pool } = requireDb("pg");
const { clerkClient } = requireApi("@clerk/express");
if (process.env.NODE_ENV === "production" || !process.env.CLERK_SECRET_KEY?.startsWith("sk_test_")) throw new Error("Development fixtures only.");
const directory = "generated-artifacts/report-roster-browser";
const manifestPath = `${directory}/manifest.json`;
const ticketPath = `${directory}/ticket.txt`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const save = async manifest => writeFile(manifestPath, JSON.stringify(manifest), { mode: 0o600 });
const fields = value => ({
  tasks: 10, tickets: 20, quality: value, communication: value, teamwork: value, initiative: value,
  problemSolving: value, timeManagement: value, compliance: value, achievement: value,
});
const phase = process.argv[2];
try {
  if (phase === "prepare") {
    await mkdir(directory, { recursive: true });
    try { await readFile(manifestPath); throw new Error("Clean up the previous fixture first."); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    const auth = await createDevelopmentAccessSession();
    const manifest = { userId: auth.userId, email: auth.email, marker: `Roster browser ${randomUUID()}`, employeeIds: [] };
    await save(manifest);
    async function api(path, method = "GET", data) {
      const response = await fetch(`http://localhost:80/api${path}`, {
        method, headers: { ...auth.headers, "Content-Type": "application/json" },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      });
      if (!response.ok) throw new Error(`Fixture ${method} ${path}: ${response.status}`);
      return response.json();
    }
    for (let year = 1970; year < 1990; year++) {
      const month = `${year}-06`;
      const found = await pool.query(`SELECT EXISTS(SELECT 1 FROM monthly_report_months WHERE month LIKE $1)
        OR EXISTS(SELECT 1 FROM monthly_schedules WHERE month LIKE $1)
        OR EXISTS(SELECT 1 FROM monthly_evaluations WHERE month LIKE $1)
        OR EXISTS(SELECT 1 FROM schedule_holiday_years WHERE year=$2)
        OR EXISTS(SELECT 1 FROM evaluations WHERE date>=make_date($2,1,1) AND date<make_date($2+1,1,1)) AS used`, [`${year}-%`, year]);
      if (!found.rows[0].used) { manifest.month = month; break; }
    }
    if (!manifest.month) throw new Error("No unused historical fixture month.");
    manifest.currentMonth = (await api("/report")).currentMonth;
    await save(manifest);
    const initialCalendar = await api(`/schedules?month=${manifest.month}`);
    const calendarClaim = await pool.query(
      "INSERT INTO schedule_holiday_years(year,revision,holidays) VALUES($1,1,$2::jsonb) ON CONFLICT DO NOTHING RETURNING year",
      [Number(manifest.month.slice(0, 4)), JSON.stringify(initialCalendar.holidays)],
    );
    if (!calendarClaim.rowCount) throw new Error("Fixture year was claimed concurrently.");
    manifest.holidayYear = calendarClaim.rows[0].year;
    await save(manifest);
    const records = [];
    for (const [suffix, jobPosition] of [["Staff", "NOC L1"], ["Supervisor", "Supervisor"], ["Lead", "Operation Lead"]]) {
      const row = await api("/employees", "POST", { name: `${manifest.marker} ${suffix}`, jobPosition, shift: "morning" });
      records.push(row); manifest.employeeIds.push(row.id); await save(manifest);
    }
    [manifest.staffId, manifest.supervisorId, manifest.leadId] = records.map(e => e.id);
    manifest.historicalStaffName = `${manifest.marker} Historical Staff`;
    manifest.historicalSupervisorName = `${manifest.marker} Historical Supervisor`;
    const schedule = await api(`/schedules?month=${manifest.month}`);
    await api(`/schedules/${manifest.month}`, "PUT", {
      revision: schedule.revision, shifts: schedule.shifts,
      employees: records.map((row, i) => ({
        employeeId: row.id, name: i === 0 ? manifest.historicalStaffName : i === 1 ? manifest.historicalSupervisorName : row.name,
        jobPosition: row.jobPosition, defaultShift: row.shift, weeklyDaysOff: [5, 6], overrides: [],
      })),
    });
    for (const [id, group, month, value] of [
      [manifest.staffId, "employees", manifest.month, 3],
      [manifest.supervisorId, "supervisors", manifest.month, 4],
      [manifest.supervisorId, "supervisors", manifest.currentMonth, 5],
    ]) await api("/monthly-evaluations", "POST", { employeeId: id, group, month, ...fields(value) });
    await save(manifest);
    console.log("Prepared private manifest with owned employee IDs and historical/current evaluation fixtures.");
  } else {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (!/^ada-regression-[a-f0-9-]+@example\.com$/.test(manifest.email)) throw new Error("Invalid fixture owner.");
    if (phase === "ticket") {
      const token = await clerkClient.signInTokens.createSignInToken({ userId: manifest.userId, expiresInSeconds: 120 });
      await writeFile(ticketPath, token.token, { mode: 0o600 });
      console.log("Fresh sign-in ticket saved privately; do not print its contents.");
    } else if (phase === "viewer") {
      await pool.query("UPDATE access_users SET role='viewer' WHERE clerk_user_id=$1 AND email=$2 AND is_owner=false", [manifest.userId, manifest.email]);
      console.log("Only this fixture account was changed to Viewer.");
    } else if (phase === "register") {
      const id = Number(process.argv[3]);
      const row = await pool.query("SELECT name FROM employees WHERE id=$1", [id]);
      if (!row.rows[0]?.name.startsWith(`${manifest.marker} `)) throw new Error("Employee not owned by this fixture.");
      if (!manifest.employeeIds.includes(id)) manifest.employeeIds.push(id);
      await save(manifest);
      console.log("Recorded exact ownership of the new UI-created employee.");
    } else if (phase === "cleanup") {
      try { await clerkClient.users.deleteUser(manifest.userId); }
      catch (error) { if (error.status !== 404) throw error; }
      await pool.query("DELETE FROM access_users WHERE clerk_user_id=$1 AND email=$2 AND is_owner=false", [manifest.userId, manifest.email]);
      await pool.query("DELETE FROM employees WHERE id=ANY($1)", [manifest.employeeIds]);
      if (manifest.month) {
        await pool.query("DELETE FROM monthly_report_months WHERE month=$1", [manifest.month]);
        await pool.query("DELETE FROM monthly_schedules WHERE month=$1", [manifest.month]);
      }
      if (manifest.holidayYear) await pool.query("DELETE FROM schedule_holiday_years WHERE year=$1", [manifest.holidayYear]);
      await rm(manifestPath); await rm(ticketPath, { force: true });
      console.log("Removed only this browser fixture's exact identities, employees and historical month.");
    } else throw new Error("Use prepare, ticket, viewer, register <id>, or cleanup.");
  }
} finally { await pool.end(); }
// The helper's idle session pool deliberately does not survive one-shot phases.
process.exit(0);
