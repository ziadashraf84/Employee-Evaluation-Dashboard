import { Router, type IRouter } from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, employeesTable, monthlySchedulesTable, monthlyReportRostersTable } from "@workspace/db";
import {
  GetMonthlyScheduleQueryParams, GetMonthlyScheduleResponse,
  SaveMonthlyScheduleParams, SaveMonthlyScheduleBody, SaveMonthlyScheduleResponse,
  type ScheduleEmployee,
} from "@workspace/api-zod";
import { requirePermission } from "../middlewares/access";
import { scheduleMonthDays, scheduleValidationError } from "../lib/schedule-validation";
import { reconcileScheduleRoster } from "../lib/schedule-roster";
import { riyadhDate } from "../lib/monthly-performance";
import { lockRoster, type RosterTransaction } from "../lib/report-roster";
import { holidayCalendarForMonth, saveHolidayCalendar, HolidayCalendarConflict } from "../lib/schedule-holidays";
import { holidayValidationError } from "../lib/saudi-holidays";

const router: IRouter = Router();
const defaultShifts = [
  { key: "morning", startTime: "08:00", endTime: "16:00" },
  { key: "evening", startTime: "16:00", endTime: "00:00" },
  { key: "night", startTime: "00:00", endTime: "08:00" },
];

async function withJobPositions(
  session: Pick<RosterTransaction, "select">, month: string, employees: ScheduleEmployee[], previous: ScheduleEmployee[] = employees,
) {
  const historical = month < riyadhDate().slice(0, 7);
  const previousById = new Map(previous.map(row => [row.employeeId, row]));
  const snapshots = historical ? await session.select().from(monthlyReportRostersTable).where(eq(monthlyReportRostersTable.month, month)) : [];
  const snapshotById = new Map(snapshots.map(row => [row.employeeId, row]));
  const records = employees.length ? await session.select().from(employeesTable)
    .where(inArray(employeesTable.id, employees.map(row => row.employeeId))) : [];
  const byId = new Map(records.map(row => [row.id, row]));
  return employees.map(row => ({
    ...row,
    // Position is employee metadata, not a schedule-edit privilege. Never trust
    // a submitted position to reclassify a historical employee.
    jobPosition: (historical ? previousById.get(row.employeeId)?.jobPosition || snapshotById.get(row.employeeId)?.jobPosition : undefined)
      ?? byId.get(row.employeeId)?.jobPosition ?? "",
  }));
}

router.get("/schedules", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store, private");
  const params = GetMonthlyScheduleQueryParams.safeParse(req.query);
  if (!params.success || !scheduleMonthDays(params.data.month)) {
    res.status(400).json({ error: "Choose a valid month between 1900 and 2100." }); return;
  }
  const { month } = params.data;
  const holidayCalendar = await holidayCalendarForMonth(db, month);
  const [saved] = await db.select().from(monthlySchedulesTable).where(eq(monthlySchedulesTable.month, month));
  if (saved) {
    const schedule = GetMonthlyScheduleResponse.parse({
      month, revision: saved.revision, ...saved.configuration, ...holidayCalendar,
      updatedAt: saved.updatedAt.toISOString(),
    });
    if (month >= riyadhDate().slice(0, 7)) {
      const active = await db.select().from(employeesTable).where(eq(employeesTable.archived, false))
        .orderBy(employeesTable.sortOrder, employeesTable.id);
      schedule.employees = reconcileScheduleRoster(active, schedule.employees);
    }
    schedule.employees = await withJobPositions(db, month, schedule.employees);
    res.json(schedule);
    return;
  }
  const active = await db.select().from(employeesTable).where(eq(employeesTable.archived, false))
    .orderBy(employeesTable.sortOrder, employeesTable.id);
  res.json(GetMonthlyScheduleResponse.parse({
    month, revision: 0, updatedAt: null, shifts: defaultShifts, ...holidayCalendar,
    employees: active.map(employee => ({
      employeeId: employee.id, name: employee.name, defaultShift: employee.shift,
      jobPosition: employee.jobPosition,
      weeklyDaysOff: [], overrides: [],
    })),
  }));
});

