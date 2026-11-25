import type { Evaluation } from '@workspace/api-client-react';
import { CRITERIA, fmt, totals, type Row } from '@/lib/perf';
import { cn } from '@/lib/utils';
import { ShiftBadge } from './shift-badge';

function scoreTone(s: number | null) {
  if (s == null) return 'text-muted-foreground';
  if (s >= 85) return 'bg-[hsl(158_45%_90%)] text-[hsl(158_60%_22%)]';
  if (s < 60) return 'bg-[hsl(4_70%_94%)] text-[hsl(4_60%_38%)]';
  return 'text-primary';
}

export function ReportTable({ rows, evaluations, onPick }: { rows: Row[]; evaluations: Evaluation[]; onPick?: (id: number) => void }) {
  const t = totals(rows, evaluations);
  const dash = <span className="text-muted-foreground/70">—</span>;
  return (
    <div className="rounded-lg border bg-card print-flat">
      <div className="overflow-x-auto">
        <table className="sheet-table w-full min-w-[1180px] border-collapse text-[13px]" data-testid="table-report">
          <thead>
            <tr className="bg-[hsl(210_52%_17%)] text-[hsl(40_30%_94%)] text-[11.5px]">
              <th className="px-2 py-2 w-8">#</th>
              <th className="px-3 py-2 text-right min-w-[180px] sticky right-0 bg-[hsl(210_52%_17%)] z-10">الموظف</th>
              <th className="px-2 py-2">الوردية</th>
              <th className="px-2 py-2">أيام</th>
              <th className="px-2 py-2">المهام<div className="text-[9px] opacity-60 font-normal">مجموع</div></th>
              <th className="px-2 py-2">التذاكر<div className="text-[9px] opacity-60 font-normal">مجموع</div></th>
              {CRITERIA.map((c) => (
                <th key={c.key} className="px-1.5 py-2 leading-tight">{c.short}<div className="text-[9px] opacity-60 font-normal">متوسط /5</div></th>
              ))}
              <th className="px-2 py-2 bg-[hsl(204_70%_40%)]">الأداء العام<div className="text-[9px] opacity-80 font-normal">%</div></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                key={r.employee.id}
                className={cn('rise', onPick && 'cursor-pointer')}
                style={{ animationDelay: `${Math.min(i, 20) * 18}ms` }}
                onClick={() => onPick?.(r.employee.id)}
                data-testid={`row-employee-${r.employee.id}`}
                title={onPick ? 'انقر لتعبئة نموذج تقييم اليوم لهذا الموظف' : undefined}
              >
                <td className="num text-center text-muted-foreground px-2">{i + 1}</td>
                <td className="px-3 py-1.5 font-medium sticky right-0 bg-card z-[1]">{r.employee.name}</td>
                <td className="text-center px-1"><ShiftBadge shift={r.employee.shift} /></td>
                <td className="num text-center">{r.days || dash}</td>
                <td className="num text-center">{r.tasks ?? dash}</td>
                <td className="num text-center">{r.tickets ?? dash}</td>
                {CRITERIA.map((c) => (
                  <td key={c.key} className="num text-center">{r.criteria[c.key] == null ? dash : fmt(r.criteria[c.key])}</td>
                ))}
                <td className={cn('num text-center font-semibold', scoreTone(r.score))} data-testid={`text-score-${r.employee.id}`}>
                  {r.score == null ? dash : fmt(r.score)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-secondary font-semibold text-[12.5px]">
              <td />
              <td className="px-3 py-2 sticky right-0 bg-secondary">الإجمالي / المتوسط</td>
              <td className="text-center num text-[11px]">{t.evaluated}/{t.employees}</td>
              <td className="num text-center">{t.entries}</td>
              <td className="num text-center">{t.tasks ?? '—'}</td>
              <td className="num text-center">{t.tickets ?? '—'}</td>
              {CRITERIA.map((c) => (
                <td key={c.key} className="num text-center">{fmt(t.criteria[c.key])}</td>
              ))}
              <td className="num text-center text-primary" data-testid="text-total-score">{fmt(t.score)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
