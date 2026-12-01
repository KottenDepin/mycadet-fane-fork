/**
 * The RFC 5545 RRULE subset repeating tasks support:
 * `FREQ=DAILY|WEEKLY|MONTHLY|YEARLY; INTERVAL; BYDAY; BYMONTHDAY; BYMONTH;
 * BYSETPOS; COUNT; UNTIL`.
 *
 * Occurrences are calendar dates. `nextOccurrence` walks forward day by day
 * from the date after `after` and returns the first date that matches the
 * rule, with INTERVAL counted from `anchor` (the occurrence the series is
 * stepping from). COUNT is not enforced here: the store counts the series'
 * instances.
 */

import {
  addDays,
  dateParts,
  daysBetween,
  daysInMonth,
  makeDate,
  weekdayOf,
} from "./dates.js";

export type RruleFreq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

export interface ByDay {
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  /** Ordinal within the month/year (`1MO`, `-1FR`); undefined = every. */
  ordinal?: number;
}

export interface ParsedRrule {
  freq: RruleFreq;
  interval: number;
  byDay: ByDay[];
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
  count?: number;
  /** Inclusive last date, `YYYY-MM-DD`. */
  until?: string;
}

const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export class RruleError extends Error {}

function parseIntList(value: string, key: string): number[] {
  return value.split(",").map((part) => {
    const n = Number(part);
    if (!Number.isInteger(n) || n === 0) {
      throw new RruleError(`${key} has an invalid value "${part}"`);
    }
    return n;
  });
}

export function parseRrule(input: string): ParsedRrule {
  const raw = input.trim().replace(/^RRULE:/i, "");
  if (!raw) {
    throw new RruleError("empty rule");
  }
  const fields = new Map<string, string>();
  for (const part of raw.split(";")) {
    if (!part) {
      continue;
    }
    const [k, v] = part.split("=");
    if (!k || v === undefined || v === "") {
      throw new RruleError(`malformed part "${part}"`);
    }
    fields.set(k.toUpperCase(), v.toUpperCase());
  }
  const freq = fields.get("FREQ");
  if (
    freq !== "DAILY" &&
    freq !== "WEEKLY" &&
    freq !== "MONTHLY" &&
    freq !== "YEARLY"
  ) {
    throw new RruleError("FREQ must be DAILY, WEEKLY, MONTHLY or YEARLY");
  }
  const supported = new Set([
    "FREQ",
    "INTERVAL",
    "BYDAY",
    "BYMONTHDAY",
    "BYMONTH",
    "BYSETPOS",
    "COUNT",
    "UNTIL",
    "WKST",
  ]);
  for (const k of fields.keys()) {
    if (!supported.has(k)) {
      throw new RruleError(`${k} is not supported`);
    }
  }
  const interval = fields.has("INTERVAL") ? Number(fields.get("INTERVAL")) : 1;
  if (!Number.isInteger(interval) || interval < 1) {
    throw new RruleError("INTERVAL must be a positive integer");
  }
  const byDay: ByDay[] = [];
  if (fields.has("BYDAY")) {
    for (const code of fields.get("BYDAY")!.split(",")) {
      const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(code);
      if (!m) {
        throw new RruleError(`BYDAY has an invalid value "${code}"`);
      }
      const ordinal = m[1] ? Number(m[1]) : undefined;
      if (ordinal === 0) {
        throw new RruleError(`BYDAY has an invalid value "${code}"`);
      }
      byDay.push({ weekday: DAY_CODES.indexOf(m[2]!), ordinal });
    }
  }
  const byMonthDay = fields.has("BYMONTHDAY")
    ? parseIntList(fields.get("BYMONTHDAY")!, "BYMONTHDAY")
    : [];
  const byMonth = fields.has("BYMONTH")
    ? parseIntList(fields.get("BYMONTH")!, "BYMONTH")
    : [];
  const bySetPos = fields.has("BYSETPOS")
    ? parseIntList(fields.get("BYSETPOS")!, "BYSETPOS")
    : [];
  let count: number | undefined;
  if (fields.has("COUNT")) {
    count = Number(fields.get("COUNT"));
    if (!Number.isInteger(count) || count < 1) {
      throw new RruleError("COUNT must be a positive integer");
    }
  }
  let until: string | undefined;
  if (fields.has("UNTIL")) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(fields.get("UNTIL")!);
    if (!m) {
      throw new RruleError("UNTIL must look like YYYYMMDD");
    }
    until = `${m[1]}-${m[2]}-${m[3]}`;
  }
  return {
    freq,
    interval,
    byDay,
    byMonthDay,
    byMonth,
    bySetPos,
    count,
    until,
  };
}

