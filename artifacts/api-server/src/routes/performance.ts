import { Router, type IRouter } from "express";
import { and, eq, gte, lt, inArray, desc, sql } from "drizzle-orm";
import { db, employeesTable, evaluationsTable } from "@workspace/db";
import {
  CreateEmployeeBody, UpdateEmployeeBody, UpdateEmployeeParams, DeleteEmployeeParams,
  SaveEvaluationBody, UpdateEvaluationBody, UpdateEvaluationParams, DeleteEvaluationParams,
  ListEmployeesResponse, CreateEmployeeResponse, UpdateEmployeeResponse,
  SaveEvaluationResponse, UpdateEvaluationResponse, GetReportQueryParams, GetReportResponse,
  ReorderEmployeesBody, ReorderEmployeesResponse, GetStatisticsQueryParams, GetStatisticsResponse,
  GetReportDatesQueryParams, GetReportDatesResponse,
} from "@workspace/api-zod";
import { requirePermission } from "../middlewares/access";
import { offsetMonth, statisticsPeriod } from "../lib/performance-periods";

const router: IRouter = Router();
const today = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const criteria = ["quality", "communication", "teamwork", "initiative", "problemSolving", "timeManagement", "compliance", "achievement"] as const;
const score = (data: Record<(typeof criteria)[number], number>) =>
  Math.round(criteria.reduce((sum, key) => sum + data[key], 0) / 40 * 10000) / 100;

