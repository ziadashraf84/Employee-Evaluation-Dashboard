type DocumentType = 'report' | 'schedule' | 'archive' | 'statistics';
type AnalyticsEvents = {
  employee_changed: { action: 'created' | 'updated' | 'archived' | 'reordered' };
  evaluation_saved: { mode: 'upsert' | 'update' };
  evaluation_deleted: { source: 'report' };
  schedule_saved: { mode: 'created' | 'updated' };
  export_requested: { document_type: DocumentType; format: 'csv' | 'print' | 'pdf' };
  share_completed: { document_type: 'report' | 'schedule'; method: 'native' };
  share_fallback_shown: { document_type: 'report' | 'schedule' };
};

declare global {
  interface Window {
    umami?: {
      track(name: string, data?: Record<string, string | number | boolean>): void | Promise<unknown>;
    };
  }
}

// Deliberately limited to fixed dimensions: never names, IDs, scores or file contents.
// Replit injects the tracker on published sites; do not load a second tracker here.
export function trackEvent<K extends keyof AnalyticsEvents>(name: K, data: AnalyticsEvents[K]): void {
  if (typeof window === 'undefined') return;
  try {
    const result = window.umami?.track(name, data);
    if (result && typeof result.catch === 'function') {
      void result.catch(() => { /* Analytics must never affect the user's work. */ });
    }
  } catch {
    // Missing/blocked trackers must never interrupt business actions.
  }
}

export function requestPrint(documentType: DocumentType, format: 'print' | 'pdf' = 'print'): void {
  trackEvent('export_requested', { document_type: documentType, format });
  window.print();
}
