import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { useClerk, useUser } from '@clerk/react';
import { Archive, BarChart3, KeyRound, Lock, LogOut, RotateCw, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function BrandMark({ className = 'size-9' }: { className?: string }) {
  return <img src={`${basePath}/logo.svg`} alt="Ada" className={className} />;
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div dir="ltr" className="min-h-[100dvh] flex flex-col">
      <header className="bg-sidebar text-sidebar-foreground border-b border-sidebar-border">
        <div className="mx-auto max-w-[1200px] px-4 md:px-6 py-3 flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2.5" data-testid="link-landing-home">
            <BrandMark />
            <span className="leading-tight">
              <span className="block font-display text-lg font-bold">Ada</span>
              <span className="block text-[11px] opacity-70">Supervisor evaluation ledger</span>
            </span>
          </Link>
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}

export function LandingPage() {
  return (
    <Frame>
      <section className="mx-auto max-w-[1200px] px-4 md:px-6 py-14 md:py-24 grid gap-12 md:grid-cols-[1.2fr_1fr] items-center">
        <div className="rise">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent text-accent-foreground px-3 py-1 text-[12px] font-medium">
            <Lock className="size-3.5" /> Private workspace
          </span>
          <h1 className="font-display text-4xl md:text-6xl font-bold mt-5 leading-[1.05]">
            Every shift, <span className="text-primary">on the record.</span>
          </h1>
          <p className="text-muted-foreground mt-5 max-w-lg text-[15px] leading-relaxed">
            Ada is the evaluation ledger supervisors keep for their teams: daily scores, monthly reports and a read-only archive.
            Access is by invitation. Sign in with the email address your administrator invited.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/sign-in" className="inline-flex items-center gap-2 rounded-md bg-primary text-primary-foreground px-5 py-2.5 text-sm font-semibold hover:opacity-90" data-testid="link-sign-in">
              <KeyRound className="size-4" /> Sign in
            </Link>
            <Link href="/sign-up" className="inline-flex items-center gap-2 rounded-md border-2 border-[hsl(var(--sidebar-primary))] bg-card px-5 py-2.5 text-sm font-semibold hover:bg-accent" data-testid="link-sign-up">
              Create account
            </Link>
          </div>
          <p className="text-[12px] text-muted-foreground mt-4">Creating an account does not grant access to data. Only invited emails can open the ledger.</p>
        </div>
        <div className="rise rounded-xl border bg-card p-5 space-y-3" style={{ animationDelay: '120ms' }}>
          {[
            { icon: BarChart3, t: 'Monthly reports', d: 'Scores, tasks and tickets per employee, ready to print or export.' },
            { icon: Archive, t: 'Read-only archive', d: 'Past days are locked. Nobody rewrites history, including admins.' },
            { icon: Users, t: 'Roles that fit the floor', d: 'Editors manage the roster, evaluators record today, viewers read.' },
            { icon: ShieldCheck, t: 'Controlled access', d: 'Administrators invite people by email and can revoke access at any time.' },
          ].map((f) => (
            <div key={f.t} className="flex gap-3 rounded-lg border bg-background/60 p-3">
              <span className="grid place-items-center size-9 shrink-0 rounded-md bg-sidebar text-sidebar-primary"><f.icon className="size-4" /></span>
              <div>
                <div className="font-display font-semibold text-[15px]">{f.t}</div>
                <p className="text-[12.5px] text-muted-foreground">{f.d}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </Frame>
  );
}

export function AuthCenter({ children }: { children: ReactNode }) {
  return (
    <Frame>
      <div className="flex justify-center px-4 py-10 md:py-16">{children}</div>
    </Frame>
  );
}

export function AuthLoading() {
  return (
    <div dir="ltr" className="min-h-[100dvh]" data-testid="status-auth-loading">
      <div className="h-[58px] bg-sidebar" />
      <div className="mx-auto max-w-[1500px] px-4 md:px-6 py-7 space-y-4">
        <Skeleton className="h-9 w-72" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[78px]" />)}</div>
        <Skeleton className="h-[320px]" />
      </div>
    </div>
  );
}

export type RestrictedReason = 'unknown' | 'invited' | 'disabled' | 'error';

export function AccessRestricted({ reason, onRetry, retrying }: { reason: RestrictedReason; onRetry: () => void; retrying?: boolean }) {
  const { signOut } = useClerk();
  const { user } = useUser();
  const email = user?.primaryEmailAddress?.emailAddress;
  const copy: Record<RestrictedReason, { t: string; d: string }> = {
    unknown: { t: 'This account has not been invited', d: 'You are signed in, but this email address is not on the access list. Contact your Ada administrator and ask them to invite this exact email address.' },
    invited: { t: 'Invitation not yet confirmed', d: 'Your invitation exists, but this account is not verified for it yet. Sign in with the invited email address and verify it, then try again. If the problem continues, contact your administrator.' },
    disabled: { t: 'Access has been disabled', d: 'An administrator has turned off access for this account. Contact your administrator if you believe this is a mistake.' },
    error: { t: 'Access could not be confirmed', d: 'Ada could not verify your permissions right now. No data is shown until access is confirmed. Try again in a moment.' },
  };
  const c = copy[reason];
  return (
    <AuthCenter>
      <div className="w-[480px] max-w-full rounded-xl border bg-card p-6 rise" data-testid="status-access-restricted">
        <span className="grid place-items-center size-11 rounded-md bg-accent text-accent-foreground"><Lock className="size-5" /></span>
        <p className="text-[12px] text-muted-foreground mt-4">Access restricted</p>
        <h1 className="font-display text-2xl font-bold" data-testid="text-restricted-title">{c.t}</h1>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{c.d}</p>
        {email && <p className="text-[12.5px] mt-3">Signed in as <span className="num" data-testid="text-restricted-email">{email}</span></p>}
        <div className="mt-6 flex flex-wrap gap-2">
          <Button onClick={onRetry} disabled={retrying} data-testid="button-retry-access"><RotateCw className={retrying ? 'size-4 animate-spin' : 'size-4'} /> Try again</Button>
          <Button variant="outline" onClick={() => signOut({ redirectUrl: basePath || '/' })} data-testid="button-restricted-sign-out"><LogOut className="size-4" /> Sign out</Button>
        </div>
      </div>
    </AuthCenter>
  );
}
