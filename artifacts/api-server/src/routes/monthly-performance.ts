import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, employeesTable, monthlyEvaluationsTable } from "@workspace/db";
import {
  SaveEvaluationBody, SaveEvaluationResponse,
  UpdateEvaluationBody, UpdateEvaluationParams, UpdateEvaluationResponse, DeleteEvaluationParams,
  GetReportQueryParams, GetReportResponse, GetStatisticsQueryParams, GetStatisticsResponse,
} from "@workspace/api-zod";
import { requirePermission } from "../middlewares/access";
import { monthlyPerformanceCtes, monthlyScore, riyadhDate } from "../lib/monthly-performance";
import { offsetMonth, statisticsPeriod } from "../lib/performance-periods";
import { scheduleMonthDays } from "../lib/schedule-validation";

const router: IRouter = Router();

router.post("/monthly-evaluations", requirePermission("writeEvaluations"), async (req, res): Promise<void> => {
  const parsed = SaveEvaluationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Supply nonnegative integer counts and eight criteria between 0 and 5." }); return;
  }
  const currentMonth = riyadhDate().slice(0, 7);
  const month = parsed.data.month ?? currentMonth;
  if (!scheduleMonthDays(month)) {
    res.status(400).json({ error: "Choose a valid evaluation month." }); return;
  }
  if (month > currentMonth) {
    res.status(403).json({ error: "Future monthly evaluations are not open for editing." }); return;
  }
  if (parsed.data.expectedMonth && parsed.data.expectedMonth !== month) {
    res.status(409).json({ error: "The form month does not match the selected evaluation month. Reload the report." }); return;
  }
  const { expectedMonth: _expectedMonth, month: _month, ...input } = parsed.data;
  const evaluation = await db.transaction(async tx => {
    const [employee] = await tx.select().from(employeesTable).where(and(
      eq(employeesTable.id, parsed.data.employeeId),
      month < currentMonth ? undefined : eq(employeesTable.archived, false),
    )).for("update");
    if (!employee) return null;
    const values = {
      ...input, month, score: monthlyScore(parsed.data), deleted: false,
      updatedAt: new Date().toISOString(),
    };
    const [saved] = await tx.insert(monthlyEvaluationsTable).values(values).onConflictDoUpdate({
      target: [monthlyEvaluationsTable.employeeId, monthlyEvaluationsTable.month], set: values,
    }).returning();
    return saved;
  });
  if (!evaluation) { res.status(404).json({ error: "Employee is not available for this evaluation month." }); return; }
  res.json(SaveEvaluationResponse.parse({ ...evaluation, source: "monthly" }));
});

router.put("/monthly-evaluations/:id", requirePermission("writeEvaluations"), async (req, res): Promise<void> => {
  const params = UpdateEvaluationParams.safeParse(req.params);
  const body = UpdateEvaluationBody.safeParse(req.body);
  if (!params.success || !body.success) { res.status(400).json({ error: "Invalid monthly evaluation." }); return; }
  const [existing] = await db.select().from(monthlyEvaluationsTable).where(and(
    eq(monthlyEvaluationsTable.id, params.data.id), eq(monthlyEvaluationsTable.deleted, false),
  ));
  if (!existing) { res.status(404).json({ error: "Monthly evaluation not found." }); return; }
  const currentMonth = riyadhDate().slice(0, 7);
  if (body.data.month && body.data.month !== existing.month) {
    res.status(400).json({ error: "An evaluation cannot be moved to another month." }); return;
  }
  if (body.data.expectedMonth && body.data.expectedMonth !== existing.month) {
    res.status(409).json({ error: "The form month does not match the evaluation month. Reload the report." }); return;
  }
  if (existing.month > currentMonth) {
    res.status(403).json({ error: "Future monthly evaluations are not open for editing." }); return;
  }
  if (existing.employeeId !== body.data.employeeId) {
    res.status(400).json({ error: "An evaluation cannot be moved to another employee." }); return;
  }
  const { expectedMonth: _expectedMonth, month: _month, ...input } = body.data;
  const evaluation = await db.transaction(async tx => {
    const [employee] = await tx.select().from(employeesTable).where(and(
      eq(employeesTable.id, existing.employeeId),
      existing.month < currentMonth ? undefined : eq(employeesTable.archived, false),
    )).for("update");
    if (!employee) return null;
    const [saved] = await tx.update(monthlyEvaluationsTable).set({
      ...input, score: monthlyScore(body.data), updatedAt: new Date().toISOString(),
    }).where(and(
      eq(monthlyEvaluationsTable.id, existing.id), eq(monthlyEvaluationsTable.month, existing.month),
      eq(monthlyEvaluationsTable.deleted, false),
    )).returning();
    return saved;
  });
  if (!evaluation) { res.status(404).json({ error: "Active employee or monthly evaluation not found." }); return; }
  res.json(UpdateEvaluationResponse.parse({ ...evaluation, source: "monthly" }));
});