router.put("/schedules/:month", requirePermission("editSchedules"), async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store, private");
  const params = SaveMonthlyScheduleParams.safeParse(req.params);
  const body = SaveMonthlyScheduleBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Supply a valid month, three shifts and employee schedule." }); return;
  }
  const { month } = params.data;
  const error = scheduleValidationError(month, body.data);
  if (error) { res.status(400).json({ error }); return; }
  if (body.data.holidays) {
    const holidayError = holidayValidationError(Number(month.slice(0, 4)), body.data.holidays);
    if (holidayError || body.data.holidayRevision === undefined) {
      res.status(400).json({ error: holidayError ?? "Supply the annual holiday revision when saving holidays." }); return;
    }
  }
  const { revision, shifts, employees } = body.data;
  const result = await db.transaction(async tx => {
    await lockRoster(tx);
    const [previous] = await tx.select().from(monthlySchedulesTable).where(eq(monthlySchedulesTable.month, month));
    if ((previous?.revision ?? 0) !== revision) return { kind: "conflict" as const };
    const holidayCalendar = await holidayCalendarForMonth(tx, month);
    if (body.data.holidays && body.data.holidayRevision !== holidayCalendar.holidayRevision) return { kind: "conflict" as const };
    const previousData = previous ? GetMonthlyScheduleResponse.parse({
      month, revision: previous.revision, ...previous.configuration, ...holidayCalendar, updatedAt: previous.updatedAt.toISOString(),
    }) : undefined;
    const previousIds = new Set(previousData?.employees.map(e => e.employeeId));
    const ids = employees.map(e => e.employeeId);
    const records = ids.length ? await tx.select({ id: employeesTable.id, archived: employeesTable.archived })
      .from(employeesTable).where(inArray(employeesTable.id, ids)) : [];
    const liveRoster = month >= riyadhDate().slice(0, 7);
    const allowed = new Set(records.filter(e => liveRoster || !e.archived || previousIds.has(e.id)).map(e => e.id));
    if (ids.some(id => !allowed.has(id) && !previousIds.has(id))) return { kind: "invalid" as const };
    const active = liveRoster ? await tx.select().from(employeesTable).where(eq(employeesTable.archived, false))
      .orderBy(employeesTable.sortOrder, employeesTable.id) : [];
    const positioned = await withJobPositions(tx, month, employees, previousData?.employees ?? []);
    const configuration = { shifts, employees: liveRoster ? reconcileScheduleRoster(active, positioned) : positioned };
    const [saved] = previous
      ? await tx.update(monthlySchedulesTable).set({
        configuration, revision: sql`${monthlySchedulesTable.revision} + 1`, updatedAt: new Date(),
      }).where(and(eq(monthlySchedulesTable.month, month), eq(monthlySchedulesTable.revision, revision))).returning()
      : await tx.insert(monthlySchedulesTable).values({ month, revision: 1, configuration })
        .onConflictDoNothing().returning();
    if (!saved) return { kind: "conflict" as const };
    await saveHolidayCalendar(tx, Number(month.slice(0, 4)), body.data.holidays, holidayCalendar.holidayRevision, holidayCalendar.holidays);
    return { kind: "saved" as const, saved, holidayCalendar: await holidayCalendarForMonth(tx, month) };
  }).catch(error => {
    if (error instanceof HolidayCalendarConflict) return { kind: "conflict" as const };
    throw error;
  });
  if (result.kind === "conflict") {
    res.status(409).json({ error: "This month or its annual holiday calendar was changed by another user. Reload before saving again." }); return;
  }
  if (result.kind === "invalid") {
    res.status(400).json({ error: "An employee is missing or archived. Refresh the employee list before adding them." }); return;
  }
  res.json(SaveMonthlyScheduleResponse.parse({
    month, revision: result.saved.revision, ...result.saved.configuration, ...result.holidayCalendar,
    updatedAt: result.saved.updatedAt.toISOString(),
  }));
});

export default router;
