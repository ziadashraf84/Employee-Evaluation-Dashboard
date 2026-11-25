import { Router, type IRouter } from "express";
import { and, eq, gte, lt, inArray, desc } from "drizzle-orm";
import { db, employeesTable, evaluationsTable } from "@workspace/db";
import {
  CreateEmployeeBody, UpdateEmployeeBody, UpdateEmployeeParams, DeleteEmployeeParams,
  SaveEvaluationBody, UpdateEvaluationBody, UpdateEvaluationParams, DeleteEvaluationParams,
  ListEmployeesResponse, CreateEmployeeResponse, UpdateEmployeeResponse,
  SaveEvaluationResponse, UpdateEvaluationResponse, GetReportQueryParams, GetReportResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();
const today = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const criteria = ["quality", "communication", "teamwork", "initiative", "problemSolving", "timeManagement", "compliance", "achievement"] as const;
const score = (data: Record<(typeof criteria)[number], number>) =>
  Math.round(criteria.reduce((sum, key) => sum + data[key], 0) / 40 * 10000) / 100;

router.get("/employees", async (_req, res): Promise<void> => {
  res.json(ListEmployeesResponse.parse(await db.select().from(employeesTable).orderBy(employeesTable.id)));
});
router.post("/employees", async (req, res): Promise<void> => {
  const parsed = CreateEmployeeBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "أدخل اسم الموظف والوردية بشكل صحيح" }); return;
  }
  const [employee] = await db.insert(employeesTable).values({ ...parsed.data, name: parsed.data.name.trim() }).returning();
  res.status(201).json(CreateEmployeeResponse.parse(employee));
});
router.put("/employees/:id", async (req, res): Promise<void> => {
  const params = UpdateEmployeeParams.safeParse(req.params);
  const parsed = UpdateEmployeeBody.safeParse(req.body);
  if (!params.success || !parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "بيانات الموظف غير صحيحة" }); return;
  }
  const [employee] = await db.update(employeesTable).set({ ...parsed.data, name: parsed.data.name.trim() }).where(eq(employeesTable.id, params.data.id)).returning();
  if (!employee) { res.status(404).json({ error: "الموظف غير موجود" }); return; }
  res.json(UpdateEmployeeResponse.parse(employee));
});
router.delete("/employees/:id", async (req, res): Promise<void> => {
  const params = DeleteEmployeeParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "رقم الموظف غير صحيح" }); return; }
  const deleted = await db.delete(employeesTable).where(eq(employeesTable.id, params.data.id)).returning();
  if (!deleted.length) { res.status(404).json({ error: "الموظف غير موجود" }); return; }
  res.status(204).end();
});
router.post("/evaluations", async (req, res): Promise<void> => {
  const parsed = SaveEvaluationBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "التقييم من 0 إلى 5، والمهام والتذاكر أعداد صحيحة موجبة أو صفر" }); return; }
  const [employee] = await db.select().from(employeesTable).where(eq(employeesTable.id, parsed.data.employeeId));
  if (!employee) { res.status(404).json({ error: "الموظف غير موجود" }); return; }
  const values = { ...parsed.data, date: today(), score: score(parsed.data), updatedAt: new Date().toISOString() };
  const [evaluation] = await db.insert(evaluationsTable).values(values).onConflictDoUpdate({
    target: [evaluationsTable.employeeId, evaluationsTable.date], set: values,
  }).returning();
  res.json(SaveEvaluationResponse.parse(evaluation));
});
router.put("/evaluations/:id", async (req, res): Promise<void> => {
  const params = UpdateEvaluationParams.safeParse(req.params);
  const parsed = UpdateEvaluationBody.safeParse(req.body);
  if (!params.success || !parsed.success) { res.status(400).json({ error: "قيم التقييم غير صحيحة" }); return; }
  const [existing] = await db.select().from(evaluationsTable).where(eq(evaluationsTable.id, params.data.id));
  if (!existing) { res.status(404).json({ error: "التقييم غير موجود" }); return; }
  if (existing.employeeId !== parsed.data.employeeId) { res.status(400).json({ error: "لا يمكن نقل التقييم إلى موظف آخر" }); return; }
  const [evaluation] = await db.update(evaluationsTable).set({
    ...parsed.data, score: score(parsed.data), updatedAt: new Date().toISOString(),
  }).where(eq(evaluationsTable.id, params.data.id)).returning();
  res.json(UpdateEvaluationResponse.parse(evaluation));
});
router.delete("/evaluations/:id", async (req, res): Promise<void> => {
  const params = DeleteEvaluationParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "رقم التقييم غير صحيح" }); return; }
  const deleted = await db.delete(evaluationsTable).where(eq(evaluationsTable.id, params.data.id)).returning();
  if (!deleted.length) { res.status(404).json({ error: "التقييم غير موجود" }); return; }
  res.status(204).end();
});
router.get("/report", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = GetReportQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "مرشحات التقرير غير صحيحة" }); return; }
  const { month, date, shift } = parsed.data;
  if ((month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) ||
      (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date))) {
    res.status(400).json({ error: "التاريخ غير صحيح" }); return;
  }
  const employees = await db.select().from(employeesTable).where(
    shift && shift !== "all" ? eq(employeesTable.shift, shift) : undefined,
  ).orderBy(employeesTable.id);
  const conditions = [];
  if (date) conditions.push(eq(evaluationsTable.date, date));
  if (month) {
    const end = new Date(`${month}-01T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + 1);
    conditions.push(gte(evaluationsTable.date, `${month}-01`), lt(evaluationsTable.date, end.toISOString().slice(0, 10)));
  }
  const evaluations = employees.length ? await db.select().from(evaluationsTable).where(
    and(inArray(evaluationsTable.employeeId, employees.map(e => e.id)), ...conditions),
  ).orderBy(desc(evaluationsTable.date), evaluationsTable.id) : [];
  res.json(GetReportResponse.parse({ today: today(), employees, evaluations }));
});
export default router;
