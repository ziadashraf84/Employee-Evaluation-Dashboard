import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, monthlyEvaluationsTable } from "@workspace/db";
import {
  SaveEvaluationBody, SaveEvaluationResponse,
  UpdateEvaluationBody, UpdateEvaluationParams, UpdateEvaluationResponse, DeleteEvaluationParams,
  GetReportQueryParams, GetReportResponse, GetStatisticsQueryParams, GetStatisticsResponse,
  GetReportDatesQueryParams, GetReportDatesResponse,
} from "@workspace/api-zod";
import { requirePermission } from "../middlewares/access";
import { monthlyPerformanceCtes, monthlyScore, riyadhDate } from "../lib/monthly-performance";
import { offsetMonth, statisticsPeriod } from "../lib/performance-periods";
import { scheduleMonthDays } from "../lib/schedule-validation";
import { allowReportGroup, writableRosterMember } from "../lib/evaluation-scope";
import { ensureReportRoster, historicalNotice, lockRoster, rosterEmployee } from "../lib/report-roster";

const router: IRouter = Router();

router.post("/monthly-evaluations", requirePermission("writeEvaluations"), async (req, res): Promise<void> => {
  const parsed = SaveEvaluationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Supply nonnegative integer counts and eight criteria between 0 and 5." }); return;
  }
  const group = parsed.data.group ?? "employees";
  if (!allowReportGroup(res, group)) return;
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
  const { expectedMonth: _expectedMonth, month: _month, group: _group, ...input } = parsed.data;
  const result = await db.transaction(async tx => {
    await lockRoster(tx);
    const scope = await writableRosterMember(tx, input.employeeId, month, currentMonth, group);
    if (scope !== "ok") return { scope };
    const values = {
      ...input, month, score: monthlyScore(parsed.data), deleted: false,
      updatedAt: new Date().toISOString(),
    };
    const [saved] = await tx.insert(monthlyEvaluationsTable).values(values).onConflictDoUpdate({
      target: [monthlyEvaluationsTable.employeeId, monthlyEvaluationsTable.month], set: values,
    }).returning();
    return { scope: "ok", evaluation: saved };
  });
  if (result.scope !== "ok" || !result.evaluation) {
    res.status(result.scope === "forbidden" ? 403 : 404).json({ error: "Employee is not in this month's evaluation group. Historical rosters cannot receive new members." }); return;
  }
  res.json(SaveEvaluationResponse.parse({ ...result.evaluation, group, source: "monthly" }));
});

router.put("/monthly-evaluations/:id", requirePermission("writeEvaluations"), async (req, res): Promise<void> => {
  const params = UpdateEvaluationParams.safeParse(req.params);
  const body = UpdateEvaluationBody.safeParse(req.body);
  if (!params.success || !body.success) { res.status(400).json({ error: "Invalid monthly evaluation." }); return; }
  const group = body.data.group ?? "employees";
  if (!allowReportGroup(res, group)) return;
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
  const { expectedMonth: _expectedMonth, month: _month, group: _group, ...input } = body.data;
  const result = await db.transaction(async tx => {
    await lockRoster(tx);
    const scope = await writableRosterMember(tx, input.employeeId, existing.month, currentMonth, group);
    if (scope !== "ok") return { scope };
    const [saved] = await tx.update(monthlyEvaluationsTable).set({
      ...input, score: monthlyScore(body.data), updatedAt: new Date().toISOString(),
    }).where(and(
      eq(monthlyEvaluationsTable.id, existing.id), eq(monthlyEvaluationsTable.month, existing.month),
      eq(monthlyEvaluationsTable.deleted, false),
    )).returning();
    return { scope: "ok", evaluation: saved };
  });
  if (result.scope !== "ok" || !result.evaluation) {
    res.status(result.scope === "forbidden" ? 403 : 404).json({ error: "Employee is not in this month's evaluation group or the evaluation is unavailable." }); return;
  }
  res.json(UpdateEvaluationResponse.parse({ ...result.evaluation, group, source: "monthly" }));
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
    await lockRoster(tx);
    const roster = await ensureReportRoster(tx, currentMonth, currentMonth);
    const member = roster.rows.find(e => e.employeeId === existing.employeeId && e.active);
    if (!member || member.evaluationGroup === "lead") return [];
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
  const group = parsed.data.group ?? "employees";
  if (!allowReportGroup(res, group)) return;
  const month = parsed.data.month ?? date?.slice(0, 7) ?? currentMonth;
  if (!scheduleMonthDays(month)) {
    res.status(400).json({ error: "Choose a valid report month." }); return;
  }
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date || date.slice(0, 7) !== month)) {
    res.status(400).json({ error: "Invalid legacy date filter." }); return;
  }
  const archive = includeArchived === "true" || month < currentMonth;
  const report = await db.transaction(async tx => {
    await lockRoster(tx);
    const roster = await ensureReportRoster(tx, month, currentMonth);
    const visible = roster.rows.filter(e => (!shift || shift === "all" || e.shift === shift) && (archive || e.active));
    const employees = visible.filter(e => e.evaluationGroup === (group === "supervisors" ? "supervisor" : "employee")).map(rosterEmployee);
    const leaders = group === "employees" ? visible.filter(e => e.evaluationGroup !== "employee").map(rosterEmployee) : [];
    const result = employees.length ? await tx.execute(sql`
      WITH ${monthlyPerformanceCtes(month, offsetMonth(month, 1))}
      SELECT id, employee_id AS "employeeId", month, source, tasks, tickets,
        quality, communication, teamwork, initiative, problem_solving AS "problemSolving",
        time_management AS "timeManagement", compliance, achievement, score, updated_at AS "updatedAt"
      FROM combined WHERE employee_id IN (${sql.join(employees.map(e => sql`${e.id}`), sql`, `)})
    `) : { rows: [] };
    const evaluations = result.rows.map(row => ({
      ...row, group, updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
    }));
    return { today, currentMonth, month, group, employees, leaders, evaluations,
      historicalNotice: month < currentMonth ? historicalNotice(roster.source) : null };
  });
  res.json(GetReportResponse.parse(report));
});

