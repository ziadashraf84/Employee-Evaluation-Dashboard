import type { Response } from "express";
import { currentAccessUser } from "../middlewares/access";
import { permissionsFor } from "./access-policy";
import { ensureReportRoster, type ReportGroup, type RosterTransaction } from "./report-roster";

export function allowReportGroup(res: Response, group: ReportGroup): boolean {
  if (group === "supervisors" && !permissionsFor(currentAccessUser(res).role).viewSupervisorEvaluations) {
    res.status(403).json({ error: "Supervisor evaluations are not available to your role." });
    return false;
  }
  return true;
}

export async function writableRosterMember(
  tx: RosterTransaction, employeeId: number, month: string, currentMonth: string, group: ReportGroup,
) {
  const roster = await ensureReportRoster(tx, month, currentMonth);
  const member = roster.rows.find(e => e.employeeId === employeeId);
  if (!member || (month === currentMonth && !member.active)) return "missing";
  if (member.evaluationGroup !== (group === "supervisors" ? "supervisor" : "employee")) return "forbidden";
  return "ok";
}
