// The shop runs on Myanmar time whatever timezone the server is in, so "today"
// must not come from the server's clock. Myanmar has no DST.
const TIME_ZONE = "Asia/Yangon";
const OFFSET_MS = 6.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function startOfDay(date: Date = new Date()): Date {
  const local = date.getTime() + OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - OFFSET_MS);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function startOfMonth(date: Date = new Date()): Date {
  const local = new Date(date.getTime() + OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - OFFSET_MS);
}

// `months` from the month `date` falls in, as the start of that month.
export function addMonths(date: Date, months: number): Date {
  const local = new Date(date.getTime() + OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + months, 1) - OFFSET_MS
  );
}

// "2026-12" for the month `date` falls in. Used in URLs.
export function monthKey(date: Date): string {
  const local = new Date(date.getTime() + OFFSET_MS);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
}

// Start of the month a "2026-12" key names, or null if it isn't one.
export function parseMonthKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})$/.exec(key);
  if (!match) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return new Date(Date.UTC(Number(match[1]), month - 1, 1) - OFFSET_MS);
}

// 1-31: which day of its month `date` is, in Myanmar.
export function dayOfMonth(date: Date = new Date()): number {
  return new Date(date.getTime() + OFFSET_MS).getUTCDate();
}

// Days in the month starting at `monthStart`.
export function daysInMonth(monthStart: Date): number {
  return Math.round((addMonths(monthStart, 1).getTime() - monthStart.getTime()) / DAY_MS);
}

const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});

const shortDateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "short",
});

export function formatDateTime(date: Date): string {
  return dateTimeFormat.format(date);
}

export function formatDate(date: Date): string {
  return dateFormat.format(date);
}

export function formatShortDate(date: Date): string {
  return shortDateFormat.format(date);
}

const monthFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  month: "long",
  year: "numeric",
});

const shortMonthFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  month: "short",
});

// "December 2026"
export function formatMonth(date: Date): string {
  return monthFormat.format(date);
}

// "Dec"
export function formatShortMonth(date: Date): string {
  return shortMonthFormat.format(date);
}
