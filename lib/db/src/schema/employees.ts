import { pgTable, serial, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

export const employeesTable = pgTable("employees", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  shift: text("shift").notNull(),
});
export const insertEmployeeSchema = createInsertSchema(employeesTable).omit({ id: true });
export type Employee = typeof employeesTable.$inferSelect;
