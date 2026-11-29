import { pgTable, serial, integer, real, text, boolean, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { employeesTable } from "./employees";

// Original daily evaluations remain untouched; this table overrides their monthly view.
export const monthlyEvaluationsTable = pgTable("monthly_evaluations", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employeesTable.id, { onDelete: "cascade" }),
  month: text("month").notNull(),
  tasks: integer("tasks").notNull(),
  tickets: integer("tickets").notNull(),
  quality: real("quality").notNull(),
  communication: real("communication").notNull(),
  teamwork: real("teamwork").notNull(),
  initiative: real("initiative").notNull(),
  problemSolving: real("problem_solving").notNull(),
  timeManagement: real("time_management").notNull(),
  compliance: real("compliance").notNull(),
  achievement: real("achievement").notNull(),
  score: real("score").notNull(),
  // A deleted monthly replacement must not accidentally reveal its older daily aggregate.
  deleted: boolean("deleted").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [unique("employee_monthly_evaluation").on(t.employeeId, t.month)]);

export const insertMonthlyEvaluationSchema = createInsertSchema(monthlyEvaluationsTable).omit({ id: true });
export type MonthlyEvaluationRow = typeof monthlyEvaluationsTable.$inferSelect;
