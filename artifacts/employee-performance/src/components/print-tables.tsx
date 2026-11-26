import type { Employee, Evaluation } from '@workspace/api-client-react';
import { CRITERIA, fmt, shiftLabel, totals, type Row } from '@/lib/perf';

/** Print-only monthly report table: fixed widths, wrapping, repeating header. */
export function PrintReportTable({ rows, evaluations }: { rows: Row[]; evaluations: Evaluation[] }) {
  const t = totals(rows, evaluations);
  return (
    <table className="print-only print-table" data-testid="print-table-report">
      <colgroup>
        <col style={{ width: '3%' }} />
        <col style={{ width: '17%' }} />
        <col style={{ width: '6%' }} />
        <col style={{ width: '4.5%' }} />
        <col style={{ width: '5.5%' }} />
        <col style={{ width: '5.5%' }} />
        {CRITERIA.map((c) => <col key={c.key} style={{ width: '6.5%' }} />)}
        <col style={{ width: '6.5%' }} />
      </colgroup>
      <thead>
        <tr>
          <th>#</th><th>Employee</th><th>Shift</th><th>Days</th><th>Tasks (total)</th><th>Tickets (total)</th>
          {CRITERIA.map((c) => <th key={c.key}>{c.short} (avg /5)</th>)}
          <th>Overall %</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.employee.id}>
            <td className="c">{i + 1}</td>
            <td>{r.employee.name}</td>
            <td className="c">{shiftLabel(r.employee.shift)}</td>
            <td className="c">{r.days}</td>
            <td className="c">{r.tasks ?? '—'}</td>
            <td className="c">{r.tickets ?? '—'}</td>
            {CRITERIA.map((c) => <td key={c.key} className="c">{fmt(r.criteria[c.key])}</td>)}
            <td className="c"><b>{r.score == null ? 'Not evaluated' : fmt(r.score)}</b></td>
          </tr>
        ))}
        <tr>
          <td /><td><b>Total / average</b></td><td className="c">{t.evaluated}/{t.employees}</td><td className="c">{t.entries}</td>
          <td className="c">{t.tasks ?? '—'}</td><td className="c">{t.tickets ?? '—'}</td>
          {CRITERIA.map((c) => <td key={c.key} className="c">{fmt(t.criteria[c.key])}</td>)}
          <td className="c"><b>{fmt(t.score)}</b></td>
        </tr>
      </tbody>
    </table>
  );
}

/** Print-only daily evaluation records for the archive. */
export function PrintEvaluationsTable({ evaluations, empById }: { evaluations: Evaluation[]; empById: Map<number, Employee> }) {
  return (
    <table className="print-only print-table">
      <colgroup>
        <col style={{ width: '17%' }} />
        <col style={{ width: '6%' }} />
        <col style={{ width: '5%' }} />
        <col style={{ width: '5%' }} />
        {CRITERIA.map((c) => <col key={c.key} style={{ width: '6%' }} />)}
        <col style={{ width: '6%' }} />
        <col style={{ width: '13%' }} />
      </colgroup>
      <thead>
        <tr>
          <th>Employee</th><th>Shift</th><th>Tasks</th><th>Tickets</th>
          {CRITERIA.map((c) => <th key={c.key}>{c.short}</th>)}
          <th>Score %</th><th>Last updated</th>
        </tr>
      </thead>
      <tbody>
        {evaluations.map((e) => {
          const emp = empById.get(e.employeeId);
          return (
            <tr key={e.id}>
              <td>{emp?.name ?? `Employee ${e.employeeId}`}</td>
              <td className="c">{emp ? shiftLabel(emp.shift) : '—'}</td>
              <td className="c">{e.tasks}</td>
              <td className="c">{e.tickets}</td>
              {CRITERIA.map((c) => <td key={c.key} className="c">{e[c.key]}</td>)}
              <td className="c"><b>{fmt(e.score)}</b></td>
              <td className="c">{dateTimeSafe(e.updatedAt)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function dateTimeSafe(iso: string) {
  try {
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh' }).format(new Date(iso));
  } catch {
    return iso;
  }
}
