import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getMonthlySchedule, getGetMonthlyScheduleQueryKey, getListEmployeesQueryKey, useListEmployees, useGetMonthlySchedule, useSaveMonthlySchedule,
  type MonthlySchedule, type ScheduleEmployee, type ScheduleHoliday, type ScheduleShift,
} from '@workspace/api-client-react';
import { AlertTriangle, ChevronLeft, ChevronRight, Eraser, Lock, RotateCw, Save, Settings2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ExportActions } from '@/components/export-actions';
import { ErrorPanel, TableSkeleton } from '@/components/states';
import { usePermissions } from '@/hooks/use-access';
import { useToast } from '@/hooks/use-toast';
import { dateTimeLabel, errMsg, leadershipOf, monthLabel, riyadhToday, shiftMonth } from '@/lib/perf';
import {
  ASSIGN_META, SHIFT_KEYS, WEEKDAYS, assignmentFor, baseAssignment, buildScheduleCsv, crossesMidnight, hoursLabel,
  monthDays, normalize, reconcileRoster, shiftDuration, shiftHoursValid, shiftOf, type Assignment, type ShiftKey,
} from '@/lib/schedule';
import { cn } from '@/lib/utils';
import { trackEvent } from '@/lib/analytics';
import { HolidayLegend, HolidayMarker, HolidayPanel } from '@/components/holiday-panel';
import { dayMarker, dayTitle, holidaySig, holidaysOnDay, monthHolidays, validateHolidays, mergeHolidayRefresh, type ActiveHoliday } from '@/lib/holidays';
import { REFETCH_MS } from '@/hooks/use-perf';

type Brush = Assignment | 'reset';
type View = 'all' | ShiftKey;

const status = (e: unknown) => (typeof e === 'object' && e && 'status' in e ? Number((e as { status: unknown }).status) : undefined);
const sig = (s: MonthlySchedule | undefined) => (s ? JSON.stringify({ sh: s.shifts, e: s.employees.map(normalize), h: holidaySig(s.holidays) }) : '');
const yearOf = (m: string) => m.slice(0, 4);
/** Bring a newer shared annual calendar into a month copy, keeping its own hours and patterns. */
const withCalendar = (s: MonthlySchedule, src: Pick<MonthlySchedule, 'holidays' | 'holidayRevision'>): MonthlySchedule =>
  ({ ...s, holidays: src.holidays, holidayRevision: src.holidayRevision });

