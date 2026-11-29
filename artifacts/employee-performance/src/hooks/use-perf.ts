import { useQueryClient } from '@tanstack/react-query';
import {
  useCreateEmployee, useUpdateEmployee, useDeleteEmployee, useReorderEmployees,
  useSaveEvaluation, useUpdateEvaluation, useDeleteEvaluation,
  getListEmployeesQueryKey, getGetReportQueryKey, getGetStatisticsQueryKey, getGetReportDatesQueryKey,
} from '@workspace/api-client-react';

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: getGetReportQueryKey() });
    qc.invalidateQueries({ queryKey: getGetReportDatesQueryKey() });
    qc.invalidateQueries({ queryKey: getListEmployeesQueryKey() });
    qc.invalidateQueries({ queryKey: getGetStatisticsQueryKey() });
  };
}

export function usePerfMutations() {
  const inv = useInvalidate();
  const opts = { mutation: { onSuccess: inv } };
  return {
    createEmployee: useCreateEmployee(opts),
    updateEmployee: useUpdateEmployee(opts),
    deleteEmployee: useDeleteEmployee(opts),
    reorderEmployees: useReorderEmployees(opts),
    saveEvaluation: useSaveEvaluation(opts),
    updateEvaluation: useUpdateEvaluation(opts),
    deleteEvaluation: useDeleteEvaluation(opts),
  };
}

export const REFETCH_MS = 60_000;
