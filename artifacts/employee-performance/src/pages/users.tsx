import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useListAccessUsers, getListAccessUsersQueryKey, getGetCurrentAccessQueryKey,
  useUpdateAccessUser, useDeleteAccessUser,
  type AccessUser, type AssignableRole,
} from '@workspace/api-client-react';
import { Loader2, Lock, Power, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
  const update = useUpdateAccessUser({ mutation: { onSuccess: refresh } });
  const remove = useDeleteAccessUser({ mutation: { onSettled: refresh } });

  const [approvalRole, setApprovalRole] = useState<AssignableRole | ''>('');
  const [filter, setFilter] = useState('all');
  const [pending, setPending] = useState<Pending | null>(null);

  const activate = (user: AccessUser) => {
    setApprovalRole(user.status === 'disabled' ? user.role as AssignableRole : '');
    setPending({ kind: 'enable', user, enabled: true });
  };

  const confirm = () => {
    if (!pending) return;
    const p = pending;
    if (p.kind === 'delete') {
      if (remove.isPending) return;
      remove.mutate({ id: p.user.id }, {
        onSuccess: () => {
          setPending(null);
          toast({ title: 'User permanently deleted', description: `${p.user.name}'s account and sign-in identity were deleted. The email can be used again. Employee records and evaluations are kept.` });
        },
        onError: (err) => toast({ title: 'Could not delete user', description: errMsg(err), variant: 'destructive' }),
      });
      return;
    }
    if (p.kind === 'enable' && p.enabled && !approvalRole) return;
    const data = p.kind === 'role' ? { role: p.role } : p.enabled ? { enabled: true, role: approvalRole as AssignableRole } : { enabled: false };
    update.mutate({ id: p.user.id, data }, {
      onSuccess: () => toast({ title: p.kind === 'role' ? 'Role updated' : p.enabled ? 'Account activated' : 'Access disabled', description: p.user.email }),
      onError: (err) => toast({ title: 'Could not update', description: errMsg(err), variant: 'destructive' }),
    });
    setPending(null);
  };

  const users = list.data ?? [];
  const visible = users.filter(u => filter === 'all' || u.status === filter);
  const pendingCount = users.filter(u => u.status === 'pending').length;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[12px] text-muted-foreground">Administration</p>
        <h1 className="font-display text-2xl md:text-3xl font-bold">Users and access</h1>
        <p className="text-sm text-muted-foreground">Review verified registrations, choose a role and activate access. Only active accounts can open the ledger.</p>
      </div>

      <div className="rounded-lg border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><ShieldCheck className="size-6 text-primary" />
          <div><p className="font-semibold" data-testid="text-pending-count">{pendingCount} awaiting approval</p>
            <p className="text-sm text-muted-foreground">Users register from the home page. No invitation emails are needed.</p></div>
        </div>
        <select aria-label="Filter users by status" data-testid="select-user-status" value={filter} onChange={e => setFilter(e.target.value)} className="rounded-md border bg-background px-3 py-2 text-sm">
          <option value="all">All users</option><option value="pending">Pending approval</option><option value="active">Active</option><option value="disabled">Disabled</option><option value="invited">Awaiting registration</option><option value="deleted">Deletion incomplete</option>
        </select>
      </div>

        <div className="space-y-2 min-w-0">
          {list.isError ? (
            <ErrorPanel error={list.error} onRetry={() => list.refetch()} />
          ) : list.isLoading ? (
            <TableSkeleton rows={5} />
          ) : visible.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-card p-10 text-center" data-testid="status-empty-users">
              <div className="font-display font-semibold">No matching users</div>
              <p className="text-sm text-muted-foreground mt-1">New verified registrations will appear here for approval.</p>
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
                  {visible.map((u) => {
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
                            (u.status === 'pending' || u.status === 'invited') && 'bg-accent text-accent-foreground',
                            u.status === 'disabled' && 'bg-muted text-muted-foreground line-through')} data-testid={`status-user-${u.id}`}>{STATUS_LABEL[u.status]}</span>
                        </td>
                        <td className="px-2 py-2 text-center">
                          {locked ? (
                            <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold" data-testid={`text-role-${u.id}`}><Lock className="size-3.5" /> {u.isOwner ? 'Owner' : ROLE_LABEL[u.role]}</span>
                          ) : u.status === 'deleted' ? (
                            <span className="text-xs text-destructive">Access blocked</span>
                          ) : u.status === 'pending' || u.status === 'invited' ? (
                            <span className="text-xs text-muted-foreground" data-testid={`text-role-${u.id}`}>Assigned on approval</span>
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
                              {u.status === 'pending' && (
                                <Button size="sm" disabled={update.isPending || remove.isPending}
                                  onClick={() => activate(u)} data-testid={`button-approve-user-${u.id}`}><ShieldCheck className="size-3.5" /> Approve</Button>
                              )}
                              {u.status === 'invited' && <p className="text-xs text-muted-foreground">User must register and verify their email first.</p>}
                              {u.status !== 'invited' && u.status !== 'deleted' && (
                              <Button size="sm" variant="outline" className={u.status === 'disabled' ? '' : 'text-destructive'} disabled={update.isPending || remove.isPending}
                                onClick={() => u.status === 'disabled' ? activate(u) : setPending({ kind: 'enable', user: u, enabled: false })} data-testid={`button-toggle-access-${u.id}`}>
                                <Power className="size-3.5" /> {u.status === 'disabled' ? 'Re-enable' : 'Disable'}
                              </Button>
                              )}
                              <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                disabled={remove.isPending || update.isPending}
                                onClick={() => setPending({ kind: 'delete', user: u })} data-testid={`button-delete-user-${u.id}`}
                                aria-label={`Delete ${u.name}`}>
                                <Trash2 className="size-3.5" /> {u.status === 'deleted' ? 'Retry delete' : 'Delete'}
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
          <p className="text-[11.5px] text-muted-foreground">Roles: Editor edits all business data. Evaluator edits monthly schedules and current or previous evaluations, without managing employees or accounts. Viewer is read only. Every approved role can read, print, share and export reports.</p>
        </div>
      <AlertDialog open={!!pending} onOpenChange={(o) => !o && !remove.isPending && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.kind === 'delete' ? `Delete ${pending.user.name}?` : pending?.kind === 'role' ? `Change ${pending.user.name} to ${ROLE_LABEL[pending.role]}?` : pending?.enabled ? `Activate access for ${pending?.user.name}?` : `Disable access for ${pending?.user.name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === 'delete'
                ? `This permanently deletes ${pending.user.email} from the application database AND the sign-in system, ending their sessions and freeing the email for a new account. This cannot be undone. Employee records and evaluations are kept. Any new account must verify its email and await administrator approval again. Choose Disable instead if you only want to temporarily block access.`
                : pending?.kind === 'role' ? ROLE_DESCRIPTION[pending.role] : pending?.enabled ? 'Choose the role to grant. Confirming activates this account and allows access with the selected permissions.' : 'They will lose access to all reports and data. Their past evaluations are kept.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pending?.kind === 'enable' && pending.enabled && (
            <div className="space-y-2">
              <label htmlFor="approval-role" className="text-sm font-medium">Role to grant</label>
              <select id="approval-role" data-testid="select-approval-role" value={approvalRole} onChange={e => setApprovalRole(e.target.value as AssignableRole | '')} className="w-full rounded-md border bg-background px-3 py-2 text-sm">
                <option value="" disabled>Choose a role</option>{ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>
              {approvalRole && <p className="text-sm text-muted-foreground">{ROLE_DESCRIPTION[approvalRole]}</p>}
            </div>
          )}
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={remove.isPending} data-testid="button-cancel-user-change">Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={remove.isPending || (pending?.kind === 'enable' && pending.enabled && !approvalRole)}
              className={pending?.kind === 'delete' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : undefined}
              onClick={(e) => { if (pending?.kind === 'delete') e.preventDefault(); confirm(); }} data-testid="button-confirm-user-change">
              {remove.isPending ? <><Loader2 className="size-4 animate-spin" /> Deleting…</> : pending?.kind === 'delete' ? 'Delete user' : pending?.kind === 'enable' && pending.enabled ? 'Activate account' : 'Confirm'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
