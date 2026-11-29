export function statisticsRangeStart(today: string, range: '6' | '12'): string {
  const date = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - Number(range));
  return date.toISOString().slice(0, 7);
}

// Riyadh is UTC+03 with no DST. Refresh closed-month data at the next rollover,
// not every minute. Cap long waits at the browser's signed 32-bit timer limit.
export function nextStatisticsRefresh(now = new Date()): number {
  const riyadh = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const next = Date.UTC(riyadh.getUTCFullYear(), riyadh.getUTCMonth() + 1, 1) - 3 * 60 * 60 * 1000;
  return Math.min(next - now.getTime() + 1000, 2_147_483_647);
}
