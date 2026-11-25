import { useQueryClient } from '@tanstack/react-query';
import {
  useCreateEmployee, useUpdateEmployee, useDeleteEmployee,
  useSaveEvaluation, useUpdateEvaluation, useDeleteEvaluation,
  getListEmployeesQueryKey, getGetReportQueryKey,
} from '@workspace/api-client-react';

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: getGetReportQueryKey() });
    qc.invalidateQueries({ queryKey: getListEmployeesQueryKey() });
  };
}

export function usePerfMutations() {
  const inv = useInvalidate();
  const opts = { mutation: { onSuccess: inv } };
  return {
    createEmployee: useCreateEmployee(opts),
    updateEmployee: useUpdateEmployee(opts),
    deleteEmployee: useDeleteEmployee(opts),
    saveEvaluation: useSaveEvaluation(opts),
    updateEvaluation: useUpdateEvaluation(opts),
    deleteEvaluation: useDeleteEvaluation(opts),
  };
}

export const REFETCH_MS = 60_000;
