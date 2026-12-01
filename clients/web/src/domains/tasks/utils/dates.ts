/**
 * Local-date labels for the Tasks view. Dates arrive as `YYYY-MM-DD` in the
 * guardian's timezone and `today` comes from the server's view, so the labels
 * never depend on the browser's clock or timezone.
 */

function toUtc(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
}

export function addDays(date: string, days: number): string {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000);
}

export type RelativeDay = "today" | "tomorrow" | "yesterday" | null;

export function relativeDay(date: string, today: string): RelativeDay {
  const diff = daysBetween(today, date);
  return diff === 0
    ? "today"
    : diff === 1
      ? "tomorrow"
      : diff === -1
        ? "yesterday"
        : null;
}

/** "Tue 3 Dec" (year added when it differs from `today`'s), in `locale`. */
export function shortDate(
  date: string,
  today: string,
  locale?: string,
): string {
  const d = toUtc(date);
  const sameYear = d.getUTCFullYear() === toUtc(today).getUTCFullYear();
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(d);
}

/** Translation keys for relative days (literal so the catalog check sees them). */
export const RELATIVE_DAY_KEYS = {
  today: "dates.today",
  tomorrow: "dates.tomorrow",
  yesterday: "dates.yesterday",
} as const;
