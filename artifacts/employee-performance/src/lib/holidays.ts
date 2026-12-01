import type { MonthlySchedule, ScheduleHoliday } from '@workspace/api-client-react';

export type HolidayKind = ScheduleHoliday['kind'];

/** Compact markers keep every day column readable in print; the legend carries full names. */
export const KIND_META: Record<HolidayKind, { code: string; label: string; source?: string }> = {
  'eid-fitr': { code: 'EF', label: 'Eid al-Fitr' },
  'eid-adha': { code: 'EA', label: 'Eid al-Adha' },
  'national-day': { code: 'ND', label: 'Saudi National Day', source: 'https://mofa.gov.sa/en/ksa/Pages/nationalday.aspx' },
  'founding-day': { code: 'FD', label: 'Founding Day', source: 'https://www.qassim.gov.sa/en/Pages/foundingday.aspx' },
};

export const STATUS_LABEL: Record<ScheduleHoliday['status'], string> = {
  estimated: 'Calendar estimate',
  confirmed: 'Confirmed by team',
};

// Difference between endpoints; a difference of 30 covers 31 calendar days.
export const MAX_SPAN_DAYS = 30;

const toUtc = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toUtc(s)) && new Date(toUtc(s)).toISOString().slice(0, 10) === s;
export const spanDays = (h: Pick<ScheduleHoliday, 'startDate' | 'endDate'>) => Math.round((toUtc(h.endDate) - toUtc(h.startDate)) / 86_400_000);

export function holidayDateLabel(h: Pick<ScheduleHoliday, 'startDate' | 'endDate'>) {
  const f = (d: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(toUtc(d)));
  return h.startDate === h.endDate ? f(h.startDate) : `${f(h.startDate)} to ${f(h.endDate)}`;
}

/** Validation errors keyed by holiday id; empty object means valid. */
export function validateHolidays(list: ScheduleHoliday[], year: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of list) {
    const name = h.name.trim();
    if (!name || name.length > 120) out[h.id] = 'Name is required (up to 120 characters).';
    else if (!isDate(h.startDate) || !isDate(h.endDate)) out[h.id] = 'Enter valid start and end dates.';
    else if (h.startDate.slice(0, 4) !== year) out[h.id] = `Start date must be in ${year}.`;
    else if (h.endDate < h.startDate) out[h.id] = 'End date cannot be before the start date.';
    else if (spanDays(h) > MAX_SPAN_DAYS) out[h.id] = `End date can be at most ${MAX_SPAN_DAYS} days after the start.`;
  }
  return out;
}

const sortHol = (a: ScheduleHoliday, b: ScheduleHoliday) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id);
export const holidaySig = (list: ScheduleHoliday[] | undefined) =>
  JSON.stringify([...(list ?? [])].sort((a, b) => a.id.localeCompare(b.id)).map((h) => [h.id, h.name, h.startDate, h.endDate, h.enabled, h.status]));

/** Refresh calendar metadata without discarding unsaved hours, patterns or holiday edits. */
export function mergeHolidayRefresh(current: MonthlySchedule, baseline: MonthlySchedule, fresh: MonthlySchedule): MonthlySchedule {
  const canAdoptAnnual = holidaySig(current.holidays) === holidaySig(baseline.holidays);
  const annualChanged = current.holidayRevision !== fresh.holidayRevision;
  const carryChanged = holidaySig(current.carryInHolidays) !== holidaySig(fresh.carryInHolidays);
  if (!(canAdoptAnnual && annualChanged) && !carryChanged) return current;
  return {
    ...current,
    ...(canAdoptAnnual && annualChanged ? { holidays: fresh.holidays, holidayRevision: fresh.holidayRevision } : {}),
    carryInHolidays: fresh.carryInHolidays,
  };
}

export type ActiveHoliday = ScheduleHoliday & { carryIn: boolean };

/** Enabled annual + carry-in ranges that overlap the schedule month. */
export function monthHolidays(s: Pick<MonthlySchedule, 'month' | 'holidays' | 'carryInHolidays'>): ActiveHoliday[] {
  const first = `${s.month}-01`;
  const [y, m] = s.month.split('-').map(Number);
  const last = `${s.month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  const all: ActiveHoliday[] = [
    ...(s.carryInHolidays ?? []).map((h) => ({ ...h, carryIn: true })),
    ...(s.holidays ?? []).map((h) => ({ ...h, carryIn: false })),
  ];
  return all.filter((h) => h.enabled && isDate(h.startDate) && isDate(h.endDate) && h.startDate <= last && h.endDate >= first).sort(sortHol);
}

export function holidaysOnDay(active: ActiveHoliday[], month: string, day: number) {
  const d = `${month}-${String(day).padStart(2, '0')}`;
  return active.filter((h) => h.startDate <= d && h.endDate >= d);
}

export const dayMarker = (hs: ActiveHoliday[]) => hs.map((h) => KIND_META[h.kind].code).join('/');
export const dayTitle = (hs: ActiveHoliday[]) =>
  hs.map((h) => `${h.name} (${STATUS_LABEL[h.status]}${h.carryIn ? `, ${h.startDate.slice(0, 4)} calendar` : ''})`).join('; ');

export const HIGHLIGHT_NOTE = 'Holiday highlights are for reference only. They never change shift assignments, days off or leave.';
export const ESTIMATE_NOTE = 'Eid dates are calculated from the Umm al-Qura calendar and are estimates, not official moon-sighting announcements or workplace leave periods. Confirm each one once announced.';

export function holidayCsvLines(s: MonthlySchedule): string[][] {
  const act = monthHolidays(s);
  const lines: string[][] = [['Holidays this month (highlight only, assignments unchanged)']];
  if (!act.length) lines.push(['None']);
  for (const h of act) lines.push([`${KIND_META[h.kind].code} = ${h.name}`, `${h.startDate} to ${h.endDate}`, STATUS_LABEL[h.status], h.carryIn ? `From ${h.startDate.slice(0, 4)} calendar` : '']);
  return lines;
}
