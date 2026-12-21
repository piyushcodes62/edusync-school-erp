const SCHOOL_TIMEZONE = "Asia/Kolkata";

function getIstDateParts(date = new Date()): {
  year: number;
  month: number;
  day: number;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHOOL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const day = Number(parts.find((p) => p.type === "day")?.value);
  return { year, month, day };
}

export function getSchoolTodayIsoDate(date = new Date()): string {
  const { year, month, day } = getIstDateParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function getSchoolDayStartUtc(date = new Date()): Date {
  const isoDate = getSchoolTodayIsoDate(date);
  // Asia/Kolkata is fixed UTC+05:30 year-round (no DST)
  return new Date(`${isoDate}T00:00:00+05:30`);
}

export function getSchoolBillingMonth(date = new Date()): string {
  const { year, month } = getIstDateParts(date);
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function isSchoolLastDayOfMonth(date = new Date()): boolean {
  const { year, month, day } = getIstDateParts(date);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day === daysInMonth;
}

export function computeSchoolDueDateForMonth(
  billingMonth: string,
  monthlyDueDay: number
): Date {
  const [yStr, mStr] = billingMonth.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, monthlyDueDay), daysInMonth);
  // 23:59:59.999 IST == 18:29:59.999 UTC on the same calendar date
  return new Date(Date.UTC(year, month - 1, clampedDay, 18, 29, 59, 999));
}
