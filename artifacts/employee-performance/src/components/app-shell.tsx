import type { ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { BarChart3, CalendarClock, Users } from 'lucide-react';
import { dateLabel, riyadhToday } from '@/lib/perf';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/', label: 'التقرير الشهري', icon: BarChart3, id: 'report' },
  { href: '/employees', label: 'الموظفون', icon: Users, id: 'employees' },
  { href: '/history', label: 'سجل التقييمات', icon: CalendarClock, id: 'history' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  return (
    <div dir="rtl" className="min-h-[100dvh]">
      <header className="no-print sticky top-0 z-30 bg-sidebar text-sidebar-foreground border-b border-sidebar-border">
        <div className="mx-auto max-w-[1500px] px-4 md:px-6 flex flex-wrap items-center gap-x-6 gap-y-2 py-2.5">
          <Link href="/" className="flex items-center gap-2.5" data-testid="link-home">
            <span className="grid place-items-center size-9 rounded-md bg-sidebar-primary text-sidebar-primary-foreground font-display text-lg font-bold">أ</span>
            <span className="leading-tight">
              <span className="block font-display text-lg font-bold">أداء</span>
              <span className="block text-[11px] opacity-70">دفتر تقييم المشرف</span>
            </span>
          </Link>
          <nav className="flex gap-1 overflow-x-auto order-3 md:order-none w-full md:w-auto">
            {NAV.map((n) => {
              const active = loc === n.href;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  data-testid={`link-${n.id}`}
                  className={cn(
                    'relative flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors',
                    active ? 'bg-sidebar-accent text-sidebar-primary' : 'opacity-80 hover:opacity-100 hover:bg-sidebar-accent/60',
                  )}
                >
                  <n.icon className="size-4" />
                  {n.label}
                  {active && <span className="absolute inset-x-3 -bottom-[11px] h-[3px] rounded-full bg-sidebar-primary" />}
                </Link>
              );
            })}
          </nav>
          <div className="ms-auto text-xs opacity-80 text-left" data-testid="text-today">
            <span className="block opacity-70">اليوم (توقيت الرياض)</span>
            <span className="num">{dateLabel(riyadhToday())}</span>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] px-3 md:px-6 py-5 md:py-7">{children}</main>
    </div>
  );
}
