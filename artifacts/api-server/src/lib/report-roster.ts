import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import {
  db, employeesTable, monthlyReportMonthsTable, monthlyReportRostersTable, monthlySchedulesTable,
  type Employee, type MonthlyReportRoster,
} from "@workspace/db";
import { riyadhDate } from "./monthly-performance";

export type RosterTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type EvaluationGroup = "employee" | "supervisor" | "lead";
export type ReportGroup = "employees" | "supervisors";

export function evaluationGroup(position: string | null | undefined): EvaluationGroup {
  const normalized = (position ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (normalized === "supervisor") return "supervisor";
  if (normalized === "operation lead" || normalized === "operations lead") return "lead";
  return "employee";
}

export function employeeResponse(employee: Pick<Employee, "id" | "name" | "shift" | "sortOrder" | "jobPosition">) {
  return { ...employee, evaluationGroup: evaluationGroup(employee.jobPosition) };
}

// Employee writes, lazy snapshot creation, classification and report reads share
// one transaction lock: first classification cannot race a Viewer report.
export async function lockRoster(tx: RosterTransaction) {
  await tx.execute(sql`select pg_advisory_xact_lock(884822)`);
}

function snapshot(employee: Employee, month: string, sortOrder = employee.sortOrder) {
  return {
    month, employeeId: employee.id, name: employee.name, shift: employee.shift, sortOrder,
    jobPosition: employee.jobPosition || null,
    evaluationGroup: evaluationGroup(employee.jobPosition), active: !employee.archived,
  };
}

export async function ensureReportRoster(tx: RosterTransaction, month: string, currentMonth = riyadhDate().slice(0, 7)) {
  const [existing] = await tx.select().from(monthlyReportMonthsTable).where(eq(monthlyReportMonthsTable.month, month));
  if (month > currentMonth) return { source: "future", rows: [] as MonthlyReportRoster[] };
  if (month === currentMonth) {
    if (!existing) await tx.insert(monthlyReportMonthsTable).values({ month, source: "live" });
    const active = await tx.select().from(employeesTable).where(eq(employeesTable.archived, false))
      .orderBy(employeesTable.sortOrder, employeesTable.id);
    // Retain removed members for the archive, but exclude them from live reports.
    await tx.update(monthlyReportRostersTable).set({ active: false }).where(and(
      eq(monthlyReportRostersTable.month, month),
      active.length ? notInArray(monthlyReportRostersTable.employeeId, active.map(e => e.id)) : undefined,
      eq(monthlyReportRostersTable.active, true),
    ));
    if (active.length) await tx.insert(monthlyReportRostersTable).values(active.map(e => snapshot(e, month)))
      .onConflictDoUpdate({
        target: [monthlyReportRostersTable.month, monthlyReportRostersTable.employeeId],
        set: {
          name: sql`excluded.name`, shift: sql`excluded.shift`, sortOrder: sql`excluded.sort_order`,
          jobPosition: sql`excluded.job_position`, evaluationGroup: sql`excluded.evaluation_group`, active: true,
        },
        setWhere: sql`monthly_report_rosters.name IS DISTINCT FROM excluded.name
          OR monthly_report_rosters.shift IS DISTINCT FROM excluded.shift
          OR monthly_report_rosters.sort_order IS DISTINCT FROM excluded.sort_order
          OR monthly_report_rosters.job_position IS DISTINCT FROM excluded.job_position
          OR monthly_report_rosters.evaluation_group IS DISTINCT FROM excluded.evaluation_group
          OR monthly_report_rosters.active = false`,
      });
  } else if (!existing) {
    const [savedSchedule] = await tx.select().from(monthlySchedulesTable).where(eq(monthlySchedulesTable.month, month));
    const evaluated = await tx.execute<{ employeeId: number }>(sql`
      SELECT employee_id AS "employeeId" FROM monthly_evaluations WHERE month = ${month}
      UNION SELECT employee_id FROM evaluations
      WHERE date >= ${`${month}-01`}::date AND date < (${`${month}-01`}::date + interval '1 month')
    `);
    // Only persisted rosters and actual recorded membership are evidence of history.
    const savedRows = (savedSchedule?.configuration.employees ?? []).filter(
      (row): row is { employeeId: number; name: string; defaultShift: string; jobPosition?: string } => {
        if (!row || typeof row !== "object") return false;
        const value = row as Record<string, unknown>;
        return Number.isInteger(value.employeeId) && typeof value.name === "string" &&
          ["morning", "evening", "night"].includes(String(value.defaultShift));
      },
    );
    const ids = [...new Set([...savedRows.map(e => e.employeeId), ...evaluated.rows.map(e => e.employeeId)])];
    const employees = ids.length ? await tx.select().from(employeesTable).where(inArray(employeesTable.id, ids))
      .orderBy(employeesTable.sortOrder, employeesTable.id) : [];
    const byId = new Map(employees.map(e => [e.id, e]));
    const members = new Map<number, ReturnType<typeof snapshot>>();
    for (const saved of savedRows) {
      const employee = byId.get(saved.employeeId);
      if (!employee) continue;
      // A missing position is unclassified legacy data, not an authoritative blank.
      const position = saved.jobPosition?.trim() || employee.jobPosition || null;
      members.set(employee.id, {
        ...snapshot(employee, month, members.size), name: saved.name, shift: saved.defaultShift,
        jobPosition: position, evaluationGroup: evaluationGroup(position), active: true,
      });
    }
    for (const employee of employees) {
      if (!members.has(employee.id)) members.set(employee.id, { ...snapshot(employee, month, members.size), active: true });
    }
    const source = savedSchedule ? "schedule" : (members.size ? "evaluations" : "empty");
    await tx.insert(monthlyReportMonthsTable).values({ month, source });
    if (members.size) await tx.insert(monthlyReportRostersTable).values([...members.values()]);
  }
  const [header] = await tx.select().from(monthlyReportMonthsTable).where(eq(monthlyReportMonthsTable.month, month));
  const rows = await tx.select().from(monthlyReportRostersTable).where(eq(monthlyReportRostersTable.month, month))
    .orderBy(monthlyReportRostersTable.sortOrder, monthlyReportRostersTable.employeeId);
  return { source: header.source, rows };
}

/** Capture pre-existing names before an employee can be renamed or archived. */
export async function prepareEmployeeMutation(tx: RosterTransaction, currentMonth: string) {
  await lockRoster(tx);
  const recorded = await tx.execute<{ month: string }>(sql`
    WITH recorded AS (
      SELECT month FROM monthly_evaluations WHERE month < ${currentMonth}
      UNION SELECT to_char(date, 'YYYY-MM') FROM evaluations WHERE date < ${`${currentMonth}-01`}::date
      UNION SELECT month FROM monthly_schedules WHERE month < ${currentMonth}
    )
    SELECT month FROM recorded WHERE NOT EXISTS (
      SELECT 1 FROM monthly_report_months r WHERE r.month = recorded.month
    ) ORDER BY month
  `);
  for (const { month } of recorded.rows) await ensureReportRoster(tx, month, currentMonth);
  await ensureReportRoster(tx, currentMonth, currentMonth);
}

export async function classifyUnrecordedHistory(tx: RosterTransaction, employeeId: number, position: string) {
  if (!position) return;
  await tx.update(monthlyReportRostersTable).set({ jobPosition: position, evaluationGroup: evaluationGroup(position) })
    .where(and(eq(monthlyReportRostersTable.employeeId, employeeId), isNull(monthlyReportRostersTable.jobPosition)));
}

export function rosterEmployee(row: MonthlyReportRoster) {
  return {
    id: row.employeeId, name: row.name, shift: row.shift, sortOrder: row.sortOrder,
    jobPosition: row.jobPosition ?? "", evaluationGroup: row.evaluationGroup,
  };
}

export function historicalNotice(source: string): string | null {
  if (source === "evaluations") return "This older roster was reconstructed from recorded evaluations. Unevaluated employees and earlier name changes were not recorded. Available names and order are now preserved.";
  if (source === "schedule") return "This older roster uses the saved shift schedule and recorded evaluations. Where an older name was not saved, the earliest available name is preserved.";
  if (source === "empty") return "No saved roster or evaluations exist for this month. Today's employee list is not added to past months.";
  return null;
}
