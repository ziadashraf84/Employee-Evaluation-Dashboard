import { useState } from 'react';
import type { ScheduleHoliday } from '@workspace/api-client-react';
import { CalendarHeart, ChevronDown, Lock } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  ESTIMATE_NOTE, HIGHLIGHT_NOTE, KIND_META, STATUS_LABEL, holidayDateLabel, monthHolidays, type ActiveHoliday,
} from '@/lib/holidays';
import { monthLabel } from '@/lib/perf';

type Props = {
  month: string;
  year: string;
  holidays: ScheduleHoliday[];
  carryIn: ScheduleHoliday[];
  errors: Record<string, string>;
  editable: boolean;
  dirty: boolean;
  onChange: (id: string, patch: Partial<ScheduleHoliday>) => void;
  onGoPrevYear: () => void;
};

export function HolidayMarker({ code, className }: { code: string; className?: string }) {
  return <span className={cn('hol-marker', className)}>{code}</span>;
}

export function StatusTag({ status }: { status: ScheduleHoliday['status'] }) {
  return (
    <span className={cn('inline-flex items-center rounded-sm px-1.5 py-px text-[10.5px] font-semibold border', status === 'confirmed' ? 'hol-confirmed' : 'hol-estimated')}>
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Compact month legend used on screen and in print. */
export function HolidayLegend({ active, month }: { active: ActiveHoliday[]; month: string }) {
  if (!active.length) return <p className="text-xs text-muted-foreground print-legend" data-testid="text-no-holidays">No enabled holidays fall in {monthLabel(month)}.</p>;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs print-legend" data-testid="legend-holidays">
      {active.map((h) => (
        <span key={`${h.carryIn ? 'c' : 'a'}-${h.id}`} className="flex items-center gap-1.5" data-testid={`legend-holiday-${h.id}`}>
          <HolidayMarker code={KIND_META[h.kind].code} />
          <b>{h.name}</b>
          <span className="num text-muted-foreground">{holidayDateLabel(h)}</span>
          <StatusTag status={h.status} />
          {h.carryIn && <span className="text-muted-foreground">({h.startDate.slice(0, 4)} calendar)</span>}
        </span>
      ))}
      <span className="text-muted-foreground">· Highlight only, assignments unchanged</span>
    </div>
  );
}

export function HolidayPanel({ month, year, holidays, carryIn, errors, editable, dirty, onChange, onGoPrevYear }: Props) {
  const [open, setOpen] = useState(false);
  const rows = [...holidays].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
  const active = monthHolidays({ month, holidays, carryInHolidays: carryIn });
  const errCount = Object.keys(errors).length;
  const carry = carryIn.filter((h) => h.enabled);

  return (
    <section className="no-print rounded-lg border bg-card" data-testid="panel-holidays">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex flex-wrap items-center gap-2 px-3 py-2 text-left" data-testid="button-toggle-holidays">
        <CalendarHeart className="size-4 text-primary" />
        <span className="font-display font-semibold">Holidays {year}</span>
        <span className="text-xs text-muted-foreground">{active.length ? `${active.length} in ${monthLabel(month)}` : `None in ${monthLabel(month)}`}</span>
        {dirty && <span className="text-[11px] font-semibold text-accent-foreground bg-accent rounded px-1.5" data-testid="status-holidays-unsaved">Unsaved calendar edits</span>}
        {errCount > 0 && <span className="text-[11px] font-semibold text-destructive" data-testid="status-holidays-invalid">{errCount} to fix</span>}
        {!editable && <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Lock className="size-3" /> View only</span>}
        <ChevronDown className={cn('size-4 ms-auto transition-transform', open && 'rotate-180')} />
      </button>
      <div className="px-3 pb-2"><HolidayLegend active={active} month={month} /></div>
      {open && (
        <div className="border-t px-3 py-3 space-y-3">
          <p className="text-[12px] text-muted-foreground">
            {HIGHLIGHT_NOTE} The calendar is shared by every month of {year} and is saved with <b>Save schedule</b>. {ESTIMATE_NOTE}{' '}
            National Day and Founding Day are fixed dates (<a className="text-primary underline" href={KIND_META['national-day'].source} target="_blank" rel="noreferrer">National Day</a>, <a className="text-primary underline" href={KIND_META['founding-day'].source} target="_blank" rel="noreferrer">Founding Day</a>). Defaults are single dates; extend a range only for the days your team marks.
          </p>
          <div className="overflow-x-auto">
            <table className="sheet-table w-full min-w-[760px] border-collapse text-[12.5px]" data-testid="table-holidays">
              <thead>
                <tr className="bg-secondary text-[11px]">
                  <th className="px-2 py-1.5 w-12">Code</th>
                  <th className="px-2 text-left">Name</th>
                  <th className="px-2 w-36">Start</th>
                  <th className="px-2 w-36">End</th>
                  <th className="px-2 w-44">Status</th>
                  <th className="px-2 w-20">Highlight</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((h) => (
                  <tr key={h.id} className={cn(!h.enabled && 'opacity-60')} data-testid={`row-holiday-${h.id}`}>
                    <td className="text-center px-1"><HolidayMarker code={KIND_META[h.kind].code} /></td>
                    <td className="px-2 py-1">
                      {editable
                        ? <Input value={h.name} maxLength={120} onChange={(e) => onChange(h.id, { name: e.target.value })} aria-label={`${KIND_META[h.kind].label} name`} className={cn('h-8', errors[h.id] && 'border-destructive')} data-testid={`input-holiday-name-${h.id}`} />
                        : <span className="font-medium">{h.name}</span>}
                      <span className="block text-[10.5px] text-muted-foreground">{KIND_META[h.kind].label}</span>
                      {errors[h.id] && <span className="block text-[11px] text-destructive" data-testid={`error-holiday-${h.id}`}>{errors[h.id]}</span>}
                    </td>
                    <td className="px-2">
                      {editable
                        ? <Input type="date" value={h.startDate} min={`${year}-01-01`} max={`${year}-12-31`} onChange={(e) => e.target.value && onChange(h.id, { startDate: e.target.value, ...(h.endDate < e.target.value ? { endDate: e.target.value } : {}) })} aria-label={`${h.name} start date`} className="num h-8" data-testid={`input-holiday-start-${h.id}`} />
                        : <span className="num">{h.startDate}</span>}
                    </td>
                    <td className="px-2">
                      {editable
                        ? <Input type="date" value={h.endDate} min={h.startDate} onChange={(e) => e.target.value && onChange(h.id, { endDate: e.target.value })} aria-label={`${h.name} end date`} className="num h-8" data-testid={`input-holiday-end-${h.id}`} />
                        : <span className="num">{h.endDate}</span>}
                    </td>
                    <td className="px-2 text-center">
                      {editable ? (
                        <div className="inline-flex rounded-md border p-0.5" role="group" aria-label={`${h.name} status`}>
                          {(['estimated', 'confirmed'] as const).map((s) => (
                            <button key={s} type="button" aria-pressed={h.status === s} onClick={() => onChange(h.id, { status: s })} className={cn('rounded px-2 py-1 text-[11px] font-medium', h.status === s ? (s === 'confirmed' ? 'hol-confirmed' : 'hol-estimated') : 'text-muted-foreground hover:bg-muted')} data-testid={`button-holiday-status-${s}-${h.id}`}>
                              {s === 'estimated' ? 'Estimate' : 'Confirmed'}
                            </button>
                          ))}
                        </div>
                      ) : <StatusTag status={h.status} />}
                    </td>
                    <td className="text-center">
                      {editable
                        ? <Switch checked={h.enabled} onCheckedChange={(v) => onChange(h.id, { enabled: v })} aria-label={`Highlight ${h.name}`} data-testid={`switch-holiday-${h.id}`} />
                        : <span className="text-[11px]">{h.enabled ? 'On' : 'Off'}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {carry.length > 0 && (
            <div className="rounded-md border border-dashed bg-muted/40 px-3 py-2 text-[12px]" data-testid="panel-carry-in">
              <p className="font-semibold flex items-center gap-1.5"><Lock className="size-3.5" /> Continuing from the previous year (read only)</p>
              <ul className="mt-1 space-y-0.5">
                {carry.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-2"><HolidayMarker code={KIND_META[h.kind].code} /> <b>{h.name}</b> <span className="num">{holidayDateLabel(h)}</span> <StatusTag status={h.status} /> <span className="text-muted-foreground">Owned by the {h.startDate.slice(0, 4)} calendar</span></li>
                ))}
              </ul>
              {editable && <button type="button" onClick={onGoPrevYear} className="mt-1 text-primary underline text-[12px]" data-testid="button-go-prev-year">Edit in December {Number(year) - 1}</button>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
