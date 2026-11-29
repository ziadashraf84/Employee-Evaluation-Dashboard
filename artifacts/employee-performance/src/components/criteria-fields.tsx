import { CRITERIA, fmt, scoreOf, type CriterionKey } from '@/lib/perf';
import { cn } from '@/lib/utils';

export type EvalDraft = Record<CriterionKey | 'tasks' | 'tickets', string>;

export const emptyDraft = (): EvalDraft => ({
  tasks: '0', tickets: '0', quality: '', communication: '', teamwork: '', initiative: '',
  problemSolving: '', timeManagement: '', compliance: '', achievement: '',
});

export function draftFrom(e: Record<CriterionKey | 'tasks' | 'tickets', number>): EvalDraft {
  const d = emptyDraft();
  (Object.keys(d) as (keyof EvalDraft)[]).forEach((k) => (d[k] = String(e[k])));
  return d;
}

export function validateDraft(d: EvalDraft): { ok: true; value: Record<keyof EvalDraft, number> } | { ok: false; errors: Partial<Record<keyof EvalDraft, string>> } {
  const errors: Partial<Record<keyof EvalDraft, string>> = {};
  const value = {} as Record<keyof EvalDraft, number>;
  (['tasks', 'tickets'] as const).forEach((k) => {
    const n = Number(d[k]);
    if (d[k].trim() === '' || !Number.isInteger(n) || n < 0 || n > 2147483647) errors[k] = 'Whole number from 0';
    value[k] = n;
  });
  CRITERIA.forEach((c) => {
    const n = Number(d[c.key]);
    if (d[c.key].trim() === '' || Number.isNaN(n) || n < 0 || n > 5) errors[c.key] = '0 to 5';
    value[c.key] = n;
  });
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

function NumField({ label, hint, value, error, onChange, id, step, max, disabled }: { label: string; hint: string; value: string; error?: string; onChange: (v: string) => void; id: string; step: string; max?: number; disabled?: boolean }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-[12px] font-medium mb-1">
        {label}
        <span className={cn('text-[10px]', error ? 'text-destructive' : 'text-muted-foreground')}>{error ?? hint}</span>
      </span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        data-testid={`input-${id}`}
        className={cn(
          'num w-full rounded-md border bg-background px-2.5 py-1.5 text-center text-[15px] outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-70 disabled:cursor-not-allowed',
          error && 'border-destructive ring-2 ring-destructive/15',
        )}
      />
    </label>
  );
}

export function CriteriaFields({ draft, setDraft, errors, disabled }: { draft: EvalDraft; setDraft: (d: EvalDraft) => void; errors: Partial<Record<keyof EvalDraft, string>>; disabled?: boolean }) {
  const set = (k: keyof EvalDraft) => (v: string) => setDraft({ ...draft, [k]: v });
  const allFilled = CRITERIA.every((c) => draft[c.key].trim() !== '' && !Number.isNaN(Number(draft[c.key])));
  const preview = allFilled ? scoreOf(Object.fromEntries(CRITERIA.map((c) => [c.key, Math.min(5, Math.max(0, Number(draft[c.key])))])) as Record<CriterionKey, number>) : null;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <NumField id="tasks" label="Tasks" hint="total" step="1" disabled={disabled} value={draft.tasks} error={errors.tasks} onChange={set('tasks')} />
        <NumField id="tickets" label="Tickets" hint="total" step="1" disabled={disabled} value={draft.tickets} error={errors.tickets} onChange={set('tickets')} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {CRITERIA.map((c) => (
          <NumField key={c.key} id={c.key} label={c.short} hint="avg /5" step="0.01" max={5} disabled={disabled} value={draft[c.key]} error={errors[c.key]} onChange={set(c.key)} />
        ))}
      </div>
      <div className="flex items-center justify-between rounded-md bg-secondary px-3 py-2">
        <span className="text-[11px] text-muted-foreground leading-snug"><span className="block text-[12px] font-medium text-foreground">Overall %</span>Criteria average / 5 x 100</span>
        <span className="num text-xl font-semibold text-primary" data-testid="text-score-preview">{preview == null ? '—' : `${fmt(preview)}%`}</span>
      </div>
    </div>
  );
}
