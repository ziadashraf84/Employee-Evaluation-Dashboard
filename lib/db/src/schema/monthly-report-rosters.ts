import { pgTable, text, integer, boolean, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { monthlyReportMonthsTable } from "./monthly-report-months";
import { employeesTable } from "./employees";

export const monthlyReportRostersTable = pgTable("monthly_report_rosters", {
  month: text("month").notNull().references(() => monthlyReportMonthsTable.month, { onDelete: "cascade" }),
  employeeId: integer("employee_id").notNull().references(() => employeesTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  shift: text("shift").notNull(),
  sortOrder: integer("sort_order").notNull(),
  // NULL means legacy/unclassified, not a documented historical job position.
  jobPosition: text("job_position"),
  evaluationGroup: text("evaluation_group").notNull().default("employee"),
  active: boolean("active").notNull().default(true),
}, table => [primaryKey({ columns: [table.month, table.employeeId] })]);
export const insertMonthlyReportRosterSchema = createInsertSchema(monthlyReportRostersTable);
export type MonthlyReportRoster = typeof monthlyReportRostersTable.$inferSelect;
