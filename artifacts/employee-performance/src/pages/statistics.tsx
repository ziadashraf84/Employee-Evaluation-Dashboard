import { requestPrint } from '@/lib/analytics';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { usePermissions } from '@/hooks/use-access';
import { useGetStatistics, getGetStatisticsQueryKey } from '@workspace/api-client-react';
import { Archive, ArrowLeft, BarChart3, CalendarRange, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorPanel, TableSkeleton } from '@/components/states';
import { HBarChart } from '@/components/hbar-chart';
import { nextStatisticsRefresh, statisticsRangeStart } from '@/lib/statistics-period';
import { allowedGroup, fmt, groupQs, monthLabel, parseGroup, riyadhToday } from '@/lib/perf';
import { cn } from '@/lib/utils';

type Range = '6' | '12' | 'all';
const RANGES: { key: Range; label: string }[] = [
  { key: '6', label: 'Last 6 months' },
  { key: '12', label: 'Last 12 months' },
  { key: 'all', label: 'All months' },
];

function Card({ label, value, sub, id }: { label: string; value: string; sub?: string; id: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="num text-2xl font-semibold mt-0.5" data-testid={`stat-${id}`}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

export default function StatisticsPage() {
  const [range, setRange] = useState<Range>('12');
  const canSup = usePermissions().viewSupervisorEvaluations;
  const qGroup = parseGroup(new URLSearchParams(useSearch()).get('group'));
  const [groupRaw, setGroup] = useState(qGroup);
  useEffect(() => { setGroup(qGroup); }, [qGroup]);
  const group = allowedGroup(groupRaw, canSup);
  const sup = group === 'supervisors';
  const reportPath = sup ? '/supervisors' : '/report';
  const params = { range, group };
  const stats = useGetStatistics(params, { query: {
    queryKey: getGetStatisticsQueryKey(params),
    refetchInterval: () => nextStatisticsRefresh(),
  } });
  const all = useMemo(() => [...(stats.data ?? [])].sort((a, b) => b.month.localeCompare(a.month)), [stats.data]);
  const list = range === 'all' ? all : all.filter(s => s.month >= statisticsRangeStart(riyadhToday(), range));
  const [selected, setSelected] = useState<string | null>(null);
  const sel = list.find((s) => s.month === selected) ?? list[0] ?? null;
  const prevOf = (month: string) => all[all.findIndex((s) => s.month === month) + 1];

  const best = list.length ? list.reduce((a, b) => (b.averageScore > a.averageScore ? b : a)) : null;
  const latest = list[0] ?? null;
  const latestPrev = latest ? prevOf(latest.month) : undefined;
  const periodAvg = list.length ? list.reduce((s, x) => s + x.averageScore, 0) / list.length : null;
  const rangeLabel = list.length ? `${monthLabel(list[list.length - 1].month)} to ${monthLabel(list[0].month)}` : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={reportPath} className="no-print inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground" data-testid="link-back-report">
            <ArrowLeft className="size-3.5" /> Monthly report
          </Link>
          <h1 className="font-display text-2xl md:text-3xl font-bold">{sup ? 'Supervisor statistics' : 'Previous months statistics'}</h1>
          <p className="text-sm text-muted-foreground">Completed calendar months with recorded evaluations only. {rangeLabel}</p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          {canSup && (
            <div className="flex rounded-md border bg-card p-0.5" role="group" aria-label="Evaluation group">
              {(['employees', 'supervisors'] as const).map((g) => (
                <button key={g} type="button" onClick={() => setGroup(g)} aria-pressed={group === g} data-testid={`button-group-${g}`}
                  className={cn('rounded px-3 py-1.5 text-sm transition-all', group === g ? 'bg-[hsl(var(--sidebar))] text-[hsl(var(--sidebar-foreground))] shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                  {g === 'employees' ? 'Employees' : 'Supervisors'}
                </button>
              ))}
            </div>
          )}
          <div className="flex rounded-md border bg-card p-0.5">
            {RANGES.map((r) => (
              <button
                key={r.key}
                onClick={() => setRange(r.key)}
                data-testid={`button-range-${r.key}`}
                className={cn('rounded px-3 py-1.5 text-sm transition-all', range === r.key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
              >{r.label}</button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={() => requestPrint('statistics')} disabled={!list.length} data-testid="button-print-statistics">
            <Printer className="size-4" /> Print
          </Button>
        </div>
      </div>
      <div className="print-only text-[9px]">Printed: {riyadhToday()} · Average score = mean of each employee's monthly score</div>

      {stats.isError ? (
        <ErrorPanel error={stats.error} onRetry={() => stats.refetch()} />
      ) : stats.isLoading ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[78px]" />)}</div>
          <TableSkeleton rows={6} />
        </>
      ) : list.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-12 text-center" data-testid="status-empty">
          <CalendarRange className="size-9 mx-auto text-primary" />
          <div className="font-display text-lg font-semibold mt-2">No completed months yet</div>
          <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
            Statistics appear once a calendar month with recorded evaluations has ended. The current month stays on the <Link href={reportPath} className="text-primary underline" data-testid="link-empty-report">monthly report</Link> until then.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 avoid-break">
            <Card id="latest" label={`Latest month · ${monthLabel(latest!.month)}`} value={`${fmt(latest!.averageScore)}%`}
              sub={latestPrev ? `${latest!.averageScore - latestPrev.averageScore >= 0 ? '+' : ''}${fmt(latest!.averageScore - latestPrev.averageScore)} pts vs ${monthLabel(latestPrev.month)}` : 'No earlier month to compare'} />
            <Card id="best" label="Best month in range" value={`${fmt(best!.averageScore)}%`} sub={monthLabel(best!.month)} />
            <Card id="period-average" label="Range average" value={`${fmt(periodAvg)}%`} sub={`${list.length} ${list.length === 1 ? 'month' : 'months'}`} />
            <Card id="evaluations" label="Evaluations in range" value={String(list.reduce((s, x) => s + x.evaluations, 0))} sub={`${list.reduce((s, x) => s + x.tasks, 0)} tasks · ${list.reduce((s, x) => s + x.tickets, 0)} tickets`} />
          </div>

          <div className="rounded-lg border bg-card p-4 print-flat" data-testid="chart-statistics">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h2 className="font-display font-semibold">Average score by month (%)</h2>
              <span className="text-[11px] text-muted-foreground">Newest first, axis 0 to 100</span>
            </div>
            <HBarChart items={list.map((s) => ({ id: s.month, label: monthLabel(s.month), sub: `${s.evaluatedEmployees} ${sup ? 'supervisors' : 'employees'} · ${s.evaluations} evaluations`, value: s.averageScore }))} />
          </div>

          <div className="rounded-lg border bg-card print-flat">
            <table className="print-table sheet-table text-[13px]" data-testid="table-statistics">
              <colgroup>
                <col style={{ width: '20%' }} /><col style={{ width: '12%' }} /><col style={{ width: '12%' }} />
                <col style={{ width: '12%' }} /><col style={{ width: '11%' }} /><col style={{ width: '11%' }} /><col style={{ width: '22%' }} />
              </colgroup>
              <thead>
                <tr className="bg-[hsl(210_52%_17%)] text-[hsl(40_30%_94%)] text-[11.5px]">
                  <th className="py-2 text-left">Month</th><th>Average score %</th><th>Change (pts)</th>
                  <th>{sup ? 'Supervisors evaluated' : 'Employees evaluated'}</th><th>Evaluations</th><th>Tasks / tickets</th><th className="no-print">Open</th>
                </tr>
              </thead>
              <tbody>
                {list.map((s) => {
                  const p = prevOf(s.month);
                  const d = p ? s.averageScore - p.averageScore : null;
                  return (
                    <tr key={s.month} onClick={() => setSelected(s.month)} className={cn('cursor-pointer', sel?.month === s.month && 'bg-accent/60')} data-testid={`row-month-${s.month}`}>
                      <td className="font-medium">{monthLabel(s.month)} <span className="num text-[11px] text-muted-foreground">{s.month}</span></td>
                      <td className="c num font-semibold text-primary">{fmt(s.averageScore)}</td>
                      <td className={cn('c num', d != null && (d >= 0 ? 'text-[hsl(158_60%_28%)]' : 'text-destructive'))}>{d == null ? '—' : `${d >= 0 ? '+' : ''}${fmt(d)}`}</td>
                      <td className="c num">{s.evaluatedEmployees}</td>
                      <td className="c num">{s.evaluations}</td>
                      <td className="c num">{s.tasks} / {s.tickets}</td>
                      <td className="c no-print whitespace-nowrap">
                        <Link href={`${reportPath}?month=${s.month}`} className="inline-flex items-center gap-1 text-[12px] text-primary hover:underline me-3" data-testid={`link-report-${s.month}`}><BarChart3 className="size-3.5" /> Report</Link>
                        <Link href={`/history?${groupQs(s.month, group)}`} className="inline-flex items-center gap-1 text-[12px] text-primary hover:underline" data-testid={`link-archive-${s.month}`}><Archive className="size-3.5" /> Archive</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {sel && (
            <div className="no-print flex flex-wrap items-center gap-2 rounded-md border bg-secondary px-3 py-2 text-sm" data-testid="text-selected-month">
              Selected: <b>{monthLabel(sel.month)}</b>
              <Link href={`${reportPath}?month=${sel.month}`} className="ms-auto text-primary underline" data-testid="link-selected-report">Open monthly report</Link>
              <Link href={`/history?${groupQs(sel.month, group)}`} className="text-primary underline" data-testid="link-selected-archive">Open archive</Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}
