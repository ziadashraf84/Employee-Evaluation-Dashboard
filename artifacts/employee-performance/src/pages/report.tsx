import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { useGetReport, getGetReportQueryKey, useListEmployees, getListEmployeesQueryKey } from '@workspace/api-client-react';
import { Archive, Info, LineChart } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { FiltersBar } from '@/components/filters-bar';
import { ReportChart } from '@/components/report-chart';
import { ReportTable } from '@/components/report-table';
import { PrintReportTable } from '@/components/print-tables';
import { EvaluationEntry } from '@/components/evaluation-entry';
import { ExportActions } from '@/components/export-actions';
import { ErrorPanel, TableSkeleton } from '@/components/states';
import { REFETCH_MS } from '@/hooks/use-perf';
import { usePermissions } from '@/hooks/use-access';
import {
  buildCsv, buildRows, csvFileName, fmt, isMonth, matchSearch, monthLabel, riyadhToday,
  SCORE_FORMULA, SHIFT_FILTER_LABEL, sortEmployees, totals, type ShiftFilter,
} from '@/lib/perf';

function Stat({ label, value, sub, id }: { label: string; value: string; sub?: string; id: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="num text-2xl font-semibold mt-0.5" data-testid={`stat-${id}`}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground break-words">{sub}</div>}
    </div>
  );
}

