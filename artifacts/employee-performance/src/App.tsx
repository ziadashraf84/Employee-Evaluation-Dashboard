import { useEffect, useRef, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, SignIn, SignUp, Show, useClerk, useAuth } from '@clerk/react';
import { setAuthTokenGetter } from '@workspace/api-client-react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { useGetCurrentAccess, getGetCurrentAccessQueryKey } from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import ReportPage from '@/pages/report';
import EmployeesPage from '@/pages/employees';
import HistoryPage from '@/pages/history';
import StatisticsPage from '@/pages/statistics';
import UsersPage from '@/pages/users';
import SchedulePage from '@/pages/schedule';
import { AppShell } from '@/components/app-shell';
import { AccessRestricted, AuthCenter, AuthLoading, LandingPage, type RestrictedReason } from '@/components/auth-screens';
import { AccessProvider, useAccess } from '@/hooks/use-access';
import { Redirect, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';

const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || '/'
    : path;
}

if (!clerkPubKey) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file');
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } });

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: 'hsl(204 70% 40%)',
    colorForeground: 'hsl(210 45% 14%)',
    colorMutedForeground: 'hsl(210 15% 38%)',
    colorDanger: 'hsl(4 68% 48%)',
    colorBackground: 'hsl(40 40% 99%)',
    colorInput: 'hsl(40 33% 97%)',
    colorInputForeground: 'hsl(210 45% 14%)',
    colorNeutral: 'hsl(210 45% 14%)',
    fontFamily: "'IBM Plex Sans', sans-serif",
    borderRadius: '0.5rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-[hsl(40_40%_99%)] border border-[hsl(206_22%_84%)] rounded-xl w-[440px] max-w-full overflow-hidden shadow-none',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: "text-[hsl(210_45%_14%)] font-bold text-2xl [font-family:'Readex_Pro',sans-serif]",
    headerSubtitle: 'text-[hsl(210_15%_38%)]',
    socialButtonsBlockButtonText: 'text-[hsl(210_45%_14%)] font-medium',
    formFieldLabel: 'text-[hsl(210_45%_14%)] font-medium',
    footerActionLink: 'text-[hsl(204_70%_36%)] font-semibold hover:text-[hsl(204_70%_28%)]',
    footerActionText: 'text-[hsl(210_15%_38%)]',
    dividerText: 'text-[hsl(210_15%_38%)]',
    identityPreviewEditButton: 'text-[hsl(204_70%_36%)]',
    formFieldSuccessText: 'text-[hsl(158_45%_30%)]',
    alertText: 'text-[hsl(210_45%_14%)]',
    logoBox: 'h-12 justify-center',
    logoImage: 'h-12 w-12',
    socialButtonsBlockButton: 'border border-[hsl(206_22%_80%)] bg-[hsl(40_40%_99%)] hover:bg-[hsl(42_90%_90%)]',
    formButtonPrimary: 'bg-[hsl(204_70%_40%)] text-[hsl(40_40%_98%)] hover:bg-[hsl(204_70%_34%)] font-semibold',
    formFieldInput: 'bg-[hsl(40_33%_97%)] border border-[hsl(206_22%_80%)] text-[hsl(210_45%_14%)]',
    footerAction: 'bg-transparent',
    dividerLine: 'bg-[hsl(206_22%_84%)]',
    alert: 'border border-[hsl(42_92%_56%)] bg-[hsl(42_90%_92%)]',
    otpCodeFieldInput: 'border border-[hsl(206_22%_76%)] text-[hsl(210_45%_14%)]',
    formFieldRow: 'gap-3',
    main: 'gap-5',
  },
};

function SignInPage() {
  return (
    <AuthCenter>
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
    </AuthCenter>
  );
}

function SignUpPage() {
  return (
    <AuthCenter>
      <div className="flex flex-col items-center gap-4 w-full">
        <p className="w-[440px] max-w-full rounded-lg border bg-accent/60 px-4 py-3 text-[12.5px] text-accent-foreground" data-testid="text-signup-notice">
          Create your account and verify your email. Registration currently requires a password. Your account will remain pending until an administrator activates it and assigns your role.
        </p>
        <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
      </div>
    </AuthCenter>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const queryClient = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (
        prevUserIdRef.current !== undefined &&
        prevUserIdRef.current !== userId
      ) {
        queryClient.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, queryClient]);

  return null;
}

function errStatus(e: unknown): number | undefined {
  return typeof e === 'object' && e && 'status' in e ? Number((e as { status: unknown }).status) : undefined;
}

