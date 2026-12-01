import { requestPrint } from '@/lib/analytics';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { useGetReport, getGetReportQueryKey } from '@workspace/api-client-react';
import { Lock, Pencil, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FiltersBar } from '@/components/filters-bar';
import { ShiftBadge } from '@/components/shift-badge';
import { ErrorPanel, TableSkeleton } from '@/components/states';
import { PrintEvaluationsTable } from '@/components/print-tables';
import { REFETCH_MS } from '@/hooks/use-perf';
import { usePermissions } from '@/hooks/use-access';
import { HistoricalNotice } from '@/pages/report';
import {
  allowedGroup, byOrder, CRITERIA, groupQs, isLeader, parseGroup, dateTimeLabel, evaluationKey, fmt, isMonth, matchSearch, monthLabel, riyadhToday,
  SHIFT_FILTER_LABEL, type ShiftFilter,
} from '@/lib/perf';

export default function HistoryPage() {
  const permissions = usePermissions();
  const qs = new URLSearchParams(useSearch());
  const qMonth = qs.get('month');
  const [month, setMonth] = useState(() => (isMonth(qMonth) ? qMonth : riyadhToday().slice(0, 7)));
  useEffect(() => { if (isMonth(qMonth)) setMonth(qMonth); }, [qMonth]);
  const canSup = permissions.viewSupervisorEvaluations;
  const qGroup = parseGroup(qs.get('group'));
  const [groupRaw, setGroup] = useState(qGroup);
  useEffect(() => { setGroup(qGroup); }, [qGroup]);
  // Never request supervisor data without permission, even from a deep link.
  const group = allowedGroup(groupRaw, canSup);
  const sup = group === 'supervisors';
  const [shift, setShift] = useState<ShiftFilter>('all');
  const [search, setSearch] = useState('');
  const params = { month, shift, includeArchived: 'true' as const, group };
  const report = useGetReport(params, { query: { queryKey: getGetReportQueryKey(params), refetchInterval: REFETCH_MS } });

  const empById = useMemo(() => new Map((report.data?.employees ?? []).map((e) => [e.id, e])), [report.data]);
  const evs = useMemo(() => (report.data?.evaluations ?? [])
    .filter((e) => empById.has(e.employeeId) && matchSearch(empById.get(e.employeeId)!.name, search))
    .sort((a, b) => byOrder(empById.get(a.employeeId)!, empById.get(b.employeeId)!)), [report.data, empById, search]);

  const scope = `${monthLabel(month)} · ${SHIFT_FILTER_LABEL[shift]}${search ? ` · Search: ${search}` : ''}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl md:text-3xl font-bold" data-testid="text-archive-title">{sup ? 'Supervisor evaluation archive' : 'Evaluation archive'}</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-[hsl(var(--sidebar-primary))] bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-accent-foreground" data-testid="status-read-only">
              <Lock className="size-3" /> Read-only
            </span>
          </div>
          <p className="text-sm text-muted-foreground no-print">View and print saved monthly evaluations, including archived employees. Authorized users can edit current and previous months from the monthly report.</p>
          <p className="text-sm text-muted-foreground" data-testid="text-archive-scope">{scope}</p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
        {permissions.writeEvaluations && month <= (report.data?.currentMonth ?? riyadhToday().slice(0, 7)) && (
          <Button asChild variant="outline" size="sm">
            <Link href={sup ? `/supervisors?month=${month}` : `/report?month=${month}`} data-testid="button-edit-archive-month"><Pencil className="size-4" /> Edit evaluations</Link>
          </Button>
        )}
        <Button variant="outline" size="sm" className="no-print" onClick={() => requestPrint('archive')} disabled={!report.data || evs.length === 0} data-testid="button-print-archive">
          <Printer className="size-4" /> Print selection
        </Button>
        </div>
      </div>
      {canSup && (
        <div className="no-print inline-flex rounded-md border bg-card p-0.5" role="group" aria-label="Evaluation group">
          {(['employees', 'supervisors'] as const).map((g) => (
            <button key={g} type="button" onClick={() => setGroup(g)} aria-pressed={group === g} data-testid={`button-group-${g}`}
              className={`rounded px-3 py-1.5 text-sm transition-colors ${group === g ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {g === 'employees' ? 'Employees' : 'Supervisors'}
            </button>
          ))}
        </div>
      )}
      <HistoricalNotice text={report.data?.month === month ? report.data.historicalNotice : null} />
      <FiltersBar month={month} onMonth={setMonth} shift={shift} onShift={setShift} search={search} onSearch={setSearch} />
      <div className="print-only text-[9px]">Printed: {riyadhToday()} · Read-only {sup ? 'supervisor ' : ''}archive</div>

      {report.isError ? (
        <ErrorPanel error={report.error} onRetry={() => report.refetch()} />
      ) : report.isLoading ? (
        <TableSkeleton />
      ) : evs.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-10 text-center" data-testid="status-empty">
          <div className="font-display font-semibold">No evaluations in this month</div>
          <p className="text-sm text-muted-foreground mt-1">Choose another month, or open the monthly report to record evaluations if you have permission.</p>
        </div>
      ) : (
        <section className="rounded-lg border bg-card rise print-flat" data-testid={`group-month-${month}`}>
          <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 border-b bg-secondary/60">
            <h2 className="font-display font-semibold">{monthLabel(month)}</h2>
            <span className="num text-[12px] text-muted-foreground">{evs.length} {evs.length === 1 ? 'evaluation' : 'evaluations'} · average {fmt(evs.reduce((s, e) => s + e.score, 0) / evs.length)}%</span>
          </header>
          <div className="overflow-x-auto no-print">
            <table className="sheet-table w-full min-w-[1080px] border-collapse text-[13px]">
              <thead>
                <tr className="text-[11px] text-muted-foreground bg-muted/50">
                  <th className="px-3 py-1.5 text-left">{sup ? 'Supervisor' : 'Employee'}</th>
                  <th className="px-2">Shift</th>
                  <th className="px-2">Tasks</th>
                  <th className="px-2">Tickets</th>
                  {CRITERIA.map((c) => <th key={c.key} className="px-1.5">{c.short}</th>)}
                  <th className="px-2">Overall %</th>
                  <th className="px-2">Last updated</th>
                </tr>
              </thead>
              <tbody>
                {evs.map((e) => {
                  const emp = empById.get(e.employeeId)!;
                  return (
                    <tr key={evaluationKey(e)} data-testid={`row-evaluation-${e.employeeId}`}>
                      <td className={`px-3 py-1.5 leading-tight ${isLeader(emp) ? 'font-bold' : 'font-medium'}`}>{emp.name}{emp.jobPosition && <span className={`block text-[11px] ${isLeader(emp) ? 'font-bold' : 'font-normal text-muted-foreground'}`}>{emp.jobPosition}</span>}</td>
                      <td className="text-center"><ShiftBadge shift={emp.shift} /></td>
                      <td className="num text-center">{e.tasks}</td>
                      <td className="num text-center">{e.tickets}</td>
                      {CRITERIA.map((c) => <td key={c.key} className="num text-center">{fmt(e[c.key])}</td>)}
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
      )}
    </div>
  );
}