/** Canonical text form (stable field order) for storage. */
export function serializeRrule(rule: ParsedRrule): string {
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval !== 1) {
    parts.push(`INTERVAL=${rule.interval}`);
  }
  if (rule.byDay.length) {
    parts.push(
      `BYDAY=${rule.byDay.map((d) => `${d.ordinal ?? ""}${DAY_CODES[d.weekday]}`).join(",")}`,
    );
  }
  if (rule.byMonthDay.length) {
    parts.push(`BYMONTHDAY=${rule.byMonthDay.join(",")}`);
  }
  if (rule.byMonth.length) {
    parts.push(`BYMONTH=${rule.byMonth.join(",")}`);
  }
  if (rule.bySetPos.length) {
    parts.push(`BYSETPOS=${rule.bySetPos.join(",")}`);
  }
  if (rule.count !== undefined) {
    parts.push(`COUNT=${rule.count}`);
  }
  if (rule.until) {
    parts.push(`UNTIL=${rule.until.replaceAll("-", "")}`);
  }
  return parts.join(";");
}

/** Monday-based week index, for WEEKLY intervals. */
function weekIndex(date: string): number {
  const mondayOffset = (weekdayOf(date) + 6) % 7;
  return Math.floor(
    daysBetween("1970-01-05", addDays(date, -mondayOffset)) / 7,
  );
}

function monthIndex(date: string): number {
  const { year, month } = dateParts(date);
  return year * 12 + month - 1;
}

/** Dates in `year`/`month` whose weekday is `weekday`. */
function weekdaysInMonth(
  year: number,
  month: number,
  weekday: number,
): string[] {
  const out: string[] = [];
  for (let d = 1; d <= daysInMonth(year, month); d++) {
    const date = makeDate(year, month, d);
    if (weekdayOf(date) === weekday) {
      out.push(date);
    }
  }
  return out;
}

/** Candidate dates of one month for MONTHLY/YEARLY with BY* parts. */
function monthCandidates(
  rule: ParsedRrule,
  year: number,
  month: number,
  anchor: string,
): string[] {
  const dim = daysInMonth(year, month);
  let candidates: string[] = [];
  if (rule.byMonthDay.length) {
    for (const md of rule.byMonthDay) {
      const day = md > 0 ? md : dim + md + 1;
      if (day >= 1 && day <= dim) {
        candidates.push(makeDate(year, month, day));
      }
    }
  } else if (rule.byDay.length) {
    for (const bd of rule.byDay) {
      const all = weekdaysInMonth(year, month, bd.weekday);
      if (bd.ordinal === undefined) {
        candidates.push(...all);
      } else {
        const pick =
          bd.ordinal > 0 ? all[bd.ordinal - 1] : all[all.length + bd.ordinal];
        if (pick) {
          candidates.push(pick);
        }
      }
    }
  } else {
    const day = dateParts(anchor).day;
    if (day <= dim) {
      candidates.push(makeDate(year, month, day));
    }
  }
  candidates = [...new Set(candidates)].sort();
  if (rule.bySetPos.length) {
    const picked: string[] = [];
    for (const pos of rule.bySetPos) {
      const c =
        pos > 0 ? candidates[pos - 1] : candidates[candidates.length + pos];
      if (c) {
        picked.push(c);
      }
    }
    candidates = [...new Set(picked)].sort();
  }
  return candidates;
}

