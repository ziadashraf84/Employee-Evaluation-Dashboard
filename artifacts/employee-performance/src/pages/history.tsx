import { requestPrint } from '@/lib/analytics';
import { useEffect, useMemo, useState } from 'react';
import { useSearch } from 'wouter';
import { useGetReport, getGetReportQueryKey, useGetReportDates, getGetReportDatesQueryKey, type Evaluation } from '@workspace/api-client-react';
import { Lock, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FiltersBar } from '@/components/filters-bar';
import { ShiftBadge } from '@/components/shift-badge';
import { ErrorPanel, TableSkeleton } from '@/components/states';
import { PrintEvaluationsTable } from '@/components/print-tables';
import { REFETCH_MS } from '@/hooks/use-perf';
import {
  byOrder, CRITERIA, dateLabel, dateTimeLabel, fmt, isMonth, matchSearch, monthLabel, riyadhToday,
  SHIFT_FILTER_LABEL, type ShiftFilter,
} from '@/lib/perf';

export default function HistoryPage() {
  const qs = new URLSearchParams(useSearch());
  const qMonth = qs.get('month');
  const qDate = qs.get('date');
  const [month, setMonth] = useState(() => (isMonth(qMonth) ? qMonth : riyadhToday().slice(0, 7)));
  const [day, setDay] = useState<string>(() => (qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : 'all'));
  useEffect(() => { if (isMonth(qMonth)) setMonth(qMonth); }, [qMonth]);
  const [shift, setShift] = useState<ShiftFilter>('all');
  const [search, setSearch] = useState('');
  const params = { month, shift, ...(day === 'all' ? {} : { date: day }) };
  const report = useGetReport(params, { query: { queryKey: getGetReportQueryKey(params), refetchInterval: REFETCH_MS } });
  const dateParams = { month, shift };
  const recordedDates = useGetReportDates(dateParams, { query: { queryKey: getGetReportDatesQueryKey(dateParams), refetchInterval: REFETCH_MS } });

  const changeMonth = (m: string) => { setMonth(m); setDay('all'); };
  const empById = useMemo(() => new Map((report.data?.employees ?? []).map((e) => [e.id, e])), [report.data]);
  const dates = recordedDates.data ?? [];
  const groups = useMemo(() => {
    const evs = (report.data?.evaluations ?? [])
      .filter((e) => empById.has(e.employeeId) && matchSearch(empById.get(e.employeeId)!.name, search))
      .filter((e) => day === 'all' || e.date === day)
      .sort((a, b) => b.date.localeCompare(a.date) || byOrder(empById.get(a.employeeId)!, empById.get(b.employeeId)!));
    const m = new Map<string, Evaluation[]>();
    evs.forEach((e) => m.set(e.date, [...(m.get(e.date) ?? []), e]));
    return [...m.entries()];
  }, [report.data, empById, search, day]);

  const scope = `${day === 'all' ? monthLabel(month) : dateLabel(day)} · ${SHIFT_FILTER_LABEL[shift]}${search ? ` · Search: ${search}` : ''}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl md:text-3xl font-bold">Evaluation archive</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-[hsl(var(--sidebar-primary))] bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-accent-foreground" data-testid="status-read-only">
              <Lock className="size-3" /> Read-only
            </span>
          </div>
          <p className="text-sm text-muted-foreground no-print">Past records are kept permanently for viewing and printing. Today's evaluation can be edited from the monthly report.</p>
          <p className="text-sm text-muted-foreground" data-testid="text-archive-scope">{scope}</p>
        </div>
        <Button variant="outline" size="sm" className="no-print" onClick={() => requestPrint('archive')} disabled={!report.data || groups.length === 0} data-testid="button-print-archive">
          <Printer className="size-4" /> Print selection
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[280px]">
          <FiltersBar month={month} onMonth={changeMonth} shift={shift} onShift={setShift} search={search} onSearch={setSearch} />
        </div>
        <label className="no-print flex items-center gap-2 rounded-lg border bg-card p-2 text-sm">
          <span className="text-muted-foreground px-1">Day</span>
          <select
            value={day}
            onChange={(e) => setDay(e.target.value)}
            className="num rounded-md border bg-background px-2 py-1.5 text-sm"
            data-testid="select-archive-day"
            aria-label="Filter by exact date"
          >
            <option value="all">All days</option>
            {day !== 'all' && !dates.includes(day) && <option value={day}>{day}</option>}
            {dates.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
      </div>
      <div className="print-only text-[9px]">Printed: {riyadhToday()} · Read-only archive</div>

      {report.isError || recordedDates.isError ? (
        <ErrorPanel error={report.error ?? recordedDates.error} onRetry={() => { report.refetch(); recordedDates.refetch(); }} />
      ) : report.isLoading ? (
        <TableSkeleton />
      ) : groups.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-10 text-center" data-testid="status-empty">
          <div className="font-display font-semibold">No evaluations in this period</div>
          <p className="text-sm text-muted-foreground mt-1">Record today's evaluation from the report page, or pick another month or day.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(([date, evs]) => (
            <section key={date} className="rounded-lg border bg-card rise print-flat" data-testid={`group-date-${date}`}>
              <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 border-b bg-secondary/60">
                <h2 className="font-display font-semibold">{dateLabel(date)}</h2>
                <span className="num text-[12px] text-muted-foreground">{date} · {evs.length} {evs.length === 1 ? 'evaluation' : 'evaluations'} · average {fmt(evs.reduce((s, e) => s + e.score, 0) / evs.length)}%</span>
              </header>
              <div className="overflow-x-auto no-print">
                <table className="sheet-table w-full min-w-[1080px] border-collapse text-[13px]">
                  <thead>
                    <tr className="text-[11px] text-muted-foreground bg-muted/50">
                      <th className="px-3 py-1.5 text-left">Employee</th>
                      <th className="px-2">Shift</th>
                      <th className="px-2">Tasks</th>
                      <th className="px-2">Tickets</th>
                      {CRITERIA.map((c) => <th key={c.key} className="px-1.5">{c.short}</th>)}
                      <th className="px-2">Score %</th>
                      <th className="px-2">Last updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evs.map((e) => {
                      const emp = empById.get(e.employeeId)!;
                      return (
                        <tr key={e.id} data-testid={`row-evaluation-${e.id}`}>
                          <td className="px-3 py-1.5 font-medium">{emp.name}</td>
                          <td className="text-center"><ShiftBadge shift={emp.shift} /></td>
                          <td className="num text-center">{e.tasks}</td>
                          <td className="num text-center">{e.tickets}</td>
                          {CRITERIA.map((c) => <td key={c.key} className="num text-center">{e[c.key]}</td>)}
                          <td className="num text-center font-semibold text-primary">{fmt(e.score)}</td>
                          <td className="text-center text-[11px] text-muted-foreground whitespace-nowrap px-2">{dateTimeLabel(e.updatedAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <PrintEvaluationsTable evaluations={evs} empById={empById} />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
