import { sql } from "drizzle-orm";

export const evaluationCriteria = [
  "quality", "communication", "teamwork", "initiative",
  "problemSolving", "timeManagement", "compliance", "achievement",
] as const;

export function monthlyScore(data: Record<(typeof evaluationCriteria)[number], number>): number {
  return Math.round(evaluationCriteria.reduce((sum, key) => sum + data[key], 0) / 40 * 10000) / 100;
}

export function riyadhDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

// Bounds apply BEFORE aggregation, preserving the historical-statistics query policy.
// Any replacement, including a tombstone, suppresses the daily aggregate for that month.
export function monthlyPerformanceCtes(startMonth: string | undefined, endMonth: string) {
  return sql`
    legacy AS (
      SELECT employee_id, to_char(date, 'YYYY-MM') AS month,
        sum(tasks)::float8 AS tasks, sum(tickets)::float8 AS tickets,
        avg(quality)::float8 AS quality, avg(communication)::float8 AS communication,
        avg(teamwork)::float8 AS teamwork, avg(initiative)::float8 AS initiative,
        avg(problem_solving)::float8 AS problem_solving,
        avg(time_management)::float8 AS time_management,
        avg(compliance)::float8 AS compliance, avg(achievement)::float8 AS achievement,
        round(((avg(quality::numeric) + avg(communication::numeric) + avg(teamwork::numeric)
          + avg(initiative::numeric) + avg(problem_solving::numeric) + avg(time_management::numeric)
          + avg(compliance::numeric) + avg(achievement::numeric)) / 40 * 100), 2)::float8 AS score,
        max(updated_at) AS updated_at
      FROM evaluations
      WHERE date < ${`${endMonth}-01`}::date
        ${startMonth ? sql`AND date >= ${`${startMonth}-01`}::date` : sql``}
      GROUP BY employee_id, to_char(date, 'YYYY-MM')
    ),
    combined AS (
      SELECT m.id, m.employee_id, m.month, m.tasks, m.tickets, m.quality,
        m.communication, m.teamwork, m.initiative, m.problem_solving,
        m.time_management, m.compliance, m.achievement, m.score, m.updated_at,
        'monthly'::text AS source
      FROM monthly_evaluations m
      WHERE m.month < ${endMonth} AND m.deleted = false
        ${startMonth ? sql`AND m.month >= ${startMonth}` : sql``}
      UNION ALL
      SELECT NULL::integer, l.employee_id, l.month, l.tasks, l.tickets, l.quality,
        l.communication, l.teamwork, l.initiative, l.problem_solving,
        l.time_management, l.compliance, l.achievement, l.score, l.updated_at,
        'legacy'::text AS source
      FROM legacy l WHERE NOT EXISTS (
        SELECT 1 FROM monthly_evaluations m
        WHERE m.employee_id = l.employee_id AND m.month = l.month
      )
    )`;
}
