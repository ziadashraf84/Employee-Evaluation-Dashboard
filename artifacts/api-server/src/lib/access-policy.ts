import type { AppRole } from "@workspace/db";

export function permissionsFor(role: AppRole) {
  const manager = role === "admin" || role === "editor";
  const known = ["admin", "editor", "evaluator", "viewer"].includes(role);
  return {
    manageUsers: role === "admin",
    editEmployees: manager,
    editSchedules: manager || role === "evaluator",
    writeEvaluations: manager || role === "evaluator",
    deleteEvaluations: manager,
    viewReports: known,
    exportReports: known,
    viewSupervisorEvaluations: known && role !== "viewer",
  };
}
export type Permission = keyof ReturnType<typeof permissionsFor>;
