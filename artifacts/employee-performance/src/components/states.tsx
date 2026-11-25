import { AlertTriangle, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { errMsg } from '@/lib/perf';

export function ErrorPanel({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-5 flex flex-wrap items-center gap-3" data-testid="status-error">
      <AlertTriangle className="size-5 text-destructive" />
      <div className="flex-1">
        <div className="font-semibold">تعذر تحميل البيانات</div>
        <div className="text-sm text-muted-foreground">{errMsg(error)}</div>
      </div>
      <Button variant="outline" onClick={onRetry} data-testid="button-retry"><RotateCw className="size-4" /> إعادة المحاولة</Button>
    </div>
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="rounded-lg border bg-card p-3 space-y-2">
      <Skeleton className="h-9 w-full" />
      {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-7 w-full" style={{ opacity: 1 - i * 0.08 }} />)}
    </div>
  );
}
