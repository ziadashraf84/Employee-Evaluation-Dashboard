import type { Employee, Evaluation, EvaluationInput } from '@workspace/api-client-react';

export type Shift = 'morning' | 'evening' | 'night';
export type ShiftFilter = 'all' | Shift;

export const SHIFTS: { key: Shift; label: string }[] = [
  { key: 'morning', label: 'Morning' },
  { key: 'evening', label: 'Evening' },
  { key: 'night', label: 'Night' },
];
export const shiftLabel = (s: string) => SHIFTS.find((x) => x.key === s)?.label ?? s;
export const SHIFT_FILTER_LABEL: Record<ShiftFilter, string> = {
  all: 'All shifts',
  morning: 'Morning shift',
  evening: 'Evening shift',
  night: 'Night shift',
};

export type CriterionKey =
  | 'quality' | 'communication' | 'teamwork' | 'initiative'
  | 'problemSolving' | 'timeManagement' | 'compliance' | 'achievement';

export const CRITERIA: { key: CriterionKey; label: string; short: string }[] = [
  { key: 'quality', label: 'Quality of work', short: 'Quality' },
  { key: 'communication', label: 'Communication skills', short: 'Communication' },
  { key: 'teamwork', label: 'Teamwork and collaboration', short: 'Teamwork' },
  { key: 'initiative', label: 'Initiative and proactivity', short: 'Initiative' },
  { key: 'problemSolving', label: 'Problem solving', short: 'Problem solving' },
  { key: 'timeManagement', label: 'Time management', short: 'Time mgmt.' },
  { key: 'compliance', label: 'Policy compliance', short: 'Compliance' },
  { key: 'achievement', label: 'Goal achievement', short: 'Goals' },
];

export const SCORE_FORMULA = 'Overall performance = average of the eight criteria / 5 x 100 (tasks and tickets are counts and are not part of the score)';

