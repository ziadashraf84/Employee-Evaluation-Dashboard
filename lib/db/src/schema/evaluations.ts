import { pgTable, serial, integer, real, date, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { employeesTable } from "./employees";

export const evaluationsTable = pgTable("evaluations", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employeesTable.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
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
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (t) => [unique("employee_daily_evaluation").on(t.employeeId, t.date)]);
export const insertEvaluationSchema = createInsertSchema(evaluationsTable).omit({ id: true });
export type Evaluation = typeof evaluationsTable.$inferSelect;
