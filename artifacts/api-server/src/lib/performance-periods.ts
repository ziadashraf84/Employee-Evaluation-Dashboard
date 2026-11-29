// Calendar-only dates remain strings; UTC arithmetic avoids host timezone changes.
export function offsetMonth(month: string, offset: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function statisticsPeriod(today: string, range: "6" | "12" | "all") {
  const month = today.slice(0, 7);
  return {
    end: `${month}-01`,
    // One additional calendar month is returned solely for comparisons.
    start: range === "all" ? undefined : `${offsetMonth(month, -Number(range) - 1)}-01`,
  };
}
