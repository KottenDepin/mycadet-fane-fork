/**
 * Local-date helpers for the task store.
 *
 * Calendar dates are plain `YYYY-MM-DD` strings read in the guardian's
 * timezone, so a task due "Friday" stays on Friday when the guardian travels.
 * Arithmetic on them goes through UTC midnight, which has no DST, so adding a
 * day is always exactly one calendar day.
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function isLocalDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) {
    return false;
  }
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return (
    d.getUTCFullYear() === +m[1]! &&
    d.getUTCMonth() === +m[2]! - 1 &&
    d.getUTCDate() === +m[3]!
  );
}

function toUtcDate(date: string): Date {
  const m = DATE_RE.exec(date);
  if (!m) {
    throw new Error(`Invalid date "${date}" (expected YYYY-MM-DD)`);
  }
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
}

function fromUtcDate(d: Date): string {
  const y = d.getUTCFullYear().toString().padStart(4, "0");
  const mo = (d.getUTCMonth() + 1).toString().padStart(2, "0");
  const da = d.getUTCDate().toString().padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

export function addDays(date: string, days: number): string {
  const d = toUtcDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtcDate(d);
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (toUtcDate(b).getTime() - toUtcDate(a).getTime()) / 86_400_000,
  );
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string): number {
  return toUtcDate(date).getUTCDay();
}

export function dateParts(date: string): {
  year: number;
  month: number;
  day: number;
} {
  const d = toUtcDate(date);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export function makeDate(year: number, month: number, day: number): string {
  return fromUtcDate(new Date(Date.UTC(year, month - 1, day)));
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** "Tue 3 Dec" — or "Tue 3 Dec 2027" when not in `referenceYear`. */
export function formatShortDate(date: string, referenceYear?: number): string {
  const d = toUtcDate(date);
  const base = `${SHORT_WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
  return referenceYear !== undefined && d.getUTCFullYear() !== referenceYear
    ? `${base} ${d.getUTCFullYear()}`
    : base;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

function zonedParts(ms: number, timeZone: string): Record<string, number> {
  const parts: Record<string, number> = {};
  for (const p of formatterFor(timeZone).formatToParts(new Date(ms))) {
    if (p.type !== "literal") {
      parts[p.type] = Number(p.value);
    }
  }
  return parts;
}

/** Calendar date of instant `ms` in `timeZone`. */
export function localDateAt(ms: number, timeZone: string): string {
  const p = zonedParts(ms, timeZone);
  return makeDate(p.year!, p.month!, p.day!);
}

/** "HH:MM" of instant `ms` in `timeZone`. */
export function localTimeAt(ms: number, timeZone: string): string {
  const p = zonedParts(ms, timeZone);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/**
 * The task-list "today": the local date of `now`, where a day only starts at
 * `dayStartHour` (default 04:00), so a task ticked at 1 a.m. still counts for
 * the previous day.
 */
export function taskDayAt(
  now: number,
  timeZone: string,
  dayStartHour: number,
): string {
  return localDateAt(now - dayStartHour * 3_600_000, timeZone);
}

/** Epoch ms of local wall-clock `date` + `time` ("HH:MM") in `timeZone`. */
export function zonedToEpoch(
  date: string,
  time: string,
  timeZone: string,
): number {
  const t = TIME_RE.exec(time);
  if (!t) {
    throw new Error(`Invalid time "${time}" (expected HH:MM)`);
  }
  const { year, month, day } = dateParts(date);
  const wall = Date.UTC(year, month - 1, day, +t[1]!, +t[2]!);
  // Two passes converge across DST transitions.
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(guess, timeZone);
    const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!);
    guess += wall - asUtc;
  }
  return guess;
}

/** The next instant the task day rolls over (local `dayStartHour`). */
export function nextDayRollAt(
  now: number,
  timeZone: string,
  dayStartHour: number,
): number {
  const today = taskDayAt(now, timeZone, dayStartHour);
  const hh = String(dayStartHour).padStart(2, "0");
  return zonedToEpoch(addDays(today, 1), `${hh}:00`, timeZone);
}

export function isValidTime(value: string): boolean {
  return TIME_RE.test(value);
}

/**
 * Resolve a date the model or a client typed. Accepts `YYYY-MM-DD`,
 * `today`, `tomorrow`, `yesterday`, a weekday (`friday` → the next Friday,
 * today included), `next friday` (strictly after today), and offsets
 * (`+3d`, `+2w`, `in 3 days`, `in 2 weeks`). Returns `null` for anything
 * else so the caller can report it.
 */
export function resolveDateInput(input: string, today: string): string | null {
  const v = input.trim().toLowerCase();
  if (isLocalDate(v)) {
    return v;
  }
  if (v === "today") {
    return today;
  }
  if (v === "tomorrow") {
    return addDays(today, 1);
  }
  if (v === "yesterday") {
    return addDays(today, -1);
  }
  const offset = /^(?:\+|in\s+)(\d+)\s*(d|day|days|w|week|weeks)$/.exec(v);
  if (offset) {
    const n = Number(offset[1]);
    return addDays(today, offset[2]!.startsWith("w") ? n * 7 : n);
  }
  const weekday = /^(next\s+|this\s+)?([a-z]+)$/.exec(v);
  if (weekday) {
    const idx = WEEKDAYS.findIndex(
      (w) => w === weekday[2] || w.slice(0, 3) === weekday[2],
    );
    if (idx >= 0) {
      let delta = (idx - weekdayOf(today) + 7) % 7;
      if (weekday[1]?.startsWith("next") && delta === 0) {
        delta = 7;
      }
      return addDays(today, delta);
    }
  }
  return null;
}
