import type { Employee, Evaluation, EvaluationInput } from '@workspace/api-client-react';

export type Shift = 'morning' | 'evening' | 'night';
export type ShiftFilter = 'all' | Shift;

export const SHIFTS: { key: Shift; label: string }[] = [
  { key: 'morning', label: 'صباحي' },
  { key: 'evening', label: 'مسائي' },
  { key: 'night', label: 'ليلي' },
];
export const shiftLabel = (s: string) => SHIFTS.find((x) => x.key === s)?.label ?? s;
export const SHIFT_FILTER_LABEL: Record<ShiftFilter, string> = {
  all: 'كل الورديات',
  morning: 'الوردية الصباحية',
  evening: 'الوردية المسائية',
  night: 'الوردية الليلية',
};

export type CriterionKey =
  | 'quality' | 'communication' | 'teamwork' | 'initiative'
  | 'problemSolving' | 'timeManagement' | 'compliance' | 'achievement';

export const CRITERIA: { key: CriterionKey; label: string; short: string }[] = [
  { key: 'quality', label: 'جودة العمل', short: 'الجودة' },
  { key: 'communication', label: 'مهارات التواصل', short: 'التواصل' },
  { key: 'teamwork', label: 'العمل الجماعي والتعاون', short: 'العمل الجماعي' },
  { key: 'initiative', label: 'المبادرة والاستباقية', short: 'المبادرة' },
  { key: 'problemSolving', label: 'حل المشكلات', short: 'حل المشكلات' },
  { key: 'timeManagement', label: 'إدارة الوقت', short: 'إدارة الوقت' },
  { key: 'compliance', label: 'الالتزام بالسياسات', short: 'الالتزام' },
  { key: 'achievement', label: 'تحقيق الأهداف', short: 'تحقيق الأهداف' },
];

export const SCORE_FORMULA = 'الأداء العام = متوسط المعايير الثمانية ÷ 5 × 100 (المهام والتذاكر أعداد لا تدخل في النسبة)';

export function riyadhToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
}
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}
export function dateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}
export function dateTimeLabel(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const fmt = (n: number | null | undefined, digits = 2) =>
  n == null || Number.isNaN(n) ? '—' : n.toFixed(digits);

export function scoreOf(v: Pick<EvaluationInput, CriterionKey>): number {
  return (CRITERIA.reduce((s, c) => s + (Number(v[c.key]) || 0), 0) / CRITERIA.length / 5) * 100;
}

export type Row = {
  employee: Employee;
  days: number;
  tasks: number | null;
  tickets: number | null;
  criteria: Record<CriterionKey, number | null>;
  score: number | null;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function buildRows(employees: Employee[], evaluations: Evaluation[]): Row[] {
  const order: Record<string, number> = { morning: 0, evening: 1, night: 2 };
  return [...employees]
    .sort((a, b) => order[a.shift] - order[b.shift] || a.name.localeCompare(b.name, 'ar'))
    .map((employee) => {
      const evs = evaluations.filter((e) => e.employeeId === employee.id);
      const has = evs.length > 0;
      const criteria = {} as Record<CriterionKey, number | null>;
      CRITERIA.forEach((c) => (criteria[c.key] = mean(evs.map((e) => e[c.key]))));
      return {
        employee,
        days: evs.length,
        tasks: has ? evs.reduce((s, e) => s + e.tasks, 0) : null,
        tickets: has ? evs.reduce((s, e) => s + e.tickets, 0) : null,
        criteria,
        score: mean(evs.map((e) => e.score)),
      };
    });
}

export function totals(rows: Row[], evaluations: Evaluation[]) {
  const evaluated = rows.filter((r) => r.days > 0);
  const ids = new Set(rows.map((r) => r.employee.id));
  const evs = evaluations.filter((e) => ids.has(e.employeeId));
  const criteria = {} as Record<CriterionKey, number | null>;
  CRITERIA.forEach((c) => (criteria[c.key] = mean(evaluated.map((r) => r.criteria[c.key] as number))));
  return {
    employees: rows.length,
    evaluated: evaluated.length,
    entries: evs.length,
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

export function buildCsv(rows: Row[], evaluations: Evaluation[], meta: { month: string; shift: ShiftFilter; search: string }) {
  const t = totals(rows, evaluations);
  const lines: (string | number | null)[][] = [
    ['تقرير الأداء الشهري - أداء'],
    ['الفترة', `${meta.month} (${monthLabel(meta.month)})`],
    ['الوردية', SHIFT_FILTER_LABEL[meta.shift]],
    ['البحث', meta.search || 'بدون'],
    ['طريقة الحساب', SCORE_FORMULA + ' | المهام والتذاكر = مجموع الشهر، المعايير = متوسط الأيام'],
    [],
    ['#', 'الموظف', 'الوردية', 'أيام التقييم', 'المهام', 'التذاكر', ...CRITERIA.map((c) => c.label), 'الأداء العام %'],
    ...rows.map((r, i) => [
      i + 1, r.employee.name, shiftLabel(r.employee.shift), r.days,
      r.tasks, r.tickets,
      ...CRITERIA.map((c) => (r.criteria[c.key] == null ? '-' : fmt(r.criteria[c.key]))),
      r.score == null ? '-' : fmt(r.score),
    ]),
    ['', 'الإجمالي', '', t.entries, t.tasks, t.tickets, ...CRITERIA.map((c) => fmt(t.criteria[c.key]).replace('—', '-')), fmt(t.score).replace('—', '-')],
  ];
  return '\uFEFF' + lines.map((l) => l.map(cell).join(',')).join('\r\n');
}

export function csvFileName(month: string, shift: ShiftFilter) {
  return `ada-report-${month}-${shift}.csv`;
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
  return 'حدث خطأ غير متوقع';
}
