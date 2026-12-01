import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// Records even an empty month, so a later employee cannot silently enter its roster.
export const monthlyReportMonthsTable = pgTable("monthly_report_months", {
  month: text("month").primaryKey(),
  source: text("source").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertMonthlyReportMonthSchema = createInsertSchema(monthlyReportMonthsTable);
export type MonthlyReportMonth = typeof monthlyReportMonthsTable.$inferSelect;
