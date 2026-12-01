import type { ScheduleEmployee } from "@workspace/api-zod";

/** Live months follow Employees; personal weekly patterns and day edits survive. */
export function reconcileScheduleRoster(
  active: { id: number; name: string; shift: string; jobPosition?: string }[],
  previous: ScheduleEmployee[],
): ScheduleEmployee[] {
  const byId = new Map(previous.map(row => [row.employeeId, row]));
  return active.map(employee => {
    const existing = byId.get(employee.id);
    if (existing) return { ...existing, name: employee.name, jobPosition: employee.jobPosition ?? "" };
    if (!["morning", "evening", "night"].includes(employee.shift)) {
      throw new Error("An employee has an invalid default shift.");
    }
    return {
      employeeId: employee.id, name: employee.name,
      jobPosition: employee.jobPosition ?? "",
      defaultShift: employee.shift as ScheduleEmployee["defaultShift"],
      weeklyDaysOff: [], overrides: [],
    };
  });
}
