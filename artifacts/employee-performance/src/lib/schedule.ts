import type { Employee, MonthlySchedule, ScheduleEmployee, ScheduleOverrideAssignment, ScheduleShift } from '@workspace/api-client-react';
import { monthLabel } from '@/lib/perf';
import { dayMarker, holidayCsvLines, holidaysOnDay, monthHolidays } from '@/lib/holidays';

export type ShiftKey = ScheduleShift['key'];
export type Assignment = ScheduleOverrideAssignment;

export const SHIFT_KEYS: ShiftKey[] = ['morning', 'evening', 'night'];

export const ASSIGN_META: Record<Assignment, { code: string; label: string; cls: string }> = {
  morning: { code: 'M', label: 'Morning shift', cls: 'cell-morning' },
  evening: { code: 'E', label: 'Evening shift', cls: 'cell-evening' },
  night: { code: 'N', label: 'Night shift', cls: 'cell-night' },
  off: { code: 'O', label: 'Weekly day off', cls: 'cell-off' },
  vacation: { code: 'V', label: 'Vacation / leave', cls: 'cell-vacation' },
};

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function monthDays(month: string) {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => ({ day: i + 1, dow: new Date(Date.UTC(y, m - 1, i + 1)).getUTCDay() }));
}

export function baseAssignment(e: ScheduleEmployee, dow: number): Assignment {
  return e.weeklyDaysOff.includes(dow) ? 'off' : e.defaultShift;
}

export function assignmentFor(e: ScheduleEmployee, day: number, dow: number): { a: Assignment; overridden: boolean } {
  const o = e.overrides.find((x) => x.day === day);
  return o ? { a: o.assignment, overridden: true } : { a: baseAssignment(e, dow), overridden: false };
}

export function shiftHoursValid(s: ScheduleShift) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s.startTime) && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.endTime) && s.startTime !== s.endTime;
}

export function shiftDuration(s: ScheduleShift) {
  const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  let d = toMin(s.endTime) - toMin(s.startTime);
  if (d <= 0) d += 1440;
  return d / 60;
}

export const crossesMidnight = (s: ScheduleShift) => s.endTime < s.startTime;

export function hoursLabel(s: ScheduleShift) {
  return `${s.startTime} - ${s.endTime}${crossesMidnight(s) ? ' (+1 day)' : ''}`;
}

export function shiftOf(sched: Pick<MonthlySchedule, 'shifts'>, k: ShiftKey): ScheduleShift {
  return sched.shifts.find((s) => s.key === k) ?? { key: k, startTime: '00:00', endTime: '00:00' };
}

const cell = (v: string | number) => {
  const raw = String(v);
  // Names are editable data, never spreadsheet formulas when opened in Excel.
  const s = /^[\t\r\n]|^\s*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function buildScheduleCsv(s: MonthlySchedule) {
  const days = monthDays(s.month);
  const hol = monthHolidays(s);
  const lines: (string | number)[][] = [
    [`Monthly staff schedule - Ashraf Mansour`],
    ['Month', `${s.month} (${monthLabel(s.month)})`],
    ...SHIFT_KEYS.map((k) => { const sh = shiftOf(s, k); return [`${ASSIGN_META[k].label} (${ASSIGN_META[k].code})`, hoursLabel(sh), `${shiftDuration(sh)} h`]; }),
    ['Legend', ...Object.values(ASSIGN_META).map((m) => `${m.code} = ${m.label}`)],
    ...holidayCsvLines(s),
    [],
    ['', '', '', '', 'Holiday marker', ...days.map((d) => dayMarker(holidaysOnDay(hol, s.month, d.day)))],
    ['Shift group', 'Employee', 'Job position', 'Hours', 'Weekly days off', ...days.map((d) => `${d.day} ${WEEKDAYS[d.dow]}`)],
  ];
  for (const k of SHIFT_KEYS) {
    for (const e of s.employees.filter((x) => x.defaultShift === k)) {
      lines.push([
        ASSIGN_META[k].label, e.name, e.jobPosition ?? '', hoursLabel(shiftOf(s, k)),
        e.weeklyDaysOff.length ? [...e.weeklyDaysOff].sort().map((d) => WEEKDAYS[d]).join(' ') : 'None',
        ...days.map((d) => ASSIGN_META[assignmentFor(e, d.day, d.dow).a].code),
      ]);
    }
  }
  return '\uFEFF' + lines.map((l) => l.map(cell).join(',')).join('\r\n');
}

export function normalize(e: ScheduleEmployee): ScheduleEmployee {
  // drop overrides that equal the base pattern
  const days = new Map<number, Assignment>();
  for (const o of e.overrides) days.set(o.day, o.assignment);
  return { ...e, weeklyDaysOff: [...new Set(e.weeklyDaysOff)].sort(), overrides: [...days].map(([day, assignment]) => ({ day, assignment })).sort((a, b) => a.day - b.day) };
}


/** Make a schedule's roster match the active employee list: keep configured patterns, add new defaults, drop removed. */
export function reconcileRoster(s: MonthlySchedule, active: Employee[]): MonthlySchedule {
  const existing = new Map(s.employees.map((e) => [e.employeeId, e]));
  const employees = active.map((e) => {
    const old = existing.get(e.id);
    const pos = e.jobPosition ?? '';
    // Keep the configured pattern and unsaved edits; only refresh identity fields from the live list.
    return old
      ? old.name === e.name && (old.jobPosition ?? '') === pos ? old : { ...old, name: e.name, jobPosition: pos }
      : { employeeId: e.id, name: e.name, jobPosition: pos, defaultShift: e.shift, weeklyDaysOff: [], overrides: [] };
  });
  if (employees.length === s.employees.length && employees.every((e, i) => e === s.employees[i])) return s;
  return { ...s, employees };
}
