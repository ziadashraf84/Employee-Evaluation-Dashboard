import { useEffect, useRef, useState } from 'react';
import type { Employee, Evaluation } from '@workspace/api-client-react';
import { CalendarCheck, Loader2, Lock, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { usePerfMutations } from '@/hooks/use-perf';
import { errMsg, evaluationFor, monthLabel, shiftLabel, type Group } from '@/lib/perf';
import { CriteriaFields, draftFrom, emptyDraft, validateDraft, type EvalDraft } from './criteria-fields';

type Props = {
  employees: Employee[];
  /** Month currently shown in the report. */
  month: string;
  /** Current Riyadh month; this month and previous months are editable. */
  currentMonth: string;
  /** All-shift evaluations of `month`. */
  evaluations: Evaluation[];
  loading: boolean;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  onDirtyChange: (dirty: boolean) => void;
  /** Evaluation group; supervisors must be sent explicitly. */
  group?: Group;
};

const sameDraft = (a: EvalDraft, b: EvalDraft) => (Object.keys(a) as (keyof EvalDraft)[]).every((k) => a[k] === b[k]);

export function EvaluationEntry({ employees, month, currentMonth, evaluations, loading, selectedId, onSelect, onDirtyChange, group = 'employees' }: Props) {
  const who = group === 'supervisors' ? 'supervisor' : 'employee';
  const { saveEvaluation } = usePerfMutations();
  const { toast } = useToast();
  const editable = month <= currentMonth;
  const selectedActive = selectedId != null && employees.some((e) => e.id === selectedId);
  const existing = selectedActive ? evaluationFor(evaluations, selectedId!) : null;
  const existingKey = existing ? `${existing.id ?? 'legacy'}-${existing.updatedAt}-${existing.score}` : 'none';

  const [draft, setDraft] = useState<EvalDraft>(emptyDraft);
  const [baseline, setBaseline] = useState<EvalDraft>(emptyDraft);
  const [errors, setErrors] = useState<Partial<Record<keyof EvalDraft, string>>>({});
  const scopeRef = useRef<string>('');
  const dirty = selectedActive && editable && !sameDraft(draft, baseline);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;
  useEffect(() => { onDirtyRef.current(dirty); }, [dirty]);

  // Re-initialize on employee/month change; on server updates only when there is no unsaved work.
  useEffect(() => {
    if (loading) return;
    const scope = `${group}:${month}:${selectedActive ? selectedId : 'none'}`;
    const next = existing ? draftFrom(existing) : emptyDraft();
    if (scope !== scopeRef.current) {
      scopeRef.current = scope;
      setErrors({});
      setDraft(next);
      setBaseline(next);
    } else if (!dirtyRef.current) {
      setDraft(next);
      setBaseline(next);
    } else {
      setBaseline(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, month, selectedId, selectedActive, existingKey, loading]);

  // Clear selection only when the employee is unavailable in this month's roster.
  useEffect(() => {
    if (selectedId != null && !loading && employees.length >= 0 && !selectedActive) onSelect(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedActive, loading]);

  const pick = (id: number) => {
    if (id === selectedId) return;
    if (dirty && !confirm(`You have unsaved changes for this ${who}. Discard them and switch?`)) return;
    onSelect(id);
  };

  const submit = () => {
    if (!editable) return;
    if (!selectedId || !selectedActive) {
      toast({ title: `Select a ${who} first`, variant: 'destructive' });
      return;
    }
    const v = validateDraft(draft);
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setErrors({});
    const sent = draft;
    saveEvaluation.mutate(
      { data: { employeeId: selectedId, group, month, expectedMonth: month, ...v.value } },
      {
        onSuccess: (ev) => {
          if (scopeRef.current === `${group}:${month}:${selectedId}`) setBaseline(sent);
          toast({ title: existing ? 'Monthly evaluation updated' : 'Monthly evaluation saved', description: `${monthLabel(ev.month)}, overall ${ev.score.toFixed(2)}%` });
        },
        onError: (e) => toast({ title: 'Could not save', description: errMsg(e), variant: 'destructive' }),
      },
    );
  };

  return (
    <section className="no-print rounded-lg border bg-card p-4 lg:sticky lg:top-24" data-testid="form-evaluation">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h2 className="font-display font-semibold">{group === 'supervisors' ? 'Supervisor evaluation' : 'Monthly evaluation'}</h2>
          <p className="text-[11px] text-muted-foreground">
            {editable
              ? `Edit the selected month below. Saving updates that ${who}’s monthly evaluation without creating a duplicate.`
              : 'Future monthly evaluations are not open for editing.'}
          </p>
        </div>
      </div>
      <div className="mb-3 flex items-center gap-2 rounded-md border border-dashed bg-accent/50 px-3 py-2 text-[12px]" data-testid="text-entry-month">
        {editable ? <CalendarCheck className="size-4 text-accent-foreground" /> : <Lock className="size-4 text-accent-foreground" />}
        <span className="text-muted-foreground">Month:</span>
        <span className="num font-medium">{month}</span>
        <span className="text-muted-foreground truncate">{monthLabel(month)}</span>
      </div>
      <label className="block text-[12px] font-medium mb-1">{group === 'supervisors' ? 'Supervisor' : 'Employee'}</label>
      <Select value={selectedActive ? String(selectedId) : ''} onValueChange={(v) => pick(Number(v))} disabled={loading || saveEvaluation.isPending}>
        <SelectTrigger data-testid="select-employee"><SelectValue placeholder={`Select a ${who}`} /></SelectTrigger>
        <SelectContent>
          {employees.map((e) => (
            <SelectItem key={e.id} value={String(e.id)}>{e.name}{e.jobPosition ? ` (${e.jobPosition})` : ''} · {shiftLabel(e.shift)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {selectedActive && (
        <p className="mt-1.5 text-[11px]" data-testid="text-existing-status">
          {existing
            ? <span className="text-primary">{existing.source === 'legacy' ? 'Showing totals and averages of earlier records. Saving creates the monthly evaluation.' : 'A monthly evaluation exists. Saving updates it.'}</span>
            : <span className="text-muted-foreground">No evaluation for {monthLabel(month)} yet.</span>}
          {dirty && <span className="block text-accent-foreground font-medium" data-testid="status-unsaved">Unsaved changes</span>}
        </p>
      )}
      <div className="mt-3">
        <CriteriaFields draft={draft} setDraft={setDraft} errors={errors} disabled={!editable || !selectedActive || loading || saveEvaluation.isPending} />
      </div>
      {editable && (
        <Button className="mt-3 w-full" onClick={submit} disabled={saveEvaluation.isPending || !selectedActive || loading} data-testid="button-save-evaluation">
          {saveEvaluation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {existing?.source === 'monthly' ? 'Update monthly evaluation' : 'Save monthly evaluation'}
        </Button>
      )}
    </section>
  );
}
