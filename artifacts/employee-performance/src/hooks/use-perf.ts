import { useQueryClient } from '@tanstack/react-query';
import { trackEvent } from '@/lib/analytics';
import {
  useCreateEmployee, useUpdateEmployee, useDeleteEmployee, useReorderEmployees,
  useSaveEvaluation, useUpdateEvaluation, useDeleteEvaluation,
  getListEmployeesQueryKey, getGetReportQueryKey, getGetStatisticsQueryKey, getGetReportDatesQueryKey, getGetMonthlyScheduleQueryKey,
} from '@workspace/api-client-react';

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: getGetReportQueryKey() });
    qc.invalidateQueries({ queryKey: getGetReportDatesQueryKey() });
    qc.invalidateQueries({ queryKey: getListEmployeesQueryKey() });
    qc.invalidateQueries({ queryKey: getGetStatisticsQueryKey() });
    qc.invalidateQueries({ queryKey: getGetMonthlyScheduleQueryKey() });
  };
}

export function usePerfMutations() {
  const inv = useInvalidate();
  const employeeOpts = (action: 'created' | 'updated' | 'archived' | 'reordered') => ({
    mutation: { onSuccess: () => { trackEvent('employee_changed', { action }); inv(); } },
  });
  const evaluationOpts = (mode: 'upsert' | 'update') => ({
    mutation: { onSuccess: () => { trackEvent('evaluation_saved', { mode }); inv(); } },
  });
  return {
    createEmployee: useCreateEmployee(employeeOpts('created')),
    updateEmployee: useUpdateEmployee(employeeOpts('updated')),
    deleteEmployee: useDeleteEmployee(employeeOpts('archived')),
    reorderEmployees: useReorderEmployees(employeeOpts('reordered')),
    saveEvaluation: useSaveEvaluation(evaluationOpts('upsert')),
    updateEvaluation: useUpdateEvaluation(evaluationOpts('update')),
    deleteEvaluation: useDeleteEvaluation({ mutation: { onSuccess: () => {
      trackEvent('evaluation_deleted', { source: 'report' }); inv();
    } } }),
  };
}

export const REFETCH_MS = 60_000;
