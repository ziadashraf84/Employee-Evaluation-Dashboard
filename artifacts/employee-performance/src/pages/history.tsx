import { useEffect, useMemo, useState } from 'react';
import { useGetReport, getGetReportQueryKey, type Evaluation } from '@workspace/api-client-react';
import { Loader2, Lock, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { FiltersBar } from '@/components/filters-bar';
import { ShiftBadge } from '@/components/shift-badge';
import { ErrorPanel, TableSkeleton } from '@/components/states';
import { CriteriaFields, draftFrom, validateDraft, emptyDraft, type EvalDraft } from '@/components/criteria-fields';
import { usePerfMutations, REFETCH_MS } from '@/hooks/use-perf';
import { useToast } from '@/hooks/use-toast';
import { CRITERIA, dateLabel, dateTimeLabel, errMsg, fmt, matchSearch, riyadhToday, type ShiftFilter } from '@/lib/perf';

export default function HistoryPage() {
  const [month, setMonth] = useState(() => riyadhToday().slice(0, 7));
  const [shift, setShift] = useState<ShiftFilter>('all');
  const [search, setSearch] = useState('');
  const params = { month, shift };
  const report = useGetReport(params, { query: { queryKey: getGetReportQueryKey(params), refetchInterval: REFETCH_MS } });
  const { updateEvaluation, deleteEvaluation } = usePerfMutations();
  const { toast } = useToast();
  const [editing, setEditing] = useState<Evaluation | null>(null);
  const [draft, setDraft] = useState<EvalDraft>(emptyDraft);
  const [errors, setErrors] = useState<Partial<Record<keyof EvalDraft, string>>>({});
  const [toDelete, setToDelete] = useState<Evaluation | null>(null);

  useEffect(() => {
    if (editing) { setDraft(draftFrom(editing)); setErrors({}); }
  }, [editing]);

  const empById = useMemo(() => new Map((report.data?.employees ?? []).map((e) => [e.id, e])), [report.data]);
  const groups = useMemo(() => {
    const evs = (report.data?.evaluations ?? [])
      .filter((e) => empById.has(e.employeeId) && matchSearch(empById.get(e.employeeId)!.name, search))
      .sort((a, b) => b.date.localeCompare(a.date) || (empById.get(a.employeeId)!.name.localeCompare(empById.get(b.employeeId)!.name, 'ar')));
    const m = new Map<string, Evaluation[]>();
    evs.forEach((e) => m.set(e.date, [...(m.get(e.date) ?? []), e]));
    return [...m.entries()];
  }, [report.data, empById, search]);

  const save = () => {
    if (!editing) return;
    const v = validateDraft(draft);
    if (!v.ok) return setErrors(v.errors);
    updateEvaluation.mutate({ id: editing.id, data: { employeeId: editing.employeeId, ...v.value } }, {
      onSuccess: (ev) => { toast({ title: 'تم تحديث التقييم', description: `التاريخ محفوظ كما هو: ${ev.date}` }); setEditing(null); },
      onError: (e) => toast({ title: 'تعذر التحديث', description: errMsg(e), variant: 'destructive' }),
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-bold">سجل التقييمات اليومية</h1>
        <p className="text-sm text-muted-foreground">تعديل أي تقييم سابق يحتفظ بتاريخه الأصلي.</p>
      </div>
      <FiltersBar month={month} onMonth={setMonth} shift={shift} onShift={setShift} search={search} onSearch={setSearch} />

      {report.isError ? (
        <ErrorPanel error={report.error} onRetry={() => report.refetch()} />
      ) : report.isLoading ? (
        <TableSkeleton />
      ) : groups.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-10 text-center" data-testid="status-empty">
          <div className="font-display font-semibold">لا توجد تقييمات في هذه الفترة</div>
          <p className="text-sm text-muted-foreground mt-1">سجّل تقييم اليوم من صفحة التقرير، أو انتقل إلى شهر آخر.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(([date, evs]) => (
            <section key={date} className="rounded-lg border bg-card rise" data-testid={`group-date-${date}`}>
              <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 border-b bg-secondary/60">
                <h2 className="font-display font-semibold">{dateLabel(date)}</h2>
                <span className="num text-[12px] text-muted-foreground">{date} · {evs.length} تقييم · متوسط {fmt(evs.reduce((s, e) => s + e.score, 0) / evs.length)}%</span>
              </header>
              <div className="overflow-x-auto">
                <table className="sheet-table w-full min-w-[1080px] border-collapse text-[13px]">
                  <thead>
                    <tr className="text-[11px] text-muted-foreground bg-muted/50">
                      <th className="px-3 py-1.5 text-right">الموظف</th>
                      <th className="px-2">الوردية</th>
                      <th className="px-2">المهام</th>
                      <th className="px-2">التذاكر</th>
                      {CRITERIA.map((c) => <th key={c.key} className="px-1.5">{c.short}</th>)}
                      <th className="px-2">الأداء %</th>
                      <th className="px-2">آخر تعديل</th>
                      <th className="px-2 w-24" />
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
                          <td className="text-center whitespace-nowrap">
                            <Button variant="ghost" size="icon" onClick={() => setEditing(e)} data-testid={`button-edit-evaluation-${e.id}`} aria-label="تعديل"><Pencil className="size-4" /></Button>
                            <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(e)} data-testid={`button-delete-evaluation-${e.id}`} aria-label="حذف"><Trash2 className="size-4" /></Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent dir="rtl" className="text-right max-h-[92dvh] overflow-y-auto">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>تعديل تقييم {editing && empById.get(editing.employeeId)?.name}</DialogTitle>
            <DialogDescription className="flex items-center gap-1.5">
              <Lock className="size-3.5" /> التاريخ ثابت: <span className="num">{editing?.date}</span>
            </DialogDescription>
          </DialogHeader>
          <CriteriaFields draft={draft} setDraft={setDraft} errors={errors} />
          <DialogFooter className="gap-2 sm:justify-start">
            <Button onClick={save} disabled={updateEvaluation.isPending} data-testid="button-save-edit-evaluation">{updateEvaluation.isPending && <Loader2 className="size-4 animate-spin" />} حفظ التعديل</Button>
            <Button variant="outline" onClick={() => setEditing(null)} data-testid="button-cancel-edit-evaluation">إلغاء</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent dir="rtl" className="text-right">
          <AlertDialogHeader className="text-right sm:text-right">
            <AlertDialogTitle>حذف هذا التقييم؟</AlertDialogTitle>
            <AlertDialogDescription>
              تقييم {toDelete && empById.get(toDelete.employeeId)?.name} بتاريخ <span className="num">{toDelete?.date}</span>. سيظهر الموظف بشرطة في ذلك اليوم.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:justify-start">
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-evaluation"
              onClick={() => toDelete && deleteEvaluation.mutate({ id: toDelete.id }, {
                onSuccess: () => toast({ title: 'تم حذف التقييم' }),
                onError: (e) => toast({ title: 'تعذر الحذف', description: errMsg(e), variant: 'destructive' }),
              })}
            >حذف</AlertDialogAction>
            <AlertDialogCancel data-testid="button-cancel-delete-evaluation">إلغاء</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
