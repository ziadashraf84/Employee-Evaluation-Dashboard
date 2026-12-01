import { shiftLabel, type Row } from '@/lib/perf';
import { HBarChart } from './hbar-chart';

export function ReportChart({ rows, title = 'Overall performance per employee (%)' }: { rows: Row[]; title?: string }) {
  const any = rows.some((r) => r.score != null);
  return (
    <div className="rounded-lg border bg-card p-4 print-flat" data-testid="chart-report">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h2 className="font-display font-semibold">{title}</h2>
        <span className="text-[11px] text-muted-foreground">Monthly score, axis 0 to 100, saved employee order</span>
      </div>
      {!any && (
        <p className="mb-2 text-[12px] text-muted-foreground">No evaluations match the current filters. Every employee is listed as Not evaluated.</p>
      )}
      <HBarChart
        items={rows.map((r) => ({
          id: r.employee.id,
          label: r.employee.name,
          sub: r.employee.jobPosition ? `${shiftLabel(r.employee.shift)} · ${r.employee.jobPosition}` : shiftLabel(r.employee.shift),
          value: r.score,
        }))}
      />
    </div>
  );
}
