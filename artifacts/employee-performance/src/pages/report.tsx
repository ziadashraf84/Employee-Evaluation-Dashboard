import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { useGetReport, getGetReportQueryKey } from '@workspace/api-client-react';
import { Info } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { FiltersBar } from '@/components/filters-bar';
import { ReportChart } from '@/components/report-chart';
import { ReportTable } from '@/components/report-table';
import { EvaluationEntry } from '@/components/evaluation-entry';
import { ExportActions } from '@/components/export-actions';
import { ErrorPanel, TableSkeleton } from '@/components/states';
import { REFETCH_MS } from '@/hooks/use-perf';
import {
  buildCsv, buildRows, csvFileName, fmt, matchSearch, monthLabel, riyadhToday,
  SCORE_FORMULA, SHIFT_FILTER_LABEL, totals, type ShiftFilter,
} from '@/lib/perf';

function Stat({ label, value, sub, id }: { label: string; value: string; sub?: string; id: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="num text-2xl font-semibold mt-0.5" data-testid={`stat-${id}`}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground truncate">{sub}</div>}
    </div>
  );
}

export default function ReportPage() {
  const [month, setMonth] = useState(() => riyadhToday().slice(0, 7));
  const [shift, setShift] = useState<ShiftFilter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<number | null>(null);

  const params = { month, shift };
  const report = useGetReport(params, { query: { queryKey: getGetReportQueryKey(params), refetchInterval: REFETCH_MS } });
  const today = report.data?.today ?? riyadhToday();
  const todayParams = { date: today, month: today.slice(0, 7), shift: 'all' as const };
  const todayReport = useGetReport(todayParams, { query: { queryKey: getGetReportQueryKey(todayParams), refetchInterval: REFETCH_MS } });

  const evaluations = useMemo(() => report.data?.evaluations ?? [], [report.data]);
  const rows = useMemo(
    () => buildRows((report.data?.employees ?? []).filter((e) => matchSearch(e.name, search)), evaluations),
    [report.data, evaluations, search],
  );
  const t = totals(rows, evaluations);
  const period = `${monthLabel(month)} · ${SHIFT_FILTER_LABEL[shift]}${search ? ` · بحث: ${search}` : ''}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12px] text-muted-foreground no-print">التقرير الشهري</p>
          <h1 className="font-display text-2xl md:text-3xl font-bold" data-testid="text-title">
            تقرير الأداء <span className="text-primary">{monthLabel(month)}</span>
          </h1>
          <p className="text-sm text-muted-foreground" data-testid="text-period">{period}</p>
        </div>
        <ExportActions
          getCsv={() => buildCsv(rows, evaluations, { month, shift, search })}
          fileName={csvFileName(month, shift)}
          periodLabel={period}
          disabled={!report.data}
        />
      </div>

      <div className="print-only text-[10px] text-muted-foreground">تاريخ الطباعة: {today} · {SCORE_FORMULA}</div>

      <FiltersBar month={month} onMonth={setMonth} shift={shift} onShift={setShift} search={search} onSearch={setSearch} />

      <div className="grid gap-4 lg:grid-cols-[1fr_330px] items-start">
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
                <Stat id="score" label="متوسط الأداء العام" value={t.score == null ? '—' : `${fmt(t.score)}%`} sub="متوسط نسب الموظفين المقيَّمين" />
                <Stat id="evaluated" label="موظفون مقيَّمون" value={`${t.evaluated}/${t.employees}`} sub={`${t.entries} تقييم يومي`} />
                <Stat id="tasks" label="المهام / التذاكر" value={`${t.tasks ?? '—'} / ${t.tickets ?? '—'}`} sub="مجموع الشهر" />
                <Stat id="best" label="الأعلى أداءً" value={t.best ? `${fmt(t.best.score)}%` : '—'} sub={t.best?.employee.name ?? 'لا توجد تقييمات'} />
              </div>
              {rows.length === 0 ? (
                <div className="rounded-lg border border-dashed bg-card p-10 text-center" data-testid="status-empty">
                  <div className="font-display text-lg font-semibold">لا يوجد موظفون مطابقون</div>
                  <p className="text-sm text-muted-foreground mt-1">غيّر الوردية أو البحث، أو أضف موظفين من صفحة <Link href="/employees" className="text-primary underline" data-testid="link-empty-employees">الموظفون</Link>.</p>
                </div>
              ) : (
                <>
                  <ReportChart rows={rows} />
                  <ReportTable rows={rows} evaluations={evaluations} onPick={setSelected} />
                </>
              )}
              <div className="flex gap-2 text-[11.5px] text-muted-foreground rounded-md bg-card border px-3 py-2">
                <Info className="size-4 shrink-0 mt-0.5 text-primary" />
                <p>{SCORE_FORMULA}. في الجدول: المهام والتذاكر مجموع أيام الشهر، كل معيار متوسط أيام التقييم، والأداء العام متوسط النسب اليومية. الشرطة (—) تعني عدم وجود تقييم، وليست صفراً. صف الإجمالي: مجموع الأعداد ومتوسط قيم الموظفين المقيَّمين.</p>
              </div>
            </>
          )}
        </div>
        <EvaluationEntry
          employees={todayReport.data?.employees ?? report.data?.employees ?? []}
          today={today}
          todayEvaluations={todayReport.data?.evaluations ?? []}
          selectedId={selected}
          onSelect={setSelected}
        />
      </div>
    </div>
  );
}