export default function SchedulePage() {
  const perms = usePermissions();
  const canEdit = perms.editSchedules;
  const { toast } = useToast();
  const qc = useQueryClient();
  const [month, setMonth] = useState(() => riyadhToday().slice(0, 7));
  const [drafts, setDrafts] = useState<Record<string, MonthlySchedule>>({});
  const [bases, setBases] = useState<Record<string, MonthlySchedule>>({});
  const [brush, setBrush] = useState<Brush>('vacation');
  const [view, setView] = useState<View>('all');
  const [pendingMonth, setPendingMonth] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    const previous = document.title;
    document.title = 'Monthly Schedule | Ashraf Mansour';
    return () => { document.title = previous; };
  }, []);

  const q = useGetMonthlySchedule({ month }, { query: { queryKey: getGetMonthlyScheduleQueryKey({ month }), refetchInterval: REFETCH_MS } });
  const emps = useListEmployees({ query: { queryKey: getListEmployeesQueryKey(), refetchInterval: REFETCH_MS } });
  const save = useSaveMonthlySchedule();
  const currentMonth = riyadhToday().slice(0, 7);
  const isLive = (m: string) => m >= currentMonth;
  const activeList = emps.data; // undefined while loading: never treated as an empty roster

  // initialize a month draft once; later responses only replace it when there is no unsaved work
  useEffect(() => {
    const d = q.data;
    if (!d || d.month !== month) return;
    const fresh = activeList && isLive(d.month) ? reconcileRoster(d, activeList) : d;
    setBases((pb) => {
      setDrafts((pd) => {
        const cur = pd[d.month];
        const prevBase = pb[d.month];
        if (!cur || !prevBase || sig(cur) === sig(prevBase)) return { ...pd, [d.month]: fresh };
        // Unsaved hours/patterns stay; adopt a newer annual calendar only if holidays were not edited here.
        const merged = mergeHolidayRefresh(cur, prevBase, d);
        return merged === cur ? pd : { ...pd, [d.month]: merged };
      });
      const prevBase = pb[d.month];
      if (prevBase && prevBase.revision === d.revision && prevBase.updatedAt === d.updatedAt && prevBase.holidayRevision === d.holidayRevision &&
          holidaySig(prevBase.carryInHolidays) === holidaySig(d.carryInHolidays)) return pb;
      return { ...pb, [d.month]: fresh };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, month]);

  // keep current/future months (bases and drafts) in sync with the active employee roster
  useEffect(() => {
    if (!activeList) return;
    const apply = (p: Record<string, MonthlySchedule>) => {
      let changed = false;
      const next: Record<string, MonthlySchedule> = {};
      for (const [m, s] of Object.entries(p)) {
        const r = m >= currentMonth ? reconcileRoster(s, activeList) : s;
        if (r !== s) changed = true;
        next[m] = r;
      }
      return changed ? next : p;
    };
    setBases(apply);
    setDrafts(apply);
  }, [activeList, currentMonth]);

  const draft = drafts[month];
  const base = bases[month];
  const dirty = !!draft && !!base && sig(draft) !== sig(base);
  const anyDirty = Object.keys(drafts).some((m) => bases[m] && sig(drafts[m]) !== sig(bases[m]));
  const locked = !canEdit || save.isPending || reloading;

  useEffect(() => {
    if (!anyDirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const c = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest('a');
      if (a && a.getAttribute('href') && !confirm('You have unsaved schedule changes. Leave this page and discard them?')) {
        e.preventDefault(); e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', h);
    document.addEventListener('click', c, true);
    return () => { window.removeEventListener('beforeunload', h); document.removeEventListener('click', c, true); };
  }, [anyDirty]);

  const days = useMemo(() => monthDays(month), [month]);
  const today = riyadhToday();
  const todayDay = today.slice(0, 7) === month ? Number(today.slice(8)) : 0;

  const update = (fn: (s: MonthlySchedule) => MonthlySchedule) => {
    if (locked || !draft) return;
    setDrafts((p) => ({ ...p, [month]: fn(p[month]) }));
  };
  const updateEmp = (id: number, fn: (e: ScheduleEmployee) => ScheduleEmployee) =>
    update((s) => ({ ...s, employees: s.employees.map((e) => (e.employeeId === id ? normalize(fn(e)) : e)) }));

  const paint = (e: ScheduleEmployee, day: number, dow: number) => {
    updateEmp(e.employeeId, (x) => {
      const rest = x.overrides.filter((o) => o.day !== day);
      if (brush === 'reset' || brush === baseAssignment(x, dow)) return { ...x, overrides: rest };
      return { ...x, overrides: [...rest, { day, assignment: brush }] };
    });
  };

  const missing = useMemo(() => {
    if (!draft || !emps.data || isLive(month)) return [];
    const have = new Set(draft.employees.map((e) => e.employeeId));
    return emps.data.filter((e) => !have.has(e.id));
  }, [draft, emps.data]);

  const addMissing = () => update((s) => ({
    ...s,
    employees: [...s.employees, ...missing.map((e) => ({ employeeId: e.id, name: e.name, jobPosition: e.jobPosition ?? '', defaultShift: e.shift, weeklyDaysOff: [], overrides: [] }))],
  }));

  const holErrors = useMemo(() => (draft ? validateHolidays(draft.holidays ?? [], yearOf(month)) : {}), [draft, month]);
  const holidaysOk = Object.keys(holErrors).length === 0;
  const holDirty = !!draft && !!base && holidaySig(draft.holidays) !== holidaySig(base.holidays);
  const activeHol = useMemo(() => (draft ? monthHolidays(draft) : []), [draft]);
  const setHoliday = (id: string, patch: Partial<ScheduleHoliday>) =>
    update((s) => ({ ...s, holidays: s.holidays.map((h) => (h.id === id ? { ...h, ...patch } : h)) }));
  const hoursOk = !!draft && draft.shifts.every(shiftHoursValid) && holidaysOk;

  const doSave = async () => {
    if (!draft || !hoursOk) return;
    const m = month;
    setSaveError(null);
    try {
      const saved = await save.mutateAsync({ month: m, data: { revision: draft.revision, shifts: draft.shifts, employees: draft.employees.map(normalize), holidays: draft.holidays, holidayRevision: draft.holidayRevision } });
      trackEvent('schedule_saved', { mode: draft.revision === 0 ? 'created' : 'updated' });
      const rec = activeList && m >= currentMonth ? reconcileRoster(saved, activeList) : saved;
      const y = yearOf(m);
      // Share the saved annual calendar with other months of the same year without touching their unsaved work.
      setBases((pb) => {
        setDrafts((pd) => {
          const next = { ...pd, [m]: rec };
          for (const [k, v] of Object.entries(pd)) {
            if (k === m || yearOf(k) !== y) continue;
            if (!pb[k] || holidaySig(v.holidays) === holidaySig(pb[k].holidays)) next[k] = withCalendar(v, saved);
          }
          return next;
        });
        const nb = { ...pb, [m]: rec };
        for (const [k, v] of Object.entries(pb)) if (k !== m && yearOf(k) === y) nb[k] = withCalendar(v, saved);
        return nb;
      });
      qc.setQueryData(getGetMonthlyScheduleQueryKey({ month: m }), saved);
      qc.invalidateQueries({ predicate: (q) => {
        const [k, p] = q.queryKey as [unknown, { month?: string } | undefined];
        return k === getGetMonthlyScheduleQueryKey()[0] && !!p?.month && p.month !== m &&
          (yearOf(p.month) === y || p.month === `${Number(y) + 1}-01`);
      } });
      toast({ title: 'Schedule saved', description: `${monthLabel(m)}, revision ${saved.revision}` });
    } catch (e) {
      if (status(e) === 409) setConflict(true);
      else setSaveError(errMsg(e));
    }
  };

  const reloadServer = async () => {
    setReloading(true);
    try {
      const fresh = await getMonthlySchedule({ month });
      qc.setQueryData(getGetMonthlyScheduleQueryKey({ month }), fresh);
      const rec = activeList && month >= currentMonth ? reconcileRoster(fresh, activeList) : fresh;
      setDrafts((p) => ({ ...p, [month]: rec }));
      setBases((p) => ({ ...p, [month]: rec }));
      setConflict(false); setSaveError(null);
    } catch (e) {
      toast({ title: 'Reload failed', description: errMsg(e), variant: 'destructive' });
    } finally { setReloading(false); }
  };

  const goMonth = (m: string) => {
    if (save.isPending) return;
    if (dirty) setPendingMonth(m);
    else { setMonth(m); setConflict(false); setSaveError(null); }
  };
  const confirmMonth = (discard: boolean) => {
    if (!pendingMonth) return;
    if (discard) setDrafts((p) => { const n = { ...p }; delete n[month]; return n; });
    if (discard) setBases((p) => { const n = { ...p }; delete n[month]; return n; });
    setMonth(pendingMonth); setPendingMonth(null); setConflict(false); setSaveError(null);
  };

  const groups = SHIFT_KEYS.filter((k) => view === 'all' || view === k);
  const editEmp = draft?.employees.find((e) => e.employeeId === editing);

  return (
    <div className="space-y-4 rise">
      <div className="no-print flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px]">
          <p className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground font-semibold">NOC shift roster</p>
          <h1 className="font-display text-2xl md:text-3xl font-bold" data-testid="text-schedule-title">Monthly Schedule</h1>
        </div>
        <div className="flex items-center rounded-md border bg-card">
          <Button variant="ghost" size="icon" onClick={() => goMonth(shiftMonth(month, -1))} disabled={save.isPending} aria-label="Previous month" data-testid="button-prev-month"><ChevronLeft className="size-4" /></Button>
          <input type="month" min="1900-01" max="2100-12" aria-label="Schedule month" value={month} onChange={(e) => e.target.value && goMonth(e.target.value)} disabled={save.isPending} className="num bg-transparent px-2 py-1.5 text-sm outline-none" data-testid="input-month" />
          <Button variant="ghost" size="icon" onClick={() => goMonth(shiftMonth(month, 1))} disabled={save.isPending} aria-label="Next month" data-testid="button-next-month"><ChevronRight className="size-4" /></Button>
        </div>
        <ExportActions
          getCsv={() => (draft ? buildScheduleCsv(draft) : '')}
          fileName={`ashraf-mansour-schedule-${month}.csv`}
          periodLabel={monthLabel(month)}
          disabled={!draft}
          docLabel="schedule"
          docTitle="Monthly staff schedule"
        />
      </div>

      {q.isError && !draft ? <ErrorPanel error={q.error} onRetry={() => q.refetch()} /> : !draft ? <TableSkeleton rows={10} /> : (
        <>
          <div className="no-print flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2">
            <StatusPill draft={draft} dirty={dirty} saving={save.isPending} />
            {!canEdit && <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="text-readonly"><Lock className="size-3.5" /> View only. Your role cannot edit schedules.</span>}
            {canEdit && (
              <div className="ms-auto flex flex-wrap gap-2">
                {missing.length > 0 && (
                  <Button variant="outline" size="sm" onClick={addMissing} disabled={locked} data-testid="button-add-missing">
                    <UserPlus className="size-4" /> Add {missing.length} new employee{missing.length > 1 ? 's' : ''}
                  </Button>
                )}
                <Button variant="outline" size="sm" disabled={!dirty || locked} onClick={() => { setDrafts((p) => ({ ...p, [month]: base })); }} data-testid="button-discard">Discard changes</Button>
                <Button size="sm" onClick={doSave} disabled={(!dirty && draft.revision > 0) || !hoursOk || save.isPending || conflict} data-testid="button-save">
                  <Save className="size-4" /> {save.isPending ? 'Saving...' : 'Save schedule'}
                </Button>
              </div>
            )}
          </div>

          {conflict && (
            <div className="no-print rounded-lg border border-destructive/50 bg-destructive/5 p-3 flex flex-wrap items-center gap-3" data-testid="status-conflict">
              <AlertTriangle className="size-5 text-destructive" />
              <div className="flex-1 text-sm"><b>Someone else saved this month or the {yearOf(month)} holiday calendar first.</b> Your changes are still here and were not saved. Reloading replaces them with the latest saved version.</div>
              <Button variant="destructive" size="sm" onClick={reloadServer} disabled={reloading} data-testid="button-reload-conflict"><RotateCw className="size-4" /> Reload latest and discard mine</Button>
            </div>
          )}
          {saveError && <div className="no-print rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-sm" data-testid="text-save-error">Save failed: {saveError}. Your changes are kept.</div>}

          <div className="grid gap-3 md:grid-cols-3 no-print">
            {SHIFT_KEYS.map((k) => {
              const sh = shiftOf(draft, k);
              const ok = shiftHoursValid(sh);
              const setT = (f: 'startTime' | 'endTime', v: string) =>
                update((s) => ({ ...s, shifts: s.shifts.map((x) => (x.key === k ? { ...x, [f]: v } : x)) as ScheduleShift[] }));
              return (
                <div key={k} className={cn('rounded-lg border bg-card p-3 border-l-4', `shift-edge-${k}`)} data-testid={`card-shift-${k}`}>
                  <div className="flex items-center gap-2">
                    <Code a={k} />
                    <span className="font-semibold">{ASSIGN_META[k].label}</span>
                    <span className="ms-auto num text-xs text-muted-foreground">{ok ? `${shiftDuration(sh)} h` : 'invalid'}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Input type="time" aria-label={`${k} shift start time`} value={sh.startTime} disabled={locked} onChange={(e) => setT('startTime', e.target.value)} className="num h-8" data-testid={`input-start-${k}`} />
                    <span className="text-muted-foreground text-xs">to</span>
                    <Input type="time" aria-label={`${k} shift end time`} value={sh.endTime} disabled={locked} onChange={(e) => setT('endTime', e.target.value)} className="num h-8" data-testid={`input-end-${k}`} />
                  </div>
                  <p className={cn('mt-1.5 text-[11.5px]', ok ? 'text-muted-foreground' : 'text-destructive font-medium')}>
                    {!ok ? 'Start and end must be valid and different.' : crossesMidnight(sh) ? 'Ends the next day.' : 'Same-day shift.'}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <div className="flex rounded-md border bg-card p-0.5" role="tablist">
              {(['all', ...SHIFT_KEYS] as View[]).map((v) => (
                <button key={v} onClick={() => setView(v)} className={cn('px-3 py-1.5 text-sm rounded font-medium', view === v ? 'bg-sidebar text-sidebar-foreground' : 'hover:bg-muted')} data-testid={`tab-view-${v}`}>
                  {v === 'all' ? 'All shifts' : ASSIGN_META[v].label.replace(' shift', '')}
                </button>
              ))}
            </div>
            {canEdit && (
              <div className="ms-auto flex flex-wrap items-center gap-1.5" data-testid="toolbar-brush">
                <span className="text-xs text-muted-foreground mr-1">Click cells to set:</span>
                {(Object.keys(ASSIGN_META) as Assignment[]).map((a) => (
                  <button key={a} onClick={() => setBrush(a)} disabled={locked} className={cn('flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs', brush === a ? 'ring-2 ring-foreground border-foreground' : 'bg-card')} data-testid={`button-brush-${a}`}>
                    <Code a={a} /> {ASSIGN_META[a].label.split(' ')[0]}
                  </button>
                ))}
                <button onClick={() => setBrush('reset')} disabled={locked} className={cn('flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs bg-card', brush === 'reset' && 'ring-2 ring-foreground border-foreground')} data-testid="button-brush-reset">
                  <Eraser className="size-3.5" /> Reset to base
                </button>
              </div>
            )}
          </div>

          <HolidayPanel
            month={month}
            year={yearOf(month)}
            holidays={draft.holidays ?? []}
            carryIn={draft.carryInHolidays ?? []}
            errors={holErrors}
            editable={canEdit && !locked}
            dirty={holDirty}
            onChange={setHoliday}
            onGoPrevYear={() => goMonth(`${Number(yearOf(month)) - 1}-12`)}
          />
          {!holidaysOk && <div className="no-print rounded-md border border-destructive/50 bg-destructive/5 px-3 py-2 text-[12.5px]" data-testid="text-holiday-errors">Fix the holiday calendar before saving. Your other changes are kept.</div>}

          <div className="no-print"><Legend draft={draft} /></div>

          {draft.employees.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-card p-8 text-center" data-testid="status-empty">
              <p className="font-display text-lg font-semibold">No one is on this roster yet</p>
              <p className="text-sm text-muted-foreground mt-1">Register employees first, then add them to this month.</p>
            </div>
          ) : (
            <div className="screen-only rounded-lg border bg-card overflow-auto max-h-[72vh]" data-testid="grid-schedule">
              <table className="roster border-collapse text-xs">
                <thead className="sticky top-0 z-20">
                  <tr className="bg-sidebar text-sidebar-foreground">
                    <th className="sticky left-0 z-30 bg-sidebar min-w-[190px] text-left px-2" rowSpan={2}>Employee</th>
                    <th className="min-w-[64px]" rowSpan={2}>Days off</th>
                    {days.map((d) => <th key={d.day} className={cn('num w-8 py-1', d.day === todayDay && 'bg-sidebar-primary text-sidebar-primary-foreground', holidaysOnDay(activeHol, month, d.day).length > 0 && 'hol-daynum')}>{d.day}</th>)}
                  </tr>
                  <tr className="bg-secondary">
                    {days.map((d) => <th key={d.day} className={cn('font-medium py-0.5 text-[10px]', (d.dow === 5 || d.dow === 6) && 'text-destructive')}>{WEEKDAYS[d.dow]}</th>)}
                  </tr>
                  {activeHol.length > 0 && (
                    <tr className="bg-card" data-testid="row-holiday-markers">
                      <th className="sticky left-0 z-30 bg-card text-left px-2 text-[10px] font-semibold" colSpan={2}>Holiday</th>
                      {days.map((d) => { const hs = holidaysOnDay(activeHol, month, d.day); return (
                        <th key={d.day} className={cn('py-0.5', hs.length && 'hol-head')} title={hs.length ? dayTitle(hs) : undefined} data-testid={`marker-holiday-${d.day}`}>
                          {hs.length ? <><HolidayMarker code={dayMarker(hs)} /><span className="sr-only">{dayTitle(hs)}</span></> : null}
                        </th>
                      ); })}
                    </tr>
                  )}
                </thead>
                {groups.map((k) => {
                  const list = draft.employees.filter((e) => e.defaultShift === k);
                  return (
                    <tbody key={k}>
                      <tr>
                        <td colSpan={days.length + 2} className={cn('sticky left-0 px-2 py-1 font-semibold text-[12px] group-head', `group-${k}`)}>
                          <Code a={k} /> {ASSIGN_META[k].label} <span className="num font-normal opacity-80">{hoursLabel(shiftOf(draft, k))}</span> <span className="font-normal opacity-70">· {list.length} staff</span>
                        </td>
                      </tr>
                      {list.length === 0 && <tr><td colSpan={days.length + 2} className="px-2 py-2 text-muted-foreground italic">No employees in this shift group.</td></tr>}
                      {list.map((e) => (
                        <tr key={e.employeeId} data-testid={`row-schedule-${e.employeeId}`}>
                          <td className="sticky left-0 z-10 bg-card px-2 py-1">
                            <div className="flex items-center gap-1">
                              <span className={cn('truncate max-w-[150px] leading-tight', leadershipOf(e.jobPosition) ? 'font-bold' : 'font-medium')} title={e.jobPosition ? `${e.name} · ${e.jobPosition}` : e.name} data-testid={`text-schedule-name-${e.employeeId}`}>
                                {e.name}
                                {e.jobPosition && <span className={cn('block text-[10px] truncate', leadershipOf(e.jobPosition) ? 'font-bold text-foreground' : 'font-normal text-muted-foreground')}>{e.jobPosition}</span>}
                              </span>
                              {canEdit && <button onClick={() => setEditing(e.employeeId)} disabled={locked} className="ms-auto rounded p-0.5 hover:bg-muted" aria-label={`Configure ${e.name}`} data-testid={`button-config-${e.employeeId}`}><Settings2 className="size-3.5" /></button>}
                            </div>
                          </td>
                          <td className="text-center text-[10px] text-muted-foreground px-1">{e.weeklyDaysOff.length ? e.weeklyDaysOff.map((d) => WEEKDAYS[d].slice(0, 2)).join(' ') : 'None'}</td>
                          {days.map((d) => {
                            const { a, overridden } = assignmentFor(e, d.day, d.dow);
                            return (
                              <td key={d.day} className={cn('p-0', holidaysOnDay(activeHol, month, d.day).length > 0 && 'hol-col')}>
                                <button
                                  type="button"
                                  disabled={locked}
                                  onClick={() => paint(e, d.day, d.dow)}
                                  title={`${e.name}, ${d.day} ${WEEKDAYS[d.dow]}: ${ASSIGN_META[a].label}${overridden ? ' (changed from base)' : ''}`}
                                  className={cn('sched-cell', ASSIGN_META[a].cls, overridden && 'is-override', !locked && 'cursor-cell')}
                                  data-testid={`cell-${e.employeeId}-${d.day}`}
                                >{ASSIGN_META[a].code}</button>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  );
                })}
              </table>
            </div>
          )}

          <PrintRoster draft={draft} days={days} groups={groups} active={activeHol} />
        </>
      )}

      <Dialog open={!!pendingMonth} onOpenChange={(o) => !o && setPendingMonth(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Unsaved schedule changes</DialogTitle>
            <DialogDescription>{monthLabel(month)} has changes that are not saved. Keep them in this session as a draft, or discard them before switching.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setPendingMonth(null)} data-testid="button-stay">Stay</Button>
            <Button variant="outline" onClick={() => confirmMonth(false)} data-testid="button-keep-draft">Keep draft and switch</Button>
            <Button variant="destructive" onClick={() => confirmMonth(true)} data-testid="button-discard-switch">Discard and switch</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editEmp} onOpenChange={(o) => !o && setEditing(null)}>
        {editEmp && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editEmp.name}</DialogTitle>
              <DialogDescription>Base pattern for {monthLabel(month)}. Day overrides stay in place unless reset.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <p className="text-sm font-medium mb-1.5">Default shift</p>
                <div className="flex gap-2">
                  {SHIFT_KEYS.map((k) => (
                    <button key={k} onClick={() => updateEmp(editEmp.employeeId, (x) => ({ ...x, defaultShift: k }))} className={cn('flex-1 flex items-center justify-center gap-1.5 rounded-md border py-2 text-sm', editEmp.defaultShift === k ? 'ring-2 ring-foreground border-foreground' : '')} data-testid={`button-default-${k}`}>
                      <Code a={k} /> {ASSIGN_META[k].label.replace(' shift', '')}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-sm font-medium mb-1.5">Weekly days off</p>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAYS.map((w, i) => {
                    const on = editEmp.weeklyDaysOff.includes(i);
                    return (
                      <button key={w} aria-pressed={on} onClick={() => updateEmp(editEmp.employeeId, (x) => ({ ...x, weeklyDaysOff: on ? x.weeklyDaysOff.filter((d) => d !== i) : [...x.weeklyDaysOff, i] }))} className={cn('rounded-md border py-2 text-xs font-medium', on ? 'cell-off' : 'bg-card')} data-testid={`toggle-dayoff-${i}`}>{w}</button>
                    );
                  })}
                </div>
              </div>
              <p className="text-xs text-muted-foreground num">{editEmp.overrides.length} day override{editEmp.overrides.length === 1 ? '' : 's'} this month</p>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" disabled={!editEmp.overrides.length} onClick={() => updateEmp(editEmp.employeeId, (x) => ({ ...x, overrides: [] }))} data-testid="button-reset-overrides"><Eraser className="size-4" /> Reset all days to base</Button>
              {!isLive(month) && <Button variant="outline" className="text-destructive" onClick={() => { update((s) => ({ ...s, employees: s.employees.filter((x) => x.employeeId !== editEmp.employeeId) })); setEditing(null); }} data-testid="button-remove-employee">Remove from month</Button>}
              <Button onClick={() => setEditing(null)} data-testid="button-done">Done</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function Code({ a }: { a: Assignment }) {
  return <span className={cn('inline-grid place-items-center size-5 rounded-sm text-[10.5px] font-bold num border border-black/10', ASSIGN_META[a].cls)}>{ASSIGN_META[a].code}</span>;
}

function StatusPill({ draft, dirty, saving }: { draft: MonthlySchedule; dirty: boolean; saving: boolean }) {
  const label = saving ? 'Saving' : dirty ? 'Unsaved changes' : draft.revision === 0 ? 'Draft, never saved' : 'Saved';
  return (
    <div className="flex items-center gap-2 text-sm" data-testid="status-save">
      <span className={cn('size-2.5 rounded-full', saving ? 'bg-primary animate-pulse' : dirty || draft.revision === 0 ? 'bg-sidebar-primary' : 'bg-[hsl(var(--shift-evening))]')} />
      <span className="font-semibold">{label}</span>
      <span className="text-xs text-muted-foreground num">rev {draft.revision}{draft.updatedAt ? ` · ${dateTimeLabel(draft.updatedAt)}` : ''}</span>
    </div>
  );
}

function Legend({ draft }: { draft: MonthlySchedule }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs print-legend" data-testid="legend">
      {(Object.keys(ASSIGN_META) as Assignment[]).map((a) => (
        <span key={a} className="flex items-center gap-1.5">
          <Code a={a} /> {ASSIGN_META[a].label}
          {a !== 'off' && a !== 'vacation' && <span className="num text-muted-foreground">{hoursLabel(shiftOf(draft, a))}</span>}
        </span>
      ))}
      <span className="flex items-center gap-1.5 text-muted-foreground no-print"><span className="sched-cell cell-morning is-override !size-5 !text-[10px]">M</span> corner mark = changed from base</span>
    </div>
  );
}

function PrintRoster({ draft, days, groups, active }: { draft: MonthlySchedule; days: { day: number; dow: number }[]; groups: ShiftKey[]; active: ActiveHoliday[] }) {
  return (
    <div className="print-only schedule-print">
      <h1 style={{ fontSize: '13pt', fontWeight: 700, margin: '0 0 2pt' }}>Monthly staff schedule - {monthLabel(draft.month)}</h1>
      <p style={{ fontSize: '8pt', margin: '0 0 4pt' }}>Ashraf Mansour · revision {draft.revision}</p>
      <Legend draft={draft} />
      <div style={{ marginTop: '3pt' }}><HolidayLegend active={active} month={draft.month} /></div>
      {groups.map((k, gi) => {
        const list = draft.employees.filter((e) => e.defaultShift === k);
        if (!list.length) return null;
        return (
          <table key={k} className={cn('print-table sched-print-table', gi > 0 && 'print-group')}>
            <colgroup><col style={{ width: '16%' }} />{days.map((d) => <col key={d.day} />)}</colgroup>
            <thead>
              <tr><th colSpan={days.length + 1} style={{ textAlign: 'left' }}>{ASSIGN_META[k].label} ({ASSIGN_META[k].code}) · {hoursLabel(shiftOf(draft, k))}</th></tr>
              <tr><th rowSpan={2}>Employee</th>{days.map((d) => <th key={d.day} className="c">{d.day}</th>)}</tr>
              <tr>{days.map((d) => <th key={d.day} className="c">{WEEKDAYS[d.dow].slice(0, 2)}</th>)}</tr>
              {active.length > 0 && <tr><th style={{ textAlign: 'left' }}>Holiday</th>{days.map((d) => { const hs = holidaysOnDay(active, draft.month, d.day); return <th key={d.day} className={cn('c', hs.length && 'hol-head')}>{dayMarker(hs)}</th>; })}</tr>}
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.employeeId}>
                  <td style={leadershipOf(e.jobPosition) ? { fontWeight: 700 } : undefined}>{e.name}{e.jobPosition ? ` · ${e.jobPosition}` : ''}</td>
                  {days.map((d) => { const { a } = assignmentFor(e, d.day, d.dow); return <td key={d.day} className={cn('c', ASSIGN_META[a].cls)}>{ASSIGN_META[a].code}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        );
      })}
    </div>
  );
}
