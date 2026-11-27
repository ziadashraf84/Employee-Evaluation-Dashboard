import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useListAccessUsers, getListAccessUsersQueryKey, getGetCurrentAccessQueryKey,
  useInviteAccessUser, useUpdateAccessUser, useResendAccessInvitation, useDeleteAccessUser,
  type AccessUser, type AssignableRole,
} from '@workspace/api-client-react';
import { Loader2, Lock, MailPlus, Power, RotateCw, Send, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ErrorPanel, TableSkeleton } from '@/components/states';
import { useToast } from '@/hooks/use-toast';
import { useAccess, ROLE_DESCRIPTION, ROLE_LABEL, STATUS_LABEL } from '@/hooks/use-access';
import { errMsg } from '@/lib/perf';
import { cn } from '@/lib/utils';

const ROLES: AssignableRole[] = ['editor', 'evaluator', 'viewer'];

type Pending =
  | { kind: 'role'; user: AccessUser; role: AssignableRole }
  | { kind: 'delete'; user: AccessUser }
  | { kind: 'enable'; user: AccessUser; enabled: boolean };

export default function UsersPage() {
  const me = useAccess();
  const qc = useQueryClient();
  const { toast } = useToast();
  const list = useListAccessUsers({ query: { queryKey: getListAccessUsersQueryKey(), refetchInterval: 15_000 } });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: getListAccessUsersQueryKey() });
    qc.invalidateQueries({ queryKey: getGetCurrentAccessQueryKey() });
  };
  const invite = useInviteAccessUser({ mutation: { onSettled: refresh } });
  const update = useUpdateAccessUser({ mutation: { onSuccess: refresh } });
  const resend = useResendAccessInvitation({ mutation: { onSuccess: refresh } });
  const remove = useDeleteAccessUser({ mutation: { onSuccess: refresh } });

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AssignableRole>('viewer');
  const [formErr, setFormErr] = useState('');
  const [lastResult, setLastResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const submit = () => {
    const n = name.trim(); const e = email.trim();
    if (!n || n.length > 120) return setFormErr('Name is required (up to 120 characters).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 254) return setFormErr('Enter a valid email address.');
    setFormErr('');
    invite.mutate({ data: { name: n, email: e, role } }, {
      onSuccess: (r) => {
        const text = r.message || (r.delivery === 'email_sent' ? `Invitation email sent to ${r.user.email}.` : `${r.user.email} already has an account and can sign in now.`);
        setLastResult({ ok: true, text });
        toast({ title: r.delivery === 'email_sent' ? 'Invitation sent' : 'Access granted', description: text });
        setName(''); setEmail('');
      },
      onError: (err) => { setLastResult({ ok: false, text: errMsg(err) }); toast({ title: 'Invitation failed', description: errMsg(err), variant: 'destructive' }); },
    });
  };

  const confirm = () => {
    if (!pending) return;
    const p = pending;
    if (p.kind === 'delete') {
      if (remove.isPending) return;
      remove.mutate({ id: p.user.id }, {
        onSuccess: () => {
          setPending(null);
          toast({ title: 'User deleted', description: `${p.user.name} no longer has workspace access. Employee records and evaluations are kept.` });
        },
        onError: (err) => toast({ title: 'Could not delete user', description: errMsg(err), variant: 'destructive' }),
      });
      return;
    }
    const data = p.kind === 'role' ? { role: p.role } : { enabled: p.enabled };
    update.mutate({ id: p.user.id, data }, {
      onSuccess: () => toast({ title: p.kind === 'role' ? 'Role updated' : p.enabled ? 'Access re-enabled' : 'Access disabled', description: p.user.email }),
      onError: (err) => toast({ title: 'Could not update', description: errMsg(err), variant: 'destructive' }),
    });
    setPending(null);
  };

  const doResend = (u: AccessUser) => resend.mutate({ id: u.id }, {
    onSuccess: (r) => toast({ title: 'Invitation resent', description: r.message || u.email }),
    onError: (err) => toast({ title: 'Could not resend', description: errMsg(err), variant: 'destructive' }),
  });

  const users = list.data ?? [];

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[12px] text-muted-foreground">Administration</p>
        <h1 className="font-display text-2xl md:text-3xl font-bold">Users and access</h1>
        <p className="text-sm text-muted-foreground">Only people on this list can open the ledger. Changes take effect within 15 seconds.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)] items-start">
        <form className="rounded-lg border bg-card p-4 space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }} data-testid="form-invite">
          <div className="flex items-center gap-2"><MailPlus className="size-4 text-primary" /><h2 className="font-display font-semibold">Invite a person</h2></div>
          <div>
            <label className="text-sm font-medium" htmlFor="invite-name">Name</label>
            <Input id="invite-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="mt-1" data-testid="input-invite-name" />
          </div>
          <div>
            <label className="text-sm font-medium" htmlFor="invite-email">Email</label>
            <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} className="mt-1" data-testid="input-invite-email" />
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Role</legend>
            <div className="mt-1 space-y-2">
              {ROLES.map((r) => (
                <button type="button" key={r} onClick={() => setRole(r)} aria-pressed={role === r} data-testid={`button-invite-role-${r}`}
                  className={cn('w-full text-left rounded-md border px-3 py-2 transition-colors', role === r ? 'border-primary ring-2 ring-primary/20 bg-secondary' : 'hover:bg-muted')}>
                  <span className="block text-sm font-semibold">{ROLE_LABEL[r]}</span>
                  <span className="block text-[12px] text-muted-foreground">{ROLE_DESCRIPTION[r]}</span>
                </button>
              ))}
            </div>
          </fieldset>
          {formErr && <p className="text-[12px] text-destructive" data-testid="text-invite-error">{formErr}</p>}
          <Button type="submit" className="w-full" disabled={invite.isPending} data-testid="button-send-invite">
            {invite.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Send invitation
          </Button>
          {lastResult && (
            <p className={cn('text-[12.5px] rounded-md px-3 py-2 border', lastResult.ok ? 'bg-accent/60 text-accent-foreground' : 'border-destructive text-destructive')} data-testid="status-invite-result">{lastResult.text}</p>
          )}
        </form>

        <div className="space-y-2 min-w-0">
          {list.isError ? (
            <ErrorPanel error={list.error} onRetry={() => list.refetch()} />
          ) : list.isLoading ? (
            <TableSkeleton rows={5} />
          ) : users.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-card p-10 text-center" data-testid="status-empty-users">
              <div className="font-display font-semibold">No users yet</div>
              <p className="text-sm text-muted-foreground mt-1">Invite your first colleague with the form.</p>
            </div>
          ) : (
            <div className="rounded-lg border bg-card overflow-x-auto">
              <table className="sheet-table w-full min-w-[720px] border-collapse text-sm" data-testid="table-users">
                <thead>
                  <tr className="bg-[hsl(210_52%_17%)] text-[hsl(40_30%_94%)] text-[12px]">
                    <th className="px-3 py-2 text-left">Person</th>
                    <th className="px-2 py-2 w-28">Status</th>
                    <th className="px-2 py-2 w-48">Role</th>
                    <th className="px-2 py-2 w-56">Access</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const self = me?.user.id === u.id;
                    const locked = u.isOwner || u.role === 'admin' || self;
                    return (
                      <tr key={u.id} data-testid={`row-user-${u.id}`}>
                        <td className="px-3 py-2">
                          <div className="font-medium break-words">{u.name}{self && <span className="text-muted-foreground font-normal"> (you)</span>}</div>
                          <div className="num text-[12px] text-muted-foreground break-all">{u.email}</div>
                        </td>
                        <td className="text-center">
                          <span className={cn('inline-block rounded-sm px-2 py-0.5 text-[11px] font-semibold',
                            u.status === 'active' && 'bg-[hsl(158_45%_40%/.15)] text-[hsl(158_45%_26%)]',
                            u.status === 'invited' && 'bg-accent text-accent-foreground',
                            u.status === 'disabled' && 'bg-muted text-muted-foreground line-through')} data-testid={`status-user-${u.id}`}>{STATUS_LABEL[u.status]}</span>
                        </td>
                        <td className="px-2 py-2 text-center">
                          {locked ? (
                            <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold" data-testid={`text-role-${u.id}`}><Lock className="size-3.5" /> {u.isOwner ? 'Owner' : ROLE_LABEL[u.role]}</span>
                          ) : (
                            <select
                              value={u.role}
                              disabled={update.isPending || remove.isPending}
                              onChange={(e) => setPending({ kind: 'role', user: u, role: e.target.value as AssignableRole })}
                              className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                              aria-label={`Role for ${u.name}`}
                              data-testid={`select-role-${u.id}`}
                            >
                              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                            </select>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          {locked ? (
                            <p className="text-[11.5px] text-muted-foreground">{u.isOwner ? 'Workspace owner. Cannot be changed, disabled or deleted here.' : self ? 'Your account is protected from changes and deletion here.' : 'Administrator. Protected.'}</p>
                          ) : (
                            <div className="flex flex-wrap justify-center gap-1.5">
                              {u.status === 'invited' && (
                                <Button size="sm" variant="outline" disabled={resend.isPending || remove.isPending} onClick={() => doResend(u)} data-testid={`button-resend-${u.id}`}><RotateCw className="size-3.5" /> Resend</Button>
                              )}
                              <Button size="sm" variant="outline" className={u.status === 'disabled' ? '' : 'text-destructive'} disabled={update.isPending || remove.isPending}
                                onClick={() => setPending({ kind: 'enable', user: u, enabled: u.status === 'disabled' })} data-testid={`button-toggle-access-${u.id}`}>
                                <Power className="size-3.5" /> {u.status === 'disabled' ? 'Re-enable' : 'Disable'}
                              </Button>
                              <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                disabled={remove.isPending || update.isPending || resend.isPending}
                                onClick={() => setPending({ kind: 'delete', user: u })} data-testid={`button-delete-user-${u.id}`}
                                aria-label={`Delete ${u.name}`}>
                                <Trash2 className="size-3.5" /> Delete
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[11.5px] text-muted-foreground">Roles: Editor edits all business data. Evaluator records today's evaluations. Viewer is read only. Every role can read, print and export reports. Past records are read-only for everyone.</p>
        </div>
      </div>

      <AlertDialog open={!!pending} onOpenChange={(o) => !o && !remove.isPending && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.kind === 'delete' ? `Delete ${pending.user.name}?` : pending?.kind === 'role' ? `Change ${pending.user.name} to ${ROLE_LABEL[pending.role]}?` : pending?.enabled ? `Re-enable access for ${pending?.user.name}?` : `Disable access for ${pending?.user.name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === 'delete'
                ? `This permanently removes ${pending.user.email} from this workspace's user list and immediately revokes access. Employee records and evaluations are kept. Their sign-in account is not deleted. To give access again, send a new invitation. You can disable access instead for a reversible change.`
                : pending?.kind === 'role' ? ROLE_DESCRIPTION[pending.role] : pending?.enabled ? 'They will be able to open the ledger again with their previous role.' : 'They will immediately lose access to all reports and data. Their past evaluations are kept.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={remove.isPending} data-testid="button-cancel-user-change">Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={remove.isPending}
              className={pending?.kind === 'delete' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : undefined}
              onClick={(e) => { if (pending?.kind === 'delete') e.preventDefault(); confirm(); }} data-testid="button-confirm-user-change">
              {remove.isPending ? <><Loader2 className="size-4 animate-spin" /> Deleting…</> : pending?.kind === 'delete' ? 'Delete user' : 'Confirm'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
