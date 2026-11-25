import { useState } from 'react';
import { useListEmployees, getListEmployeesQueryKey, type Employee } from '@workspace/api-client-react';
import { Loader2, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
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
import { errMsg, matchSearch, SHIFTS, type Shift } from '@/lib/perf';
import { cn } from '@/lib/utils';

export default function EmployeesPage() {
  const list = useListEmployees({ query: { queryKey: getListEmployeesQueryKey(), refetchInterval: REFETCH_MS } });
  const { createEmployee, updateEmployee, deleteEmployee } = usePerfMutations();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [name, setName] = useState('');
  const [shift, setShift] = useState<Shift>('morning');
  const [nameErr, setNameErr] = useState('');
  const [toDelete, setToDelete] = useState<Employee | null>(null);

  const open = (e: Employee | 'new') => {
    setEditing(e);
    setName(e === 'new' ? '' : e.name);
    setShift(e === 'new' ? 'morning' : e.shift);
    setNameErr('');
  };

  const save = () => {
    const n = name.trim();
    if (!n || n.length > 120) return setNameErr('الاسم مطلوب (حتى 120 حرفاً)');
    const opts = {
      onSuccess: () => { toast({ title: editing === 'new' ? 'تمت إضافة الموظف' : 'تم حفظ التعديلات' }); setEditing(null); },
      onError: (e: unknown) => toast({ title: 'تعذر الحفظ', description: errMsg(e), variant: 'destructive' }),
    };
    if (editing === 'new') createEmployee.mutate({ data: { name: n, shift } }, opts);
    else if (editing) updateEmployee.mutate({ id: editing.id, data: { name: n, shift } }, opts);
  };

  const employees = (list.data ?? []).filter((e) => matchSearch(e.name, search));
  const pending = createEmployee.isPending || updateEmployee.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold">الموظفون</h1>
          <p className="text-sm text-muted-foreground">الاسم والوردية فقط. حذف الموظف يحذف تقييماته أيضاً.</p>
        </div>
        <Button onClick={() => open('new')} data-testid="button-add-employee"><Plus className="size-4" /> إضافة موظف</Button>
      </div>

      <div className="grid grid-cols-3 gap-2 max-w-xl">
        {SHIFTS.map((s) => (
          <div key={s.key} className="rounded-lg border bg-card px-3 py-2 flex items-center justify-between">
            <ShiftBadge shift={s.key} />
            <span className="num text-lg font-semibold" data-testid={`stat-shift-${s.key}`}>{(list.data ?? []).filter((e) => e.shift === s.key).length}</span>
          </div>
        ))}
      </div>

      <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث باسم الموظف" className="max-w-sm bg-card" data-testid="input-search-employees" />

      {list.isError ? (
        <ErrorPanel error={list.error} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <TableSkeleton rows={6} />
      ) : employees.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-10 text-center" data-testid="status-empty">
          <UserPlus className="size-8 mx-auto text-primary" />
          <div className="font-display font-semibold mt-2">{search ? 'لا نتائج لهذا البحث' : 'لم تُضف أي موظفين بعد'}</div>
          <p className="text-sm text-muted-foreground mt-1">أضف أول موظف وحدد ورديته لتبدأ التقييم.</p>
        </div>
      ) : (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="sheet-table w-full min-w-[520px] border-collapse text-sm" data-testid="table-employees">
            <thead>
              <tr className="bg-[hsl(210_52%_17%)] text-[hsl(40_30%_94%)] text-[12px]">
                <th className="px-2 py-2 w-10">#</th>
                <th className="px-3 py-2 text-right">الاسم</th>
                <th className="px-2 py-2 w-28">الوردية</th>
                <th className="px-2 py-2 w-28">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((e, i) => (
                <tr key={e.id} className="rise" style={{ animationDelay: `${Math.min(i, 20) * 18}ms` }} data-testid={`row-employee-${e.id}`}>
                  <td className="num text-center text-muted-foreground">{i + 1}</td>
                  <td className="px-3 py-2 font-medium">{e.name}</td>
                  <td className="text-center"><ShiftBadge shift={e.shift} /></td>
                  <td className="text-center">
                    <Button variant="ghost" size="icon" onClick={() => open(e)} data-testid={`button-edit-employee-${e.id}`} aria-label="تعديل"><Pencil className="size-4" /></Button>
                    <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(e)} data-testid={`button-delete-employee-${e.id}`} aria-label="حذف"><Trash2 className="size-4" /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent dir="rtl" className="text-right">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>{editing === 'new' ? 'إضافة موظف' : 'تعديل الموظف'}</DialogTitle>
            <DialogDescription>حدد الاسم والوردية التي يعمل بها.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <div>
              <label className="text-sm font-medium">الاسم</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus data-testid="input-employee-name" className={cn('mt-1', nameErr && 'border-destructive')} />
              {nameErr && <p className="text-[12px] text-destructive mt-1">{nameErr}</p>}
            </div>
            <div>
              <label className="text-sm font-medium">الوردية</label>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {SHIFTS.map((s) => (
                  <button
                    type="button"
                    key={s.key}
                    onClick={() => setShift(s.key)}
                    data-testid={`button-employee-shift-${s.key}`}
                    className={cn('rounded-md border py-2.5 text-sm transition-all flex flex-col items-center gap-1', shift === s.key ? 'border-primary ring-2 ring-primary/20 bg-secondary' : 'hover:bg-muted')}
                  >
                    <ShiftBadge shift={s.key} />
                  </button>
                ))}
              </div>
            </div>
            <DialogFooter className="gap-2 sm:justify-start">
              <Button type="submit" disabled={pending} data-testid="button-save-employee">{pending && <Loader2 className="size-4 animate-spin" />} حفظ</Button>
              <Button type="button" variant="outline" onClick={() => setEditing(null)} data-testid="button-cancel-employee">إلغاء</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent dir="rtl" className="text-right">
          <AlertDialogHeader className="text-right sm:text-right">
            <AlertDialogTitle>حذف {toDelete?.name}؟</AlertDialogTitle>
            <AlertDialogDescription>سيُحذف الموظف وجميع تقييماته اليومية نهائياً.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:justify-start">
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-employee"
              onClick={() => toDelete && deleteEmployee.mutate({ id: toDelete.id }, {
                onSuccess: () => toast({ title: 'تم حذف الموظف' }),
                onError: (e) => toast({ title: 'تعذر الحذف', description: errMsg(e), variant: 'destructive' }),
              })}
            >حذف</AlertDialogAction>
            <AlertDialogCancel data-testid="button-cancel-delete-employee">إلغاء</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
