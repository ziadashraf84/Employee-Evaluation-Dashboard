import { shiftLabel } from '@/lib/perf';
import { cn } from '@/lib/utils';

const STYLE: Record<string, string> = {
  morning: 'bg-[hsl(var(--shift-morning))] text-[hsl(30_70%_16%)]',
  evening: 'bg-[hsl(var(--shift-evening))] text-[hsl(40_40%_98%)]',
  night: 'bg-[hsl(var(--shift-night))] text-[hsl(40_40%_98%)]',
};

export function ShiftBadge({ shift, className }: { shift: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center justify-center rounded px-2 py-0.5 text-[11px] font-semibold min-w-[52px]', STYLE[shift], className)}>
      {shiftLabel(shift)}
    </span>
  );
}

export function ShiftDot({ shift }: { shift: string }) {
  return <span className={cn('inline-block size-2.5 rounded-full', STYLE[shift])} />;
}