// Serialize changes to the roster so insertion, moving and editing cannot lose an order.
async function applyOrder(tx: Pick<typeof db, "execute">, ids: number[], active: { id: number; sortOrder: number }[]) {
  const previous = new Map(active.map(e => [e.id, e.sortOrder]));
  const changed = ids.flatMap((id, sortOrder) =>
    previous.get(id) === sortOrder ? [] : [sql`(${id}::int, ${sortOrder}::int)`]);
  if (!changed.length) return;
  await tx.execute(sql`
    UPDATE ${employeesTable} SET sort_order = desired.sort_order
    FROM (VALUES ${sql.join(changed, sql`, `)}) AS desired(id, sort_order)
    WHERE ${employeesTable.id} = desired.id
      AND ${employeesTable.sortOrder} IS DISTINCT FROM desired.sort_order
  `);
}
router.put("/employees/order", requirePermission("editEmployees"), async (req, res): Promise<void> => {
  const parsed = ReorderEmployeesBody.safeParse(req.body);
  if (!parsed.success || new Set(parsed.data.employeeIds).size !== parsed.data.employeeIds.length) {
    res.status(400).json({ error: "Supply each active employee exactly once." }); return;
  }
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(884822)`);
    const active = await tx.select().from(employeesTable).where(eq(employeesTable.archived, false));
    const ids = parsed.data.employeeIds;
    const requested = new Set(ids);
    if (ids.length !== active.length || active.some(e => !requested.has(e.id))) return null;
    await applyOrder(tx, ids, active);
    return tx.select().from(employeesTable).where(eq(employeesTable.archived, false)).orderBy(employeesTable.sortOrder, employeesTable.id);
  });
  if (!result) { res.status(400).json({ error: "The employee list changed. Refresh and try again." }); return; }
  res.json(ReorderEmployeesResponse.parse(result));
});
router.get("/statistics", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = GetStatisticsQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid statistics range." }); return; }
  const { start, end } = statisticsPeriod(today(), parsed.data.range);
  const result = await db.execute(sql`
    WITH employee_month AS (
      SELECT to_char(date, 'YYYY-MM') AS month, employee_id,
        avg(score) AS employee_score, count(*) AS entries,
        sum(tasks) AS tasks, sum(tickets) AS tickets
      FROM evaluations WHERE date < ${end}::date
        ${start ? sql`AND date >= ${start}::date` : sql``}
      GROUP BY to_char(date, 'YYYY-MM'), employee_id
    )
    SELECT month, avg(employee_score)::float8 AS "averageScore",
      count(*)::int AS "evaluatedEmployees", sum(entries)::int AS evaluations,
      sum(tasks)::int AS tasks, sum(tickets)::int AS tickets
    FROM employee_month GROUP BY month ORDER BY month DESC
  `);
  res.json(GetStatisticsResponse.parse(result.rows));
});
router.get("/employees", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.json(ListEmployeesResponse.parse(await db.select().from(employeesTable).where(eq(employeesTable.archived, false)).orderBy(employeesTable.sortOrder, employeesTable.id)));
});
router.post("/employees", requirePermission("editEmployees"), async (req, res): Promise<void> => {
  const parsed = CreateEmployeeBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "Enter a valid employee name, shift and position." }); return;
  }
  const employee = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(884822)`);
    const active = await tx.select().from(employeesTable).where(eq(employeesTable.archived, false)).orderBy(employeesTable.sortOrder, employeesTable.id);
    const position = Math.min(parsed.data.sortOrder ?? active.length, active.length);
    const appending = position === active.length;
    // Archiving can leave gaps. Append after the last stored position without
    // renumbering existing employees or introducing a tie.
    const sortOrder = appending ? (active.at(-1)?.sortOrder ?? -1) + 1 : position;
    const [created] = await tx.insert(employeesTable).values({ ...parsed.data, name: parsed.data.name.trim(), sortOrder }).returning();
    if (!appending) {
      const ids = active.map(e => e.id);
      ids.splice(position, 0, created.id);
      await applyOrder(tx, ids, [...active, created]);
    }
    return created;
  });
  res.status(201).json(CreateEmployeeResponse.parse(employee));
});
router.put("/employees/:id", requirePermission("editEmployees"), async (req, res): Promise<void> => {
  const params = UpdateEmployeeParams.safeParse(req.params);
  const parsed = UpdateEmployeeBody.safeParse(req.body);
  if (!params.success || !parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "Invalid employee details." }); return;
  }
  const employee = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(884822)`);
    const active = await tx.select().from(employeesTable).where(eq(employeesTable.archived, false)).orderBy(employeesTable.sortOrder, employeesTable.id);
    const previousPosition = active.findIndex(e => e.id === params.data.id);
    if (previousPosition === -1) return null;
    const position = Math.min(parsed.data.sortOrder ?? previousPosition, active.length - 1);
    const moving = position !== previousPosition;
    const [updated] = await tx.update(employeesTable).set({
      name: parsed.data.name.trim(), shift: parsed.data.shift,
      ...(moving ? { sortOrder: position } : {}),
    }).where(eq(employeesTable.id, params.data.id)).returning();
    if (moving) {
      const ids = active.filter(e => e.id !== params.data.id).map(e => e.id);
      ids.splice(position, 0, updated.id);
      await applyOrder(tx, ids, active.map(e => e.id === updated.id ? updated : e));
    }
    return updated;
  });
  if (!employee) { res.status(404).json({ error: "Employee not found." }); return; }
  res.json(UpdateEmployeeResponse.parse(employee));
});
router.delete("/employees/:id", requirePermission("editEmployees"), async (req, res): Promise<void> => {
  const params = DeleteEmployeeParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid employee ID." }); return; }
  const deleted = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(884822)`);
    return tx.update(employeesTable).set({ archived: true }).where(and(eq(employeesTable.id, params.data.id), eq(employeesTable.archived, false))).returning();
  });
  if (!deleted.length) { res.status(404).json({ error: "Employee not found." }); return; }
  res.status(204).end();
});
router.post("/evaluations", requirePermission("writeEvaluations"), async (req, res): Promise<void> => {
  const parsed = SaveEvaluationBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Criteria must be between 0 and 5. Tasks and tickets must be nonnegative integers." }); return; }
  const [employee] = await db.select().from(employeesTable).where(and(eq(employeesTable.id, parsed.data.employeeId), eq(employeesTable.archived, false)));
  if (!employee) { res.status(404).json({ error: "Active employee not found." }); return; }
  const values = { ...parsed.data, date: today(), score: score(parsed.data), updatedAt: new Date().toISOString() };
  const [evaluation] = await db.insert(evaluationsTable).values(values).onConflictDoUpdate({
    target: [evaluationsTable.employeeId, evaluationsTable.date], set: values,
  }).returning();
  res.json(SaveEvaluationResponse.parse(evaluation));
});
router.put("/evaluations/:id", requirePermission("writeEvaluations"), async (req, res): Promise<void> => {
  const params = UpdateEvaluationParams.safeParse(req.params);
  const parsed = UpdateEvaluationBody.safeParse(req.body);
  if (!params.success || !parsed.success) { res.status(400).json({ error: "Invalid evaluation values." }); return; }
  const [existing] = await db.select().from(evaluationsTable).where(eq(evaluationsTable.id, params.data.id));
  if (!existing) { res.status(404).json({ error: "Evaluation not found." }); return; }
  if (existing.date !== today()) { res.status(403).json({ error: "Historical evaluations are read-only and can only be viewed or printed." }); return; }
  if (existing.employeeId !== parsed.data.employeeId) { res.status(400).json({ error: "An evaluation cannot be moved to another employee." }); return; }
  const [evaluation] = await db.update(evaluationsTable).set({
    ...parsed.data, score: score(parsed.data), updatedAt: new Date().toISOString(),
  }).where(eq(evaluationsTable.id, params.data.id)).returning();
  res.json(UpdateEvaluationResponse.parse(evaluation));
});
router.delete("/evaluations/:id", requirePermission("deleteEvaluations"), async (req, res): Promise<void> => {
  const params = DeleteEvaluationParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid evaluation ID." }); return; }
  const [existing] = await db.select().from(evaluationsTable).where(eq(evaluationsTable.id, params.data.id));
  if (!existing) { res.status(404).json({ error: "Evaluation not found." }); return; }
  if (existing.date !== today()) { res.status(403).json({ error: "Historical evaluations are read-only and cannot be deleted." }); return; }
  await db.delete(evaluationsTable).where(and(eq(evaluationsTable.id, params.data.id), eq(evaluationsTable.date, today())));
  res.status(204).end();
});
router.get("/report/dates", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = GetReportDatesQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid month or shift." }); return; }
  const { month, shift } = parsed.data;
  const dates = await db.selectDistinct({ date: evaluationsTable.date }).from(evaluationsTable)
    .innerJoin(employeesTable, eq(employeesTable.id, evaluationsTable.employeeId))
    .where(and(
      gte(evaluationsTable.date, `${month}-01`),
      lt(evaluationsTable.date, `${offsetMonth(month, 1)}-01`),
      shift && shift !== "all" ? eq(employeesTable.shift, shift) : undefined,
    )).orderBy(desc(evaluationsTable.date));
  res.json(GetReportDatesResponse.parse(dates.map(row => row.date)));
});
router.get("/report", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = GetReportQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid report filters." }); return; }
  const { date, shift } = parsed.data;
  const month = parsed.data.month ?? (date ? undefined : today().slice(0, 7));
  if ((month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) ||
      (date !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date))) {
    res.status(400).json({ error: "Invalid date." }); return;
  }
  const employees = await db.select().from(employeesTable).where(
    shift && shift !== "all" ? eq(employeesTable.shift, shift) : undefined,
  ).orderBy(employeesTable.sortOrder, employeesTable.id);
  const conditions = [];
  if (date) conditions.push(eq(evaluationsTable.date, date));
  if (month) {
    conditions.push(gte(evaluationsTable.date, `${month}-01`), lt(evaluationsTable.date, `${offsetMonth(month, 1)}-01`));
  }
  const evaluations = employees.length ? await db.select().from(evaluationsTable).where(
    and(inArray(evaluationsTable.employeeId, employees.map(e => e.id)), ...conditions),
  ).orderBy(desc(evaluationsTable.date), evaluationsTable.id) : [];
  const evaluatedIds = new Set(evaluations.map(e => e.employeeId));
  res.json(GetReportResponse.parse({
    today: today(), employees: employees.filter(e => !e.archived || evaluatedIds.has(e.id)), evaluations,
  }));
});
export default router;
