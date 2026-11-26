import { fmt } from '@/lib/perf';

export const SERIES = '#1F74AD';
const TICKS = [0, 20, 40, 60, 80, 100];

export type HBarItem = { id: string | number; label: string; sub?: string; value: number | null; emptyText?: string };

function Axis() {
  return (
    <div className="grid grid-cols-[minmax(120px,30%)_1fr_64px] gap-3 text-[10px] text-muted-foreground num" aria-hidden>
      <span />
      <div className="relative h-4">
        {TICKS.map((t) => (
          <span key={t} className="absolute top-0" style={{ left: `${t}%`, transform: t === 0 ? 'none' : t === 100 ? 'translateX(-100%)' : 'translateX(-50%)' }}>{t}</span>
        ))}
      </div>
      <span />
    </div>
  );
}

/**
 * Horizontal bar chart built from DOM so every full label wraps and is always
 * visible on screen and in print. Items are split into page-sized chunks with
 * their own axis so long lists paginate cleanly.
 */
export function HBarChart({ items, chunkSize = 22, testId }: { items: HBarItem[]; chunkSize?: number; testId?: string }) {
  const chunks: HBarItem[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) chunks.push(items.slice(i, i + chunkSize));
  return (
    <div className="space-y-4" data-testid={testId}>
      {chunks.map((chunk, ci) => (
        <div key={ci} className="hbar-chunk space-y-1">
          <Axis />
          {chunk.map((it, i) => (
            <div key={it.id} className="hbar-row grid grid-cols-[minmax(120px,30%)_1fr_64px] gap-3 items-center py-0.5" data-testid={`bar-${it.id}`}>
              <div className="text-[12px] leading-tight break-words min-w-0">
                <span className="font-medium">{it.label}</span>
                {it.sub && <span className="block text-[10px] text-muted-foreground">{it.sub}</span>}
              </div>
              <div className="hbar-track relative h-5 rounded-sm border-r border-[hsl(206_22%_88%)]">
                {it.value == null ? (
                  <span className="absolute inset-y-0 left-1 flex items-center text-[10.5px] italic text-muted-foreground">{it.emptyText ?? 'Not evaluated'}</span>
                ) : (
                  <span
                    className="hbar-fill absolute inset-y-0.5 left-0 rounded-r-sm"
                    style={{ width: `${Math.max(0, Math.min(100, it.value))}%`, background: SERIES, animationDelay: `${Math.min(i, 20) * 25}ms` }}
                    title={`${it.label}: ${fmt(it.value)}%`}
                  />
                )}
              </div>
              <div className="num text-[12px] text-right" style={{ color: it.value == null ? undefined : SERIES }}>
                {it.value == null ? <span className="text-muted-foreground">—</span> : `${fmt(it.value, 1)}%`}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
