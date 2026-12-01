import { useMemo, useState } from 'react';
import { useListEmployees, getListEmployeesQueryKey, type Employee } from '@workspace/api-client-react';
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ShiftBadge } from '@/components/shift-badge';
import { ErrorPanel, TableSkeleton } from '@/components/states';
import { usePerfMutations, REFETCH_MS } from '@/hooks/use-perf';
import { useToast } from '@/hooks/use-toast';
import { usePermissions } from '@/hooks/use-access';
import { errMsg, isLeader, matchSearch, SHIFTS, sortEmployees, type Shift } from '@/lib/perf';
import { cn } from '@/lib/utils';

export default function EmployeesPage() {
  const list = useListEmployees({ query: { queryKey: getListEmployeesQueryKey(), refetchInterval: REFETCH_MS } });
  const { createEmployee, updateEmployee, deleteEmployee, reorderEmployees } = usePerfMutations();
  const { toast } = useToast();
  const canEdit = usePermissions().editEmployees;
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [name, setName] = useState('');
  const [shift, setShift] = useState<Shift>('morning');
  const [position, setPosition] = useState('');
  const [jobPosition, setJobPosition] = useState('');
  const [jobErr, setJobErr] = useState('');
  const [nameErr, setNameErr] = useState('');
  const [posErr, setPosErr] = useState('');
  const [toDelete, setToDelete] = useState<Employee | null>(null);

  const all = useMemo(() => sortEmployees(list.data ?? []), [list.data]);
  const searching = search.trim() !== '';
  const employees = all.filter((e) => matchSearch(e.name, search) || matchSearch(e.jobPosition ?? '', search));
  const pending = createEmployee.isPending || updateEmployee.isPending || reorderEmployees.isPending;
  const maxPos = editing === 'new' ? all.length + 1 : all.length;

  const open = (e: Employee | 'new') => {
    setEditing(e);
    setName(e === 'new' ? '' : e.name);
    setShift(e === 'new' ? 'morning' : e.shift);
    setJobPosition(e === 'new' ? '' : e.jobPosition ?? '');
    setJobErr('');
    setPosition(String(e === 'new' ? all.length + 1 : all.findIndex((x) => x.id === e.id) + 1));
    setNameErr('');
    setPosErr('');
  };

  const persistOrder = (ids: number[], msg?: string) =>
    reorderEmployees.mutate({ data: { employeeIds: ids } }, {
      onSuccess: () => msg && toast({ title: msg }),
      onError: (e) => toast({ title: 'Could not save order', description: errMsg(e), variant: 'destructive' }),
    });

  const move = (index: number, delta: number) => {
    const ids = all.map((e) => e.id);
    const j = index + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    persistOrder(ids);
  };

  const save = () => {
    const n = name.trim();
    let bad = false;
    if (!n || n.length > 120) { setNameErr('Name is required (up to 120 characters)'); bad = true; } else setNameErr('');
    const jp = jobPosition.trim().replace(/\s+/g, ' ');
    if (jp.length > 120) { setJobErr('Up to 120 characters'); bad = true; } else setJobErr('');
    const p = Number(position);
    if (!Number.isInteger(p) || p < 1 || p > maxPos) { setPosErr(`Whole number from 1 to ${maxPos}`); bad = true; } else setPosErr('');
    if (bad) return;
    const onError = (e: unknown) => toast({ title: 'Could not save', description: errMsg(e), variant: 'destructive' });
    if (editing === 'new') {
      createEmployee.mutate({ data: { name: n, jobPosition: jp, shift, sortOrder: p - 1 } }, {
        onSuccess: () => {
          toast({ title: 'Employee added' });
          setEditing(null);
        },
        onError,
      });
    } else if (editing) {
      const id = editing.id;
      updateEmployee.mutate({ id, data: { name: n, jobPosition: jp, shift, sortOrder: p - 1 } }, {
        onSuccess: () => { toast({ title: 'Changes saved' }); setEditing(null); },
        onError,
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold">Employees</h1>
          <p className="text-sm text-muted-foreground">Name, job position, shift and order. Changes apply to the current month; saved months keep their own roster. Operation Lead and Supervisor are shown in bold and kept out of employee scoring.</p>
        </div>
        {canEdit ? <Button onClick={() => open('new')} data-testid="button-add-employee"><Plus className="size-4" /> Add employee</Button> : <span className="text-[12px] text-muted-foreground rounded-md border bg-card px-3 py-1.5" data-testid="text-employees-readonly">Read only for your role</span>}
      </div>

      <div className="grid grid-cols-3 gap-2 max-w-xl">
        {SHIFTS.map((s) => (
          <div key={s.key} className="rounded-lg border bg-card px-3 py-2 flex items-center justify-between">
            <ShiftBadge shift={s.key} />
            <span className="num text-lg font-semibold" data-testid={`stat-shift-${s.key}`}>{all.filter((e) => e.shift === s.key).length}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or job position" aria-label="Search by name or job position" className="max-w-sm bg-card" data-testid="input-search-employees" />
        {canEdit && searching && <span className="text-[12px] text-muted-foreground" data-testid="text-reorder-disabled">Clear the search to reorder employees.</span>}
        {reorderEmployees.isPending && <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Saving order</span>}
      </div>

      {list.isError ? (
        <ErrorPanel error={list.error} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <TableSkeleton rows={6} />
      ) : employees.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-10 text-center" data-testid="status-empty">
          <UserPlus className="size-8 mx-auto text-primary" />
          <div className="font-display font-semibold mt-2">{searching ? 'No results for this search' : 'No employees added yet'}</div>
          <p className="text-sm text-muted-foreground mt-1">{canEdit ? 'Add your first employee and choose a shift to start evaluating.' : 'An editor or admin adds employees here.'}</p>
        </div>
      ) : (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="sheet-table w-full min-w-[680px] border-collapse text-sm" data-testid="table-employees">
            <thead>
              <tr className="bg-[hsl(210_52%_17%)] text-[hsl(40_30%_94%)] text-[12px]">
                <th className="px-2 py-2 w-16">Order</th>
                <th className="px-3 py-2 text-left">Name</th>
                <th className="px-3 py-2 text-left w-[28%]">Job position</th>
                <th className="px-2 py-2 w-28">Shift</th>
                {canEdit && <th className="px-2 py-2 w-24">Move</th>}
                {canEdit && <th className="px-2 py-2 w-24">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {employees.map((e, i) => {
                const gi = all.findIndex((x) => x.id === e.id);
                const lock = searching || reorderEmployees.isPending;
                return (
                  <tr key={e.id} className="rise" style={{ animationDelay: `${Math.min(i, 20) * 18}ms` }} data-testid={`row-employee-${e.id}`}>
                    <td className="num text-center text-muted-foreground">{gi + 1}</td>
                    <td className={cn('px-3 py-2 break-words', isLeader(e) ? 'font-bold' : 'font-medium')} data-testid={`text-employee-name-${e.id}`}>{e.name}</td>
                    <td className={cn('px-3 py-2 break-words', isLeader(e) ? 'font-bold' : 'text-muted-foreground')} data-testid={`text-job-position-${e.id}`}>{e.jobPosition || <span className="text-muted-foreground/60">—</span>}</td>
                    <td className="text-center"><ShiftBadge shift={e.shift} /></td>
                    {canEdit && <td className="text-center whitespace-nowrap">
                      <Button variant="ghost" size="icon" disabled={lock || gi === 0} onClick={() => move(gi, -1)} data-testid={`button-move-up-${e.id}`} aria-label={`Move ${e.name} up`} title="Move up"><ArrowUp className="size-4" /></Button>
                      <Button variant="ghost" size="icon" disabled={lock || gi === all.length - 1} onClick={() => move(gi, 1)} data-testid={`button-move-down-${e.id}`} aria-label={`Move ${e.name} down`} title="Move down"><ArrowDown className="size-4" /></Button>
                    </td>}
                    {canEdit && <td className="text-center whitespace-nowrap">
                      <Button variant="ghost" size="icon" onClick={() => open(e)} data-testid={`button-edit-employee-${e.id}`} aria-label={`Edit ${e.name}`} title="Edit"><Pencil className="size-4" /></Button>
                      <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(e)} data-testid={`button-delete-employee-${e.id}`} aria-label={`Remove ${e.name}`} title="Remove"><Trash2 className="size-4" /></Button>
                    </td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={canEdit && editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Add employee' : 'Edit employee'}</DialogTitle>
            <DialogDescription>Set the name, job position, shift and order. Job position is free text; Operation Lead and Supervisor are recognized automatically.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <div>
              <label className="text-sm font-medium" htmlFor="employee-name">Name</label>
              <Input id="employee-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus data-testid="input-employee-name" className={cn('mt-1', nameErr && 'border-destructive')} />
              {nameErr && <p className="text-[12px] text-destructive mt-1">{nameErr}</p>}
            </div>
            <div>
              <label className="text-sm font-medium" htmlFor="employee-job-position">Job position</label>
              <Input id="employee-job-position" value={jobPosition} onChange={(e) => setJobPosition(e.target.value)} maxLength={120} placeholder="e.g. NOC Engineer, Supervisor, Operation Lead" autoComplete="off" data-testid="input-employee-job-position" className={cn('mt-1', jobErr && 'border-destructive')} />
              <p className={cn('text-[12px] mt-1', jobErr ? 'text-destructive' : 'text-muted-foreground')}>{jobErr || 'Free text. Supervisors are evaluated separately; Operation Lead is not evaluated.'}</p>
            </div>
            <div>
              <label className="text-sm font-medium" htmlFor="employee-position">Order position</label>
              <Input id="employee-position" type="number" inputMode="numeric" min={1} max={maxPos} step={1} value={position} onChange={(e) => setPosition(e.target.value)} data-testid="input-employee-position" className={cn('mt-1 num w-32', posErr && 'border-destructive')} />
              <p className={cn('text-[12px] mt-1', posErr ? 'text-destructive' : 'text-muted-foreground')}>{posErr || `1 is first. Range 1 to ${maxPos}.`}</p>
            </div>
            <div>
              <span className="text-sm font-medium">Shift</span>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {SHIFTS.map((s) => (
                  <button
                    type="button"
                    key={s.key}
                    onClick={() => setShift(s.key)}
                    aria-pressed={shift === s.key}
                    data-testid={`button-employee-shift-${s.key}`}
                    className={cn('rounded-md border py-2.5 text-sm transition-all flex flex-col items-center gap-1', shift === s.key ? 'border-primary ring-2 ring-primary/20 bg-secondary' : 'hover:bg-muted')}
                  >
                    <ShiftBadge shift={s.key} />
                  </button>
                ))}
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setEditing(null)} data-testid="button-cancel-employee">Cancel</Button>
              <Button type="submit" disabled={pending} data-testid="button-save-employee">{pending && <Loader2 className="size-4 animate-spin" />} Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={canEdit && !!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {toDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The employee will be removed from the active list, the current report, the entry form and current and future schedules. All past evaluations are kept and remain visible in reports and the read-only archive.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel data-testid="button-cancel-delete-employee">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-employee"
              onClick={() => toDelete && deleteEmployee.mutate({ id: toDelete.id }, {
                onSuccess: () => toast({ title: 'Employee removed', description: 'Historical records were archived.' }),
                onError: (e) => toast({ title: 'Could not remove', description: errMsg(e), variant: 'destructive' }),
              })}
            >Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