export function matchesRrule(
  rule: ParsedRrule,
  date: string,
  anchor: string,
): boolean {
  if (date < anchor) {
    return false;
  }
  const { year, month } = dateParts(date);
  switch (rule.freq) {
    case "DAILY": {
      if (daysBetween(anchor, date) % rule.interval !== 0) {
        return false;
      }
      if (
        rule.byDay.length &&
        !rule.byDay.some((d) => d.weekday === weekdayOf(date))
      ) {
        return false;
      }
      return !rule.byMonth.length || rule.byMonth.includes(month);
    }
    case "WEEKLY": {
      if ((weekIndex(date) - weekIndex(anchor)) % rule.interval !== 0) {
        return false;
      }
      const days = rule.byDay.length
        ? rule.byDay.map((d) => d.weekday)
        : [weekdayOf(anchor)];
      return days.includes(weekdayOf(date));
    }
    case "MONTHLY": {
      if ((monthIndex(date) - monthIndex(anchor)) % rule.interval !== 0) {
        return false;
      }
      if (rule.byMonth.length && !rule.byMonth.includes(month)) {
        return false;
      }
      return monthCandidates(rule, year, month, anchor).includes(date);
    }
    case "YEARLY": {
      if ((year - dateParts(anchor).year) % rule.interval !== 0) {
        return false;
      }
      const months = rule.byMonth.length
        ? rule.byMonth
        : [dateParts(anchor).month];
      if (!months.includes(month)) {
        return false;
      }
      return monthCandidates(rule, year, month, anchor).includes(date);
    }
  }
}

/** Longest gap we search before concluding a rule never fires again. */
const SEARCH_LIMIT_DAYS = 366 * 12;

/**
 * First occurrence strictly after `after`, stepping from `anchor`. Returns
 * `null` when the rule's UNTIL has passed or nothing matches within twelve
 * years.
 */
export function nextOccurrence(
  rule: ParsedRrule,
  after: string,
  anchor: string,
): string | null {
  let date = addDays(after, 1);
  if (date < anchor) {
    date = anchor;
  }
  for (let i = 0; i < SEARCH_LIMIT_DAYS; i++) {
    if (rule.until && date > rule.until) {
      return null;
    }
    if (matchesRrule(rule, date, anchor)) {
      return date;
    }
    date = addDays(date, 1);
  }
  return null;
}

/** First occurrence on or after `from`, anchored at `from`. */
export function firstOccurrenceFrom(
  rule: ParsedRrule,
  from: string,
): string | null {
  return nextOccurrence(rule, addDays(from, -1), from);
}

function ordinalWord(n: number): string {
  if (n === -1) {
    return "last";
  }
  if (n < 0) {
    return `${ordinalWord(-n)}-to-last`;
  }
  const words = ["", "first", "second", "third", "fourth", "fifth"];
  return words[n] ?? `${n}th`;
}

function joinList(items: string[]): string {
  if (items.length <= 1) {
    return items.join("");
  }
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Plain-English sentence for a rule, echoed back so mistakes show. */
export function describeRrule(rule: ParsedRrule): string {
  const unit = {
    DAILY: "day",
    WEEKLY: "week",
    MONTHLY: "month",
    YEARLY: "year",
  }[rule.freq];
  let text =
    rule.interval === 1 ? `every ${unit}` : `every ${rule.interval} ${unit}s`;
  const days = rule.byDay.map((d) =>
    d.ordinal === undefined
      ? DAY_NAMES[d.weekday]!
      : `${ordinalWord(d.ordinal)} ${DAY_NAMES[d.weekday]}`,
  );
  const weekdaySet = rule.byDay
    .filter((d) => d.ordinal === undefined)
    .map((d) => d.weekday)
    .sort()
    .join(",");
  if (rule.freq === "DAILY" || rule.freq === "WEEKLY") {
    if (weekdaySet === "1,2,3,4,5" && rule.interval === 1) {
      text = "every weekday";
    } else if (days.length) {
      text += ` on ${joinList(days)}`;
    }
  } else if (rule.byMonthDay.length) {
    text += ` on day ${joinList(
      rule.byMonthDay.map((d) => (d === -1 ? "last" : String(d))),
    )}`;
  } else if (days.length) {
    const prefix = rule.bySetPos.length
      ? `${joinList(rule.bySetPos.map(ordinalWord))} of `
      : "";
    text += ` on the ${prefix}${joinList(days)}`;
  }
  if (rule.byMonth.length) {
    text += ` in ${joinList(rule.byMonth.map((m) => MONTH_NAMES[m - 1]!))}`;
  }
  if (rule.count !== undefined) {
    text += `, ${rule.count} times`;
  }
  if (rule.until) {
    text += `, until ${rule.until}`;
  }
  return text;
}
