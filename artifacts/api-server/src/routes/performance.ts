import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, employeesTable } from "@workspace/db";
import {
  CreateEmployeeBody, UpdateEmployeeBody, UpdateEmployeeParams, DeleteEmployeeParams,
  ListEmployeesResponse, CreateEmployeeResponse, UpdateEmployeeResponse,
  ReorderEmployeesBody, ReorderEmployeesResponse,
} from "@workspace/api-zod";
import { requirePermission } from "../middlewares/access";
import { riyadhDate } from "../lib/monthly-performance";
import { employeeResponse, prepareEmployeeMutation, ensureReportRoster, classifyUnrecordedHistory } from "../lib/report-roster";

const router: IRouter = Router();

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
    const month = riyadhDate().slice(0, 7);
    await prepareEmployeeMutation(tx, month);
    const active = await tx.select().from(employeesTable).where(eq(employeesTable.archived, false));
    const ids = parsed.data.employeeIds;
    const requested = new Set(ids);
    if (ids.length !== active.length || active.some(e => !requested.has(e.id))) return null;
    await applyOrder(tx, ids, active);
    await ensureReportRoster(tx, month, month);
    return tx.select().from(employeesTable).where(eq(employeesTable.archived, false)).orderBy(employeesTable.sortOrder, employeesTable.id);
  });
  if (!result) { res.status(400).json({ error: "The employee list changed. Refresh and try again." }); return; }
  res.json(ReorderEmployeesResponse.parse(result.map(employeeResponse)));
});
router.get("/employees", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const employees = await db.select().from(employeesTable).where(eq(employeesTable.archived, false)).orderBy(employeesTable.sortOrder, employeesTable.id);
  res.json(ListEmployeesResponse.parse(employees.map(employeeResponse)));
});
router.post("/employees", requirePermission("editEmployees"), async (req, res): Promise<void> => {
  const parsed = CreateEmployeeBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "Enter a valid employee name, shift and position." }); return;
  }
  const employee = await db.transaction(async (tx) => {
    const month = riyadhDate().slice(0, 7);
    await prepareEmployeeMutation(tx, month);
    const active = await tx.select().from(employeesTable).where(eq(employeesTable.archived, false)).orderBy(employeesTable.sortOrder, employeesTable.id);
    const position = Math.min(parsed.data.sortOrder ?? active.length, active.length);
    const appending = position === active.length;
    // Archiving can leave gaps. Append after the last stored position without
    // renumbering existing employees or introducing a tie.
    const sortOrder = appending ? (active.at(-1)?.sortOrder ?? -1) + 1 : position;
    const [created] = await tx.insert(employeesTable).values({ ...parsed.data, name: parsed.data.name.trim(), jobPosition: parsed.data.jobPosition?.trim() ?? "", sortOrder }).returning();
    if (!appending) {
      const ids = active.map(e => e.id);
      ids.splice(position, 0, created.id);
      await applyOrder(tx, ids, [...active, created]);
    }
    await ensureReportRoster(tx, month, month);
    const [ordered] = await tx.select().from(employeesTable).where(eq(employeesTable.id, created.id));
    return ordered;
  });
  res.status(201).json(CreateEmployeeResponse.parse(employeeResponse(employee)));
});
router.put("/employees/:id", requirePermission("editEmployees"), async (req, res): Promise<void> => {
  const params = UpdateEmployeeParams.safeParse(req.params);
  const parsed = UpdateEmployeeBody.safeParse(req.body);
  if (!params.success || !parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "Invalid employee details." }); return;
  }
  const employee = await db.transaction(async (tx) => {
    const month = riyadhDate().slice(0, 7);
    await prepareEmployeeMutation(tx, month);
    const active = await tx.select().from(employeesTable).where(eq(employeesTable.archived, false)).orderBy(employeesTable.sortOrder, employeesTable.id);
    const previousPosition = active.findIndex(e => e.id === params.data.id);
    if (previousPosition === -1) return null;
    const position = Math.min(parsed.data.sortOrder ?? previousPosition, active.length - 1);
    const moving = position !== previousPosition;
    const jobPosition = parsed.data.jobPosition?.trim() ?? active[previousPosition].jobPosition;
    if (!active[previousPosition].jobPosition && jobPosition) {
      await classifyUnrecordedHistory(tx, params.data.id, jobPosition);
    }
    const [updated] = await tx.update(employeesTable).set({
      name: parsed.data.name.trim(), shift: parsed.data.shift,
      jobPosition,
      ...(moving ? { sortOrder: position } : {}),
    }).where(eq(employeesTable.id, params.data.id)).returning();
    if (moving) {
      const ids = active.filter(e => e.id !== params.data.id).map(e => e.id);
      ids.splice(position, 0, updated.id);
      await applyOrder(tx, ids, active.map(e => e.id === updated.id ? updated : e));
    }
    await ensureReportRoster(tx, month, month);
    const [ordered] = await tx.select().from(employeesTable).where(eq(employeesTable.id, updated.id));
    return ordered;
  });
  if (!employee) { res.status(404).json({ error: "Employee not found." }); return; }
  res.json(UpdateEmployeeResponse.parse(employeeResponse(employee)));
});
router.delete("/employees/:id", requirePermission("editEmployees"), async (req, res): Promise<void> => {
  const params = DeleteEmployeeParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid employee ID." }); return; }
  const deleted = await db.transaction(async (tx) => {
    const month = riyadhDate().slice(0, 7);
    await prepareEmployeeMutation(tx, month);
    const rows = await tx.update(employeesTable).set({ archived: true }).where(and(eq(employeesTable.id, params.data.id), eq(employeesTable.archived, false))).returning();
    await ensureReportRoster(tx, month, month);
    return rows;
  });
  if (!deleted.length) { res.status(404).json({ error: "Employee not found." }); return; }
  res.status(204).end();
});
router.post("/evaluations", requirePermission("writeEvaluations"), async (req, res): Promise<void> => {
  res.status(410).json({ error: "Daily evaluations are retired. Reload the app to record monthly evaluations." });
});
router.put("/evaluations/:id", requirePermission("writeEvaluations"), async (req, res): Promise<void> => {
  res.status(410).json({ error: "Original daily evaluations are retained read-only. Reload to use monthly evaluations." });
});
router.delete("/evaluations/:id", requirePermission("deleteEvaluations"), async (req, res): Promise<void> => {
  res.status(410).json({ error: "Original daily evaluations are retained read-only and cannot be deleted." });
});
export default router;
