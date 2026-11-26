import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { monthLabel, shiftMonth, SHIFTS, type ShiftFilter } from '@/lib/perf';
import { cn } from '@/lib/utils';
import { ShiftDot } from './shift-badge';

type Props = {
  month: string;
  onMonth: (m: string) => void;
  shift: ShiftFilter;
  onShift: (s: ShiftFilter) => void;
  search: string;
  onSearch: (s: string) => void;
};

export function FiltersBar({ month, onMonth, shift, onShift, search, onSearch }: Props) {
  const opts: { key: ShiftFilter; label: string }[] = [{ key: 'all', label: 'All' }, ...SHIFTS];
  return (
    <div className="no-print flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2">
      <div className="flex items-center rounded-md border bg-background">
        <Button variant="ghost" size="icon" onClick={() => onMonth(shiftMonth(month, -1))} data-testid="button-prev-month" aria-label="Previous month">
          <ChevronLeft className="size-4" />
        </Button>
        <label className="relative">
          <span className="font-display font-semibold px-2 min-w-[120px] inline-block text-center" data-testid="text-month">{monthLabel(month)}</span>
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && onMonth(e.target.value)}
            className="absolute inset-0 opacity-0 cursor-pointer"
            data-testid="input-month"
            aria-label="Select month"
          />
        </label>
        <Button variant="ghost" size="icon" onClick={() => onMonth(shiftMonth(month, 1))} data-testid="button-next-month" aria-label="Next month">
          <ChevronRight className="size-4" />
        </Button>
      </div>
      <div className="flex rounded-md border bg-background p-0.5">
        {opts.map((o) => (
          <button
            key={o.key}
            onClick={() => onShift(o.key)}
            data-testid={`button-shift-${o.key}`}
            className={cn(
              'flex items-center gap-1.5 rounded px-3 py-1.5 text-sm transition-all',
              shift === o.key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {o.key !== 'all' && <ShiftDot shift={o.key} />}
            {o.label}
          </button>
        ))}
      </div>
      <div className="relative flex-1 min-w-[180px]">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search by employee name" aria-label="Search by employee name" className="pl-9" data-testid="input-search" />
      </div>
    </div>
  );
}
