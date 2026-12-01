import type { ScheduleHoliday } from "@workspace/api-zod";

// Recurring dates: Saudi MOFA nationalday.aspx and Qassim foundingday.aspx.
// Eid markers: 1 Shawwal and 10 Dhu al-Hijjah in ICU's Umm al-Qura calendar.
// These are calendar estimates, NOT moon-sighting or workplace-leave announcements.
const dayMs = 86_400_000;
const calendar = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", {
  calendar: "islamic-umalqura", numberingSystem: "latn", timeZone: "UTC",
  year: "numeric", month: "numeric", day: "numeric",
});
const defaults = new Map<number, ScheduleHoliday[]>();

export function defaultSaudiHolidays(year: number): ScheduleHoliday[] {
  if (!Number.isInteger(year) || year < 1899 || year > 2100) throw new Error("Unsupported holiday calendar year.");
  if (calendar.resolvedOptions().calendar !== "islamic-umalqura") throw new Error("This runtime does not support the Umm al-Qura calendar.");
  const cached = defaults.get(year);
  if (cached) return structuredClone(cached);
  const single = (id: string, kind: ScheduleHoliday["kind"], name: string, date: string, status: ScheduleHoliday["status"]): ScheduleHoliday =>
    ({ id, kind, name, startDate: date, endDate: date, enabled: true, status });
  const entries: ScheduleHoliday[] = [
    single(`founding-day-${year}`, "founding-day", "Founding Day", `${year}-02-22`, "confirmed"),
    single(`national-day-${year}`, "national-day", "Saudi National Day", `${year}-09-23`, "confirmed"),
  ];
  for (let time = Date.UTC(year, 0, 1); time < Date.UTC(year + 1, 0, 1); time += dayMs) {
    const parts = Object.fromEntries(calendar.formatToParts(time).map(part => [part.type, part.value]));
    const fitr = parts.month === "10" && parts.day === "1";
    const adha = parts.month === "12" && parts.day === "10";
    if (!fitr && !adha) continue;
    const kind = fitr ? "eid-fitr" : "eid-adha";
    entries.push(single(`${kind}-${parts.year}`, kind, fitr ? "Eid al-Fitr" : "Eid al-Adha",
      new Date(time).toISOString().slice(0, 10), "estimated"));
  }
  if (!entries.some(e => e.kind === "eid-fitr") || !entries.some(e => e.kind === "eid-adha")) {
    throw new Error("Unable to calculate Eid markers for this year.");
  }
  entries.sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (defaults.size >= 32) defaults.delete(defaults.keys().next().value!);
  defaults.set(year, entries);
  return structuredClone(entries);
}

const validDate = (value: string) => {
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
};

export function holidayValidationError(year: number, holidays: ScheduleHoliday[]): string | null {
  const expected = new Map(defaultSaudiHolidays(year).map(e => [e.id, e.kind]));
  if (holidays.length !== expected.size || new Set(holidays.map(e => e.id)).size !== expected.size ||
      holidays.some(e => expected.get(e.id) !== e.kind)) {
    return "Keep each annual holiday exactly once; holiday identities cannot be changed.";
  }
  for (const holiday of holidays) {
    if (!holiday.name.trim()) return "Holiday names cannot be blank.";
    if (!validDate(holiday.startDate) || !validDate(holiday.endDate)) return "Enter valid holiday dates.";
    if (Number(holiday.startDate.slice(0, 4)) !== year) return `Holiday start dates must belong to ${year}.`;
    const duration = (Date.parse(holiday.endDate) - Date.parse(holiday.startDate)) / dayMs;
    if (duration < 0 || duration > 30) return "Holiday ranges must end on or after their start and span at most 31 days.";
  }
  return null;
}

export function normalizeHolidays(holidays: ScheduleHoliday[]) {
  return holidays.map(e => ({ ...e, name: e.name.trim() })).sort((a, b) => a.id.localeCompare(b.id));
}