function errReason(e: unknown): RestrictedReason {
  const s = errStatus(e);
  if (s !== 401 && s !== 403) return 'error';
  const data = (e as { data?: unknown }).data;
  const code = data && typeof data === 'object' && 'code' in data ? data.code : undefined;
  if (code === 'pending_approval') return 'pending';
  if (code === 'access_disabled') return 'disabled';
  if (code === 'access_removed' || code === 'identity_removed') return 'removed';
  if (code === 'email_unverified') return 'unverified';
  if (s === 401) return 'session';
  return 'unknown';
}
function ClerkAuthBridge({ children }: { children: ReactNode }) {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) {
      setAuthTokenGetter(null);
      setAuthReady(false);
      return;
    }

    setAuthTokenGetter(() => getToken());
    setAuthReady(true);

    return () => {
      setAuthTokenGetter(null);
      setAuthReady(false);
    };
  }, [getToken, isLoaded, isSignedIn]);

  if (!isLoaded || !isSignedIn || !authReady) {
    return <AuthLoading />;
  }

  return <>{children}</>;
}

/** Gate: business data only renders after GET /api/access/me confirms an active user. */
function AccessGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useGetCurrentAccess({
    query: {
      queryKey: getGetCurrentAccessQueryKey(),
      retry: (count, e) => { const s = errStatus(e); return s !== 401 && s !== 403 && count < 2; },
      refetchInterval: 15_000,
      refetchOnWindowFocus: true,
    },
  });
  const meKey = getGetCurrentAccessQueryKey()[0];
const denied = me.isError || (!!me.data && me.data.user?.status !== 'active');

  // Role downgrade: drop any cached supervisor data as soon as the refreshed access revokes it.
const canSup = !!me.data?.permissions?.viewSupervisorEvaluations;
  useEffect(() => {
    if (!canSup) {
      qc.removeQueries({
        predicate: (q) => q.queryKey.some((k) => !!k && typeof k === 'object' && (k as { group?: unknown }).group === 'supervisors'),
      });
    }
  }, [canSup, qc]);

  useEffect(() => {
    if (denied) {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey });
    }
  }, [denied, qc, meKey]);

  if (me.isError) return <AccessRestricted reason={errReason(me.error)} onRetry={() => me.refetch()} retrying={me.isFetching} />;
  if (me.isLoading || !me.data) return <AuthLoading />;
if (me.data.user?.status !== 'active') {
    return <AccessRestricted reason={me.data.user?.status === 'disabled' ? 'disabled' : 'pending'}
 onRetry={() => me.refetch()} retrying={me.isFetching} />;
  }
  return <AccessProvider value={me.data}>{children}</AccessProvider>;
}

function AdminOnly({ children }: { children: ReactNode }) {
  const access = useAccess();
  if (!access?.permissions.manageUsers) return <Redirect to="/report" />;
  return <>{children}</>;
}

function SupervisorOnly({ children }: { children: ReactNode }) {
  const access = useAccess();
  if (!access?.permissions.viewSupervisorEvaluations) return <Redirect to="/report" />;
  return <>{children}</>;
}

function Protected({ children }: { children: ReactNode }) {
  return (
    <>
      <Show when="signed-in">
  <ClerkAuthBridge>
    <AccessGate>
      <AppShell>
        <RoutedErrorBoundary>{children}</RoutedErrorBoundary>
      </AppShell>
    </AccessGate>
  </ClerkAuthBridge>
</Show>
    </>
  );
}

function HomeRedirect() {
  return (
    <>
      <Show when="signed-in">
        <Redirect to="/report" />
      </Show>
      <Show when="signed-out">
        <LandingPage />
      </Show>
    </>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: 'Sign in to Ashraf Mansour',
            subtitle: 'Use your registered email address',
          },
        },
        signUp: {
          start: {
            title: 'Create your Ashraf Mansour account',
            subtitle: 'Verify your email, then wait for administrator approval',
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <Switch>
            <Route path="/" component={HomeRedirect} />
            <Route path="/sign-in/*?" component={SignInPage} />
            <Route path="/sign-up/*?" component={SignUpPage} />
            <Route path="/report"><Protected><ReportPage key="employees" group="employees" /></Protected></Route>
            <Route path="/supervisors"><Protected><SupervisorOnly><ReportPage key="supervisors" group="supervisors" /></SupervisorOnly></Protected></Route>
            <Route path="/employees"><Protected><EmployeesPage /></Protected></Route>
            <Route path="/history"><Protected><HistoryPage /></Protected></Route>
            <Route path="/schedule"><Protected><SchedulePage /></Protected></Route>
            <Route path="/statistics"><Protected><StatisticsPage /></Protected></Route>
            <Route path="/users"><Protected><AdminOnly><UsersPage /></AdminOnly></Protected></Route>
            <Route><Protected><NotFound /></Protected></Route>
          </Switch>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
