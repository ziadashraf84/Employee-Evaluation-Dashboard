import { pgTable, integer, jsonb, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// A single annual calendar keeps edited ranges consistent across adjacent months.
export const scheduleHolidayYearsTable = pgTable("schedule_holiday_years", {
  year: integer("year").primaryKey(),
  revision: integer("revision").notNull().default(1),
  holidays: jsonb("holidays").notNull().$type<unknown[]>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertScheduleHolidayYearSchema = createInsertSchema(scheduleHolidayYearsTable);
export type ScheduleHolidayYear = typeof scheduleHolidayYearsTable.$inferSelect;
