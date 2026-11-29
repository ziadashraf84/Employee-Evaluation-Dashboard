import { pgTable, text, integer, jsonb, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// A month's roster is a snapshot: later employee edits/archival must not rewrite it.
export const monthlySchedulesTable = pgTable("monthly_schedules", {
  month: text("month").primaryKey(),
  revision: integer("revision").notNull().default(1),
  configuration: jsonb("configuration").notNull().$type<{
    shifts: unknown[];
    employees: unknown[];
  }>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertMonthlyScheduleSchema = createInsertSchema(monthlySchedulesTable);
export type InsertMonthlySchedule = z.infer<typeof insertMonthlyScheduleSchema>;
export type MonthlyScheduleRow = typeof monthlySchedulesTable.$inferSelect;
