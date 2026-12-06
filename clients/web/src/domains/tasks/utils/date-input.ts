/**
 * Dates typed into a task's Do on / Due on field. Tasks keep plain
 * `YYYY-MM-DD` days (no time of day). The field shows and reads dates in the
 * browser locale's numeric order (09/12/2026 in France, 12/09/2026 in the
 * US); ISO `2026-12-09` always works too.
 */

/** Whether the locale writes the day before the month (dd/mm vs mm/dd). */
export function dayFirst(locale?: string): boolean {
  const parts = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date(2026, 11, 9));
  return (
    parts.findIndex((p) => p.type === "day") <
    parts.findIndex((p) => p.type === "month")
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-09" → "09/12/2026" (day-first) or "12/09/2026". */
export function formatDateInput(iso: string, locale?: string): string {
  const [y, m, d] = iso.split("-");
  return dayFirst(locale) ? `${d}/${m}/${y}` : `${m}/${d}/${y}`;
}

function isoIfReal(y: number, m: number, d: number): string | undefined {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return undefined;
  }
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Parse a typed date. Empty text clears it (`null`); text that is not a
 * real date is rejected (`undefined`). Accepts `YYYY-MM-DD` and the locale's
 * order with `/`, `.`, `-` or spaces, a 2- or 4-digit year, or no year at
 * all: then the next such day from `today` on (so in December, "05/01"
 * means next January).
 */
export function parseDateInput(
  text: string,
  today: string,
  locale?: string,
): string | null | undefined {
  const value = text.trim();
  if (!value) {
    return null;
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (iso) {
    return isoIfReal(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  const local = /^(\d{1,2})[/.\-\s](\d{1,2})(?:[/.\-\s](\d{2}|\d{4}))?$/.exec(
    value,
  );
  if (!local) {
    return undefined;
  }
  const [a, b] = [Number(local[1]), Number(local[2])];
  const [d, m] = dayFirst(locale) ? [a, b] : [b, a];
  if (local[3]) {
    const y = Number(local[3]);
    return isoIfReal(y < 100 ? 2000 + y : y, m, d);
  }
  const thisYear = Number(today.slice(0, 4));
  const candidate = isoIfReal(thisYear, m, d);
  if (!candidate) {
    return isoIfReal(thisYear + 1, m, d);
  }
  return candidate >= today ? candidate : isoIfReal(thisYear + 1, m, d);
}

/**
 * The weeks of a month for a calendar grid, Monday first: each day is its
 * ISO date, or null for the padding before the 1st and after the last day.
 */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from(
      { length: days },
      (_, i) => `${year}-${pad(month)}-${pad(i + 1)}`,
    ),
  ];
  while (cells.length % 7) {
    cells.push(null);
  }
  return Array.from({ length: cells.length / 7 }, (_, w) =>
    cells.slice(w * 7, w * 7 + 7),
  );
}
