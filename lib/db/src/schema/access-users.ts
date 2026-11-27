import { pgTable, serial, text, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

export type AppRole = "admin" | "editor" | "evaluator" | "viewer";
export type AccessStatus = "pending" | "invited" | "active" | "disabled" | "deleted";

// These rows authorize access; a Clerk account by itself never grants app access.
export const accessUsersTable = pgTable("access_users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  clerkUserId: text("clerk_user_id").unique(),
  clerkRealm: text("clerk_realm").notNull().default("development"),
  role: text("role").$type<AppRole>().notNull(),
  status: text("status").$type<AccessStatus>().notNull().default("pending"),
  isOwner: boolean("is_owner").notNull().default(false),
  clerkInvitationId: text("clerk_invitation_id"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
});
export const insertAccessUserSchema = createInsertSchema(accessUsersTable).omit({ id: true });
export type AccessUserRow = typeof accessUsersTable.$inferSelect;
