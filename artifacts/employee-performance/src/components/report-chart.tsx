import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmt, shiftLabel, type Row } from '@/lib/perf';

const SERIES = '#1F74AD';

export function ReportChart({ rows }: { rows: Row[] }) {
  const data = rows.map((r) => ({ name: r.employee.name, shift: r.employee.shift, score: r.score == null ? null : Number(r.score.toFixed(2)), days: r.days }));
  const any = data.some((d) => d.score != null);
  return (
    <div className="avoid-break rounded-lg border bg-card p-4 print-flat" data-testid="chart-report">
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <h2 className="font-display font-semibold">الأداء العام لكل موظف (%)</h2>
        <span className="text-[11px] text-muted-foreground">متوسط النسبة اليومية خلال الفترة، المحور 0 إلى 100</span>
      </div>
      {!any ? (
        <div className="h-[260px] grid place-items-center text-sm text-muted-foreground border border-dashed rounded-md">
          لا توجد تقييمات ضمن الفلاتر الحالية، فلا أعمدة لعرضها.
        </div>
      ) : (
        <div dir="ltr" className="h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 22, right: 8, left: -12, bottom: 4 }}>
              <CartesianGrid vertical={false} stroke="hsl(206 22% 88%)" />
              <XAxis dataKey="name" reversed interval={0} angle={-35} textAnchor="end" height={86} tick={{ fontSize: 11, fill: 'hsl(210 20% 35%)' }} />
              <YAxis domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} orientation="right" tick={{ fontSize: 11 }} />
              <Tooltip
                cursor={{ fill: 'hsl(42 90% 90% / .6)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload as (typeof data)[number];
                  return (
                    <div dir="rtl" className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
                      <div className="font-semibold">{p.name}</div>
                      <div className="text-muted-foreground">{shiftLabel(p.shift)} · {p.days} يوم تقييم</div>
                      <div className="num mt-1 text-[13px]" style={{ color: SERIES }}>{p.score == null ? 'لا يوجد تقييم' : `${fmt(p.score)}%`}</div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="score" fill={SERIES} radius={[3, 3, 0, 0]} maxBarSize={34} isAnimationActive>
                <LabelList dataKey="score" position="top" formatter={(v: number) => (v == null ? '' : v.toFixed(1))} style={{ fontSize: 10, fill: 'hsl(210 45% 20%)', fontFamily: 'IBM Plex Mono' }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
