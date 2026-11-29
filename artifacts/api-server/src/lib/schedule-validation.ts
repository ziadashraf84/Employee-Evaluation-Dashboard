type ScheduleData = {
  shifts: { key: string; startTime: string; endTime: string }[];
  employees: {
    employeeId: number;
    name: string;
    weeklyDaysOff: number[];
    overrides: { day: number; assignment: string }[];
  }[];
};

export function scheduleMonthDays(month: string): number | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, m] = month.split("-").map(Number);
  if (year < 1900 || year > 2100) return null;
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

// Zod validates field shapes; these checks enforce relationships within a month.
export function scheduleValidationError(month: string, data: ScheduleData): string | null {
  const days = scheduleMonthDays(month);
  if (!days) return "Choose a month between January 1900 and December 2100.";
  const shiftKeys = new Set(data.shifts.map(s => s.key));
  if (shiftKeys.size !== 3 || !["morning", "evening", "night"].every(k => shiftKeys.has(k))) {
    return "Supply morning, evening and night shifts exactly once.";
  }
  if (data.shifts.some(s => s.startTime === s.endTime)) {
    return "Shift start and end times must differ. Overnight shifts are supported.";
  }
  const ids = new Set<number>();
  for (const employee of data.employees) {
    if (ids.has(employee.employeeId)) return "Each employee can appear only once in a month.";
    ids.add(employee.employeeId);
    if (!employee.name.trim()) return "Employee names cannot be blank.";
    if (new Set(employee.weeklyDaysOff).size !== employee.weeklyDaysOff.length) {
      return "Weekly days off must be unique for each employee.";
    }
    const overrideDays = new Set<number>();
    for (const override of employee.overrides) {
      if (override.day > days) return `Day ${override.day} does not exist in this month.`;
      if (overrideDays.has(override.day)) return "Each employee can have only one override per day.";
      overrideDays.add(override.day);
    }
  }
  return null;
}
