import { and, eq, inArray, sql } from "drizzle-orm";
import { scheduleHolidayYearsTable } from "@workspace/db";
import { SaveMonthlyScheduleBody, type ScheduleHoliday } from "@workspace/api-zod";
import type { RosterTransaction } from "./report-roster";
import { defaultSaudiHolidays, holidayValidationError, normalizeHolidays } from "./saudi-holidays";

type CalendarSession = Pick<RosterTransaction, "select">;
export class HolidayCalendarConflict extends Error {}

export async function holidayCalendarForMonth(session: CalendarSession, month: string) {
  const year = Number(month.slice(0, 4));
  const rows = await session.select().from(scheduleHolidayYearsTable)
    .where(inArray(scheduleHolidayYearsTable.year, [year - 1, year]));
  const byYear = new Map(rows.map(row => [row.year, row]));
  const read = (y: number) => {
    const stored = byYear.get(y);
    const holidays = stored
      ? SaveMonthlyScheduleBody.pick({ holidays: true }).parse({ holidays: stored.holidays }).holidays!
      : defaultSaudiHolidays(y);
    const error = holidayValidationError(y, holidays);
    if (error) throw new Error(`The stored ${y} holiday calendar is invalid: ${error}`);
    return holidays.sort((a, b) => a.startDate.localeCompare(b.startDate));
  };
  return {
    holidays: read(year),
    holidayRevision: byYear.get(year)?.revision ?? 0,
    carryInHolidays: read(year - 1).filter(e => e.enabled && e.endDate >= `${month}-01` && e.startDate < `${year}-01-01`),
  };
}

export async function saveHolidayCalendar(
  tx: RosterTransaction, year: number, holidays: ScheduleHoliday[] | undefined,
  revision: number, previous: ScheduleHoliday[],
) {
  if (!holidays) return;
  const normalized = normalizeHolidays(holidays);
  if (JSON.stringify(normalized) === JSON.stringify(normalizeHolidays(previous))) return;
  const [saved] = revision === 0
    ? await tx.insert(scheduleHolidayYearsTable).values({ year, holidays: normalized })
      .onConflictDoNothing().returning()
    : await tx.update(scheduleHolidayYearsTable).set({
      holidays: normalized, revision: sql`${scheduleHolidayYearsTable.revision} + 1`, updatedAt: new Date(),
    }).where(and(eq(scheduleHolidayYearsTable.year, year), eq(scheduleHolidayYearsTable.revision, revision))).returning();
  // Throw, rather than returning a conflict, to roll back the accompanying roster save.
  if (!saved) throw new HolidayCalendarConflict("The annual holiday calendar changed.");
}