export default function ReportPage() {
  const search_ = useSearch();
  const qMonth = new URLSearchParams(search_).get('month');
  const [month, setMonthRaw] = useState(() => (isMonth(qMonth) ? qMonth : riyadhToday().slice(0, 7)));
  const entryDirty = useRef(false);
  const setMonth = (m: string) => {
    if (m === month) return;
    if (entryDirty.current && !confirm('You have unsaved evaluation changes. Discard them and switch month?')) return;
    setMonthRaw(m);
  };
  useEffect(() => { if (isMonth(qMonth)) setMonthRaw(qMonth); }, [qMonth]);
  const [shift, setShift] = useState<ShiftFilter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const perms = usePermissions();
  const canWrite = perms.writeEvaluations;

  const params = { month, shift, includeArchived: 'false' as const };
  const report = useGetReport(params, { query: { queryKey: getGetReportQueryKey(params), refetchInterval: REFETCH_MS } });
  const today = report.data?.today ?? riyadhToday();
  const currentMonth = report.data?.currentMonth ?? riyadhToday().slice(0, 7);
  const entryParams = { month, shift: 'all' as const, includeArchived: 'false' as const };
  const entryReport = useGetReport(entryParams, { query: { queryKey: getGetReportQueryKey(entryParams), refetchInterval: REFETCH_MS, enabled: canWrite } });
  const active = useListEmployees({ query: { queryKey: getListEmployeesQueryKey(), refetchInterval: REFETCH_MS, enabled: canWrite } });
  const activeEmployees = useMemo(() => sortEmployees(active.data ?? []), [active.data]);
  const entryEmployees = useMemo(
    () => month < currentMonth ? sortEmployees(entryReport.data?.employees ?? []) : activeEmployees,
    [month, currentMonth, entryReport.data, activeEmployees],
  );

  const evaluations = useMemo(() => report.data?.evaluations ?? [], [report.data]);
  const rows = useMemo(
    () => buildRows((report.data?.employees ?? []).filter((e) => matchSearch(e.name, search)), evaluations),
    [report.data, evaluations, search],
  );
  const t = totals(rows);
  const period = `${monthLabel(month)} · ${SHIFT_FILTER_LABEL[shift]}${search ? ` · Search: ${search}` : ''}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12px] text-muted-foreground no-print">Monthly report</p>
          <h1 className="font-display text-2xl md:text-3xl font-bold" data-testid="text-title">
            Performance report <span className="text-primary">{monthLabel(month)}</span>
          </h1>
          <p className="text-sm text-muted-foreground" data-testid="text-period">{period}</p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          <Link
            href="/statistics"
            className="inline-flex items-center gap-2 rounded-md border-2 border-[hsl(var(--sidebar-primary))] bg-accent px-3.5 py-1.5 text-sm font-semibold text-accent-foreground transition-colors hover:bg-[hsl(var(--sidebar-primary))]"
            data-testid="link-previous-months-statistics"
          >
            <LineChart className="size-4" /> Previous months statistics
          </Link>
          <ExportActions
            getCsv={() => buildCsv(rows, { month, shift, search })}
            fileName={csvFileName(month, shift)}
            periodLabel={period}
            disabled={!report.data}
          />
        </div>
      </div>

      <div className="print-only text-[9px] text-muted-foreground">Printed: {today} · {SCORE_FORMULA}</div>

      <FiltersBar month={month} onMonth={setMonth} shift={shift} onShift={setShift} search={search} onSearch={setSearch} />

      <div className={`report-grid grid gap-4 items-start print-block ${canWrite ? 'lg:grid-cols-[minmax(0,1fr)_330px]' : ''}`}>
        <div className="space-y-4 min-w-0">
          {report.isError ? (
            <ErrorPanel error={report.error} onRetry={() => report.refetch()} />
          ) : report.isLoading ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[78px]" />)}</div>
              <Skeleton className="h-[340px]" />
              <TableSkeleton />
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 avoid-break">
                <Stat id="score" label="Average overall performance" value={t.score == null ? '—' : `${fmt(t.score)}%`} sub="Mean of evaluated employees" />
                <Stat id="evaluated" label="Employees evaluated" value={`${t.evaluated}/${t.employees}`} sub="One evaluation per employee" />
                <Stat id="tasks" label="Tasks / tickets" value={`${t.tasks ?? '—'} / ${t.tickets ?? '—'}`} sub="Monthly total" />
                <Stat id="best" label="Top performer" value={t.best ? `${fmt(t.best.score)}%` : '—'} sub={t.best?.employee.name ?? 'No evaluations'} />
              </div>
              {rows.length === 0 ? (
                <div className="rounded-lg border border-dashed bg-card p-10 text-center" data-testid="status-empty">
                  <div className="font-display text-lg font-semibold">No matching employees</div>
                  <p className="text-sm text-muted-foreground mt-1">Change the shift or search, or {perms.editEmployees ? 'add' : 'review'} employees on the <Link href="/employees" className="text-primary underline" data-testid="link-empty-employees">Employees</Link> page.</p>
                </div>
              ) : (
                <>
                  <ReportChart rows={rows} />
                  <ReportTable rows={rows} onPick={canWrite ? (id) => { if (id === selected || !entryEmployees.some((e) => e.id === id)) return; if (entryDirty.current && !confirm('You have unsaved evaluation changes. Discard them and switch employee?')) return; setSelected(id); } : undefined} />
                  <div className="print-break" />
                  <PrintReportTable rows={rows} />
                </>
              )}
              <div className="flex gap-2 text-[11.5px] text-muted-foreground rounded-md bg-card border px-3 py-2 avoid-break">
                <Info className="size-4 shrink-0 mt-0.5 text-primary" />
                <p>{SCORE_FORMULA}. Each employee has one evaluation per month; earlier records are shown as monthly totals for tasks and tickets and averages for each criterion. A dash (—) means not evaluated, not zero. The total row sums counts and averages evaluated employees.</p>
              </div>
              <Link href={`/history?month=${month}`} className="no-print inline-flex items-center gap-1.5 text-[12.5px] text-primary underline-offset-2 hover:underline" data-testid="link-month-archive">
                <Archive className="size-3.5" /> View the read-only archive for {monthLabel(month)}
              </Link>
            </>
          )}
        </div>
        {canWrite && <EvaluationEntry
          employees={entryEmployees}
          month={month}
          currentMonth={currentMonth}
          evaluations={entryReport.data?.month === month ? entryReport.data.evaluations : []}
          loading={active.isLoading || entryReport.isLoading || entryReport.data?.month !== month}
          selectedId={selected}
          onSelect={setSelected}
          onDirtyChange={(d) => { entryDirty.current = d; }}
        />}
      </div>
    </div>
  );
}
