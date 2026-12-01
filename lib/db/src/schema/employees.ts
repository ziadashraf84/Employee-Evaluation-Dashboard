import { pgTable, serial, text, integer, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

export const employeesTable = pgTable("employees", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  jobPosition: text("job_position").notNull().default(""),
  shift: text("shift").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  archived: boolean("archived").notNull().default(false),
});
export const insertEmployeeSchema = createInsertSchema(employeesTable).omit({ id: true });
export type Employee = typeof employeesTable.$inferSelect;