router.get("/statistics", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = GetStatisticsQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid statistics range." }); return; }
  const group = parsed.data.group ?? "employees";
  if (!allowReportGroup(res, group)) return;
  const currentMonth = riyadhDate().slice(0, 7);
  const { start, end } = statisticsPeriod(riyadhDate(), parsed.data.range);
  const result = await db.transaction(async tx => {
    await lockRoster(tx);
    const months = await tx.execute<{ month: string }>(sql`
      WITH ${monthlyPerformanceCtes(start?.slice(0, 7), end.slice(0, 7))}
      SELECT DISTINCT month FROM combined ORDER BY month
    `);
    for (const { month } of months.rows) await ensureReportRoster(tx, month, currentMonth);
    return tx.execute(sql`
      WITH ${monthlyPerformanceCtes(start?.slice(0, 7), end.slice(0, 7))}
      SELECT c.month, avg(c.score)::float8 AS "averageScore",
        count(*)::int AS "evaluatedEmployees", count(*)::int AS evaluations,
        sum(c.tasks)::float8 AS tasks, sum(c.tickets)::float8 AS tickets
      FROM combined c INNER JOIN monthly_report_rosters r
        ON r.month = c.month AND r.employee_id = c.employee_id
      WHERE r.evaluation_group = ${group === "supervisors" ? "supervisor" : "employee"}
      GROUP BY c.month ORDER BY c.month DESC
    `);
  });
  res.json(GetStatisticsResponse.parse(result.rows));
});

router.get("/report/dates", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store, private");
  const parsed = GetReportDatesQueryParams.safeParse(req.query);
  if (!parsed.success || !scheduleMonthDays(parsed.data.month)) {
    res.status(400).json({ error: "Invalid month or shift." }); return;
  }
  const { month, shift } = parsed.data;
  const group = parsed.data.group ?? "employees";
  if (!allowReportGroup(res, group)) return;
  const dates = await db.transaction(async tx => {
    await lockRoster(tx);
    const roster = await ensureReportRoster(tx, month);
    const ids = roster.rows.filter(e => e.evaluationGroup === (group === "supervisors" ? "supervisor" : "employee") &&
      (!shift || shift === "all" || e.shift === shift)).map(e => e.employeeId);
    if (!ids.length) return [];
    const result = await tx.execute<{ date: string }>(sql`
      SELECT DISTINCT to_char(date, 'YYYY-MM-DD') AS date FROM evaluations
      WHERE date >= ${`${month}-01`}::date AND date < ${`${offsetMonth(month, 1)}-01`}::date
        AND employee_id IN (${sql.join(ids.map(id => sql`${id}`), sql`, `)}) ORDER BY date DESC
    `);
    return result.rows.map(row => row.date);
  });
  res.json(GetReportDatesResponse.parse(dates));
});

export default router;