router.delete("/monthly-evaluations/:id", requirePermission("deleteEvaluations"), async (req, res): Promise<void> => {
  const params = DeleteEvaluationParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid monthly evaluation ID." }); return; }
  const [existing] = await db.select().from(monthlyEvaluationsTable).where(and(
    eq(monthlyEvaluationsTable.id, params.data.id), eq(monthlyEvaluationsTable.deleted, false),
  ));
  if (!existing) { res.status(404).json({ error: "Monthly evaluation not found." }); return; }
  const currentMonth = riyadhDate().slice(0, 7);
  if (existing.month !== currentMonth) {
    res.status(403).json({ error: "Only current-month evaluations may be deleted." }); return;
  }
  const removed = await db.transaction(async tx => {
    const [employee] = await tx.select().from(employeesTable).where(and(
      eq(employeesTable.id, existing.employeeId), eq(employeesTable.archived, false),
    )).for("update");
    if (!employee) return [];
    return tx.update(monthlyEvaluationsTable).set({ deleted: true, updatedAt: new Date().toISOString() })
      .where(and(eq(monthlyEvaluationsTable.id, existing.id), eq(monthlyEvaluationsTable.month, currentMonth),
        eq(monthlyEvaluationsTable.deleted, false))).returning();
  });
  if (!removed.length) { res.status(404).json({ error: "Active monthly evaluation not found." }); return; }
  res.status(204).end();
});

router.get("/report", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = GetReportQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid report filters." }); return; }
  const today = riyadhDate();
  const currentMonth = today.slice(0, 7);
  const { date, shift, includeArchived } = parsed.data;
  const month = parsed.data.month ?? date?.slice(0, 7) ?? currentMonth;
  if (!scheduleMonthDays(month)) {
    res.status(400).json({ error: "Choose a valid report month." }); return;
  }
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date || date.slice(0, 7) !== month)) {
    res.status(400).json({ error: "Invalid legacy date filter." }); return;
  }
  const archive = includeArchived === "true" || month < currentMonth;
  const employees = await db.select().from(employeesTable).where(and(
    shift && shift !== "all" ? eq(employeesTable.shift, shift) : undefined,
    archive ? undefined : eq(employeesTable.archived, false),
  )).orderBy(employeesTable.sortOrder, employeesTable.id);
  const result = employees.length ? await db.execute(sql`
    WITH ${monthlyPerformanceCtes(month, offsetMonth(month, 1))}
    SELECT id, employee_id AS "employeeId", month, source, tasks, tickets,
      quality, communication, teamwork, initiative, problem_solving AS "problemSolving",
      time_management AS "timeManagement", compliance, achievement, score,
      updated_at AS "updatedAt"
    FROM combined WHERE employee_id IN (${sql.join(employees.map(e => sql`${e.id}`), sql`, `)})
  `) : { rows: [] };
  const evaluations = result.rows.map(row => ({
    ...row, updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
  }));
  const evaluatedIds = new Set(evaluations.map(e => (e as { employeeId?: number }).employeeId));
  res.json(GetReportResponse.parse({
    today, currentMonth, month,
    employees: employees.filter(e => !e.archived || evaluatedIds.has(e.id)), evaluations,
  }));
});

router.get("/statistics", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = GetStatisticsQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid statistics range." }); return; }
  const { start, end } = statisticsPeriod(riyadhDate(), parsed.data.range);
  const result = await db.execute(sql`
    WITH ${monthlyPerformanceCtes(start?.slice(0, 7), end.slice(0, 7))}
    SELECT month, avg(score)::float8 AS "averageScore",
      count(*)::int AS "evaluatedEmployees", count(*)::int AS evaluations,
      sum(tasks)::float8 AS tasks, sum(tickets)::float8 AS tickets
    FROM combined GROUP BY month ORDER BY month DESC
  `);
  res.json(GetStatisticsResponse.parse(result.rows));
});

export default router;