export function riyadhToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
}
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export const isMonth = (s: string | null | undefined): s is string => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
}
export function monthShort(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
}
export function dateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}
export function dateTimeLabel(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh' }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const fmt = (n: number | null | undefined, digits = 2) =>
  n == null || Number.isNaN(n) ? '—' : n.toFixed(digits);

export function scoreOf(v: Pick<EvaluationInput, CriterionKey>): number {
  return (CRITERIA.reduce((s, c) => s + (Number(v[c.key]) || 0), 0) / CRITERIA.length / 5) * 100;
}

/** Saved custom order: sortOrder, then id. */
export function byOrder(a: Employee, b: Employee) {
  return (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) || a.id - b.id;
}
export const sortEmployees = (list: Employee[]) => [...list].sort(byOrder);

export type Row = {
  employee: Employee;
  evaluation: Evaluation | null;
  tasks: number | null;
  tickets: number | null;
  criteria: Record<CriterionKey, number | null>;
  score: number | null;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** One monthly evaluation per employee (backend already aggregates legacy daily data). */
export function evaluationFor(evaluations: Evaluation[], employeeId: number): Evaluation | null {
  return evaluations.find((e) => e.employeeId === employeeId) ?? null;
}
export const evaluationKey = (e: Evaluation) => (e.id == null ? `legacy-${e.employeeId}-${e.month}` : `m-${e.id}`);

export function buildRows(employees: Employee[], evaluations: Evaluation[]): Row[] {
  return sortEmployees(employees).map((employee) => {
    const ev = evaluationFor(evaluations, employee.id);
    const criteria = {} as Record<CriterionKey, number | null>;
    CRITERIA.forEach((c) => (criteria[c.key] = ev ? ev[c.key] : null));
    return { employee, evaluation: ev, tasks: ev ? ev.tasks : null, tickets: ev ? ev.tickets : null, criteria, score: ev ? ev.score : null };
  });
}

export function totals(rows: Row[]) {
  const evaluated = rows.filter((r) => r.evaluation != null);
  const criteria = {} as Record<CriterionKey, number | null>;
  CRITERIA.forEach((c) => (criteria[c.key] = mean(evaluated.map((r) => r.criteria[c.key] as number))));
  return {
    employees: rows.length,
    evaluated: evaluated.length,
    tasks: evaluated.length ? evaluated.reduce((s, r) => s + (r.tasks ?? 0), 0) : null,
    tickets: evaluated.length ? evaluated.reduce((s, r) => s + (r.tickets ?? 0), 0) : null,
    criteria,
    score: mean(evaluated.map((r) => r.score as number)),
    best: evaluated.length ? evaluated.reduce((a, b) => ((b.score ?? 0) > (a.score ?? 0) ? b : a)) : null,
  };
}
export function matchSearch(name: string, q: string) {
  const t = q.trim();
  return !t || name.toLowerCase().includes(t.toLowerCase());
}

/* ---------- CSV ---------- */
function cell(v: string | number | null | undefined): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

export function buildCsv(rows: Row[], meta: { month: string; shift: ShiftFilter; search: string; group?: Group; leaders?: Employee[] }) {
  const t = totals(rows);
  const g = meta.group ?? 'employees';
  const lines: (string | number | null)[][] = [
    [g === 'supervisors' ? 'Supervisor evaluation report - Ashraf Mansour' : 'Monthly performance report - Ashraf Mansour'],
    ['Group', GROUP_LABEL[g]],
    ['Period', `${meta.month} (${monthLabel(meta.month)})`],
    ['Shift', SHIFT_FILTER_LABEL[meta.shift]],
    ['Search', meta.search || 'None'],
    ['Method', SCORE_FORMULA + ' | One evaluation per employee per month'],
    [],
    ...(meta.leaders?.length ? [['Leadership (not evaluated)', ...meta.leaders.map((l) => `${l.name}${l.jobPosition ? ` (${l.jobPosition})` : ''}`)], []] : []),
    ['#', g === 'supervisors' ? 'Supervisor' : 'Employee', 'Job position', 'Shift', 'Tasks', 'Tickets', ...CRITERIA.map((c) => c.short), 'Overall %'],
    ...rows.map((r, i) => [
      i + 1, r.employee.name, r.employee.jobPosition ?? '', shiftLabel(r.employee.shift),
      r.tasks, r.tickets,
      ...CRITERIA.map((c) => (r.criteria[c.key] == null ? '-' : fmt(r.criteria[c.key]))),
      r.score == null ? 'Not evaluated' : fmt(r.score),
    ]),
    ['', 'Total', '', `${t.evaluated}/${t.employees}`, t.tasks, t.tickets, ...CRITERIA.map((c) => fmt(t.criteria[c.key]).replace('—', '-')), fmt(t.score).replace('—', '-')],
  ];
  return '\uFEFF' + lines.map((l) => l.map(cell).join(',')).join('\r\n');
}

export function csvFileName(month: string, shift: ShiftFilter, group: Group = 'employees') {
  return group === 'supervisors' ? `ashraf-mansour-supervisors-${month}-${shift}.csv` : `ashraf-mansour-report-${month}-${shift}.csv`;
}

export function downloadText(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function errMsg(e: unknown) {
  if (e instanceof Error) return e.message;
  return 'An unexpected error occurred';
}

/* ---------- Evaluation groups ---------- */
export type Group = 'employees' | 'supervisors';
export const GROUP_LABEL: Record<Group, string> = { employees: 'Employees', supervisors: 'Supervisors' };
export const parseGroup = (s: string | null | undefined): Group => (s === 'supervisors' ? 'supervisors' : 'employees');
/** Group allowed for the current user: supervisors only when explicitly permitted. */
export const allowedGroup = (g: Group, canSupervisors: boolean): Group => (g === 'supervisors' && canSupervisors ? 'supervisors' : 'employees');
export const isLeader = (e: Pick<Employee, 'evaluationGroup'> | null | undefined) => !!e && (e.evaluationGroup === 'lead' || e.evaluationGroup === 'supervisor');
/** Only used where the server classification is unavailable (schedule rows). Explicit titles only, never names. */
export function leadershipOf(jobPosition: string | null | undefined): 'lead' | 'supervisor' | null {
  const t = (jobPosition ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (t === 'operation lead' || t === 'operations lead') return 'lead';
  if (t === 'supervisor') return 'supervisor';
  return null;
}
export function groupQs(month: string, group: Group) {
  return `month=${month}${group === 'supervisors' ? '&group=supervisors' : ''}`;
}
