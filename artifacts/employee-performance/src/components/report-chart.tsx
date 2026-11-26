import { shiftLabel, type Row } from '@/lib/perf';
import { HBarChart } from './hbar-chart';

export function ReportChart({ rows }: { rows: Row[] }) {
  const any = rows.some((r) => r.score != null);
  return (
    <div className="rounded-lg border bg-card p-4 print-flat" data-testid="chart-report">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h2 className="font-display font-semibold">Overall performance per employee (%)</h2>
        <span className="text-[11px] text-muted-foreground">Mean daily score for the period, axis 0 to 100, saved employee order</span>
      </div>
      {!any && (
        <p className="mb-2 text-[12px] text-muted-foreground">No evaluations match the current filters. Every employee is listed as Not evaluated.</p>
      )}
      <HBarChart
        items={rows.map((r) => ({
          id: r.employee.id,
          label: r.employee.name,
          sub: `${shiftLabel(r.employee.shift)} · ${r.days} ${r.days === 1 ? 'day' : 'days'}`,
          value: r.score,
        }))}
      />
    </div>
  );
}
