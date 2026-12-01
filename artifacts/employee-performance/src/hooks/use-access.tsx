import { createContext, useContext, type ReactNode } from 'react';
import type { AccessPermissions, AccessUser } from '@workspace/api-client-react';

export type AccessValue = { user: AccessUser; permissions: AccessPermissions };

const NONE: AccessPermissions = {
  manageUsers: false, editEmployees: false, editSchedules: false, writeEvaluations: false,
  deleteEvaluations: false, viewReports: false, exportReports: false, viewSupervisorEvaluations: false,
};

const Ctx = createContext<AccessValue | null>(null);

export function AccessProvider({ value, children }: { value: AccessValue; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAccess(): AccessValue | null {
  return useContext(Ctx);
}

export function usePermissions(): AccessPermissions {
  return useContext(Ctx)?.permissions ?? NONE;
}

export const ROLE_LABEL: Record<AccessUser['role'], string> = {
  admin: 'Admin', editor: 'Editor', evaluator: 'Evaluator', viewer: 'Viewer',
};

export const ROLE_DESCRIPTION: Record<'editor' | 'evaluator' | 'viewer', string> = {
  editor: 'Edit business data: employees, order, monthly schedules and current or previous monthly evaluations.',
  evaluator: 'Edit monthly schedules and current or previous monthly evaluations. No employee or account management.',
  viewer: 'Read only. Reports, schedules, archive, statistics and exports.',
};

export const STATUS_LABEL: Record<AccessUser['status'], string> = {
  pending: 'Pending approval', invited: 'Awaiting registration', active: 'Active', disabled: 'Disabled', deleted: 'Deletion incomplete',
};
