import { useEffect, useState } from 'react';
import type { Employee, Evaluation } from '@workspace/api-client-react';
import { CalendarCheck, Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { usePerfMutations } from '@/hooks/use-perf';
import { dateLabel, errMsg, shiftLabel } from '@/lib/perf';
import { CriteriaFields, draftFrom, emptyDraft, validateDraft, type EvalDraft } from './criteria-fields';

type Props = {
  employees: Employee[];
  today: string;
  todayEvaluations: Evaluation[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
};

export function EvaluationEntry({ employees, today, todayEvaluations, selectedId, onSelect }: Props) {
  const { saveEvaluation } = usePerfMutations();
  const { toast } = useToast();
  const [draft, setDraft] = useState<EvalDraft>(emptyDraft);
  const [errors, setErrors] = useState<Partial<Record<keyof EvalDraft, string>>>({});
  const existing = todayEvaluations.find((e) => e.employeeId === selectedId) ?? null;
  const existingKey = existing ? `${existing.id}-${existing.updatedAt}` : 'none';

  useEffect(() => {
    setErrors({});
    setDraft(existing ? draftFrom(existing) : emptyDraft());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, existingKey]);

  const submit = () => {
    if (!selectedId) {
      toast({ title: 'Select an employee first', variant: 'destructive' });
      return;
    }
    const v = validateDraft(draft);
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setErrors({});
    saveEvaluation.mutate(
      { data: { employeeId: selectedId, ...v.value } },
      {
        onSuccess: (ev) => toast({ title: existing ? "Today's evaluation updated" : 'Evaluation saved', description: `Date ${ev.date}, performance ${ev.score.toFixed(2)}%` }),
        onError: (e) => toast({ title: 'Could not save', description: errMsg(e), variant: 'destructive' }),
      },
    );
  };

  return (
    <section className="no-print rounded-lg border bg-card p-4 lg:sticky lg:top-24" data-testid="form-evaluation">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h2 className="font-display font-semibold">Today's evaluation</h2>
          <p className="text-[11px] text-muted-foreground">Recorded automatically with today's date. Saving again replaces this employee's entry for today.</p>
        </div>
      </div>
      <div className="mb-3 flex items-center gap-2 rounded-md border border-dashed bg-accent/50 px-3 py-2 text-[12px]" data-testid="text-entry-date">
        <CalendarCheck className="size-4 text-accent-foreground" />
        <span className="text-muted-foreground">Date:</span>
        <span className="num font-medium">{today}</span>
        <span className="text-muted-foreground truncate">{dateLabel(today)}</span>
      </div>
      <label className="block text-[12px] font-medium mb-1">Employee</label>
      <Select value={selectedId ? String(selectedId) : ''} onValueChange={(v) => onSelect(Number(v))}>
        <SelectTrigger data-testid="select-employee"><SelectValue placeholder="Select an employee" /></SelectTrigger>
        <SelectContent>
          {employees.map((e) => (
            <SelectItem key={e.id} value={String(e.id)}>{e.name} · {shiftLabel(e.shift)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {selectedId && (
        <p className="mt-1.5 text-[11px]" data-testid="text-existing-status">
          {existing ? <span className="text-primary">An evaluation exists for today. Saving updates that same record.</span> : <span className="text-muted-foreground">No evaluation for today yet.</span>}
        </p>
      )}
      <div className="mt-3">
        <CriteriaFields draft={draft} setDraft={setDraft} errors={errors} />
      </div>
      <Button className="mt-3 w-full" onClick={submit} disabled={saveEvaluation.isPending || employees.length === 0} data-testid="button-save-evaluation">
        {saveEvaluation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
        {existing ? "Update today's evaluation" : 'Save evaluation'}
      </Button>
    </section>
  );
}
