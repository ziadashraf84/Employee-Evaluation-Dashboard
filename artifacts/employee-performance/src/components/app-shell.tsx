import type { ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useClerk } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, BarChart3, CalendarDays, ClipboardCheck, LineChart, LogOut, ShieldCheck, Users } from 'lucide-react';
import { dateLabel, riyadhToday } from '@/lib/perf';
import { cn } from '@/lib/utils';
import { useAccess, ROLE_LABEL } from '@/hooks/use-access';
import { BrandMark, basePath } from '@/components/auth-screens';

const NAV = [
  { href: '/report', label: 'Monthly report', icon: BarChart3, id: 'report', admin: false },
  { href: '/supervisors', label: 'Supervisors', icon: ClipboardCheck, id: 'supervisors', admin: false, sup: true },
  { href: '/schedule', label: 'Monthly Schedule', icon: CalendarDays, id: 'schedule', admin: false },
  { href: '/statistics', label: 'Statistics', icon: LineChart, id: 'statistics', admin: false },
  { href: '/employees', label: 'Employees', icon: Users, id: 'employees', admin: false },
  { href: '/history', label: 'Archive', icon: Archive, id: 'history', admin: false },
  { href: '/users', label: 'Users', icon: ShieldCheck, id: 'users', admin: true },
];

export function AppShell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const access = useAccess();
  const { signOut } = useClerk();
  const qc = useQueryClient();
  const canManage = !!access?.permissions.manageUsers;
  const canSup = !!access?.permissions.viewSupervisorEvaluations;
  const logout = () => { qc.clear(); signOut({ redirectUrl: basePath || '/' }); };
  return (
    <div dir="ltr" className="min-h-[100dvh]">
      <header className="no-print sticky top-0 z-30 bg-sidebar text-sidebar-foreground border-b border-sidebar-border">
        <div className="mx-auto max-w-[1500px] px-4 md:px-6 flex flex-wrap items-center gap-x-6 gap-y-2 py-2.5">
          <Link href="/report" className="flex items-center gap-2.5" data-testid="link-home">
            <BrandMark />
            <span className="leading-tight">
              <span className="block font-display text-lg font-bold">Ashraf Mansour</span>
              <span className="block text-[11px] opacity-70">NOC evaluations and shift roster</span>
            </span>
          </Link>
          <nav className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden order-3 md:order-none w-full md:w-auto">
            {NAV.filter((n) => (!n.admin || canManage) && (!('sup' in n) || canSup)).map((n) => {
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
          <div className="ms-auto flex items-center gap-4">
            <div className="hidden sm:block text-xs opacity-80 text-right" data-testid="text-today">
              <span className="block opacity-70">Today (Riyadh time)</span>
              <span className="num">{dateLabel(riyadhToday())}</span>
            </div>
            {access && (
              <div className="flex items-center gap-2 border-l border-sidebar-border pl-4">
                <div className="text-right leading-tight max-w-[160px]">
                  <span className="block text-[13px] font-medium truncate" data-testid="text-user-name">{access.user.name || access.user.email}</span>
                  <span className="inline-block mt-0.5 rounded-sm bg-sidebar-primary text-sidebar-primary-foreground px-1.5 text-[10.5px] font-semibold uppercase tracking-wide" data-testid="badge-role">{ROLE_LABEL[access.user.role]}</span>
                </div>
                <button type="button" onClick={logout} className="grid place-items-center size-9 rounded-md hover:bg-sidebar-accent" title="Sign out" aria-label="Sign out" data-testid="button-sign-out">
                  <LogOut className="size-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] px-3 md:px-6 py-5 md:py-7">{children}</main>
    </div>
  );
}
