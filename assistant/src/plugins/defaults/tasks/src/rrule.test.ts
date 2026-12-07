import { describe, expect, test } from "bun:test";

import {
  describeRrule,
  firstOccurrenceFrom,
  nextOccurrence,
  parseRrule,
  RruleError,
  serializeRrule,
} from "./rrule.js";

describe("rrule", () => {
  test("daily and every-N-days", () => {
    const daily = parseRrule("FREQ=DAILY");
    expect(nextOccurrence(daily, "2026-12-01", "2026-12-01")).toBe(
      "2026-12-02",
    );
    const every3 = parseRrule("RRULE:FREQ=DAILY;INTERVAL=3");
    expect(nextOccurrence(every3, "2026-12-01", "2026-12-01")).toBe(
      "2026-12-04",
    );
  });

  test("weekdays and every other week", () => {
    const weekdays = parseRrule("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
    expect(nextOccurrence(weekdays, "2026-12-04", "2026-12-04")).toBe(
      "2026-12-07",
    );
    expect(describeRrule(weekdays)).toBe("every weekday");
    const biweekly = parseRrule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO");
    expect(nextOccurrence(biweekly, "2026-11-30", "2026-11-30")).toBe(
      "2026-12-14",
    );
  });

  test("monthly by ordinal weekday, by month day and last day", () => {
    const firstMonday = parseRrule("FREQ=MONTHLY;BYDAY=1MO");
    expect(nextOccurrence(firstMonday, "2026-12-07", "2026-12-07")).toBe(
      "2027-01-04",
    );
    expect(describeRrule(firstMonday)).toBe("every month on the first Monday");
    const lastDay = parseRrule("FREQ=MONTHLY;BYMONTHDAY=-1");
    expect(nextOccurrence(lastDay, "2027-01-31", "2027-01-31")).toBe(
      "2027-02-28",
    );
    const lastWeekday = parseRrule(
      "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
    );
    expect(nextOccurrence(lastWeekday, "2026-12-01", "2026-12-01")).toBe(
      "2026-12-31",
    );
    // Day 31 is skipped in shorter months (RFC 5545 behaviour).
    const on31 = parseRrule("FREQ=MONTHLY");
    expect(nextOccurrence(on31, "2027-01-31", "2027-01-31")).toBe("2027-03-31");
  });

  test("yearly, until and canonical form", () => {
    const yearly = parseRrule("FREQ=YEARLY");
    expect(nextOccurrence(yearly, "2026-12-01", "2026-12-01")).toBe(
      "2027-12-01",
    );
    const until = parseRrule("FREQ=DAILY;UNTIL=20261203");
    expect(nextOccurrence(until, "2026-12-03", "2026-12-01")).toBeNull();
    expect(serializeRrule(parseRrule("byday=mo;freq=weekly;interval=1"))).toBe(
      "FREQ=WEEKLY;BYDAY=MO",
    );
    expect(
      firstOccurrenceFrom(parseRrule("FREQ=WEEKLY;BYDAY=FR"), "2026-12-01"),
    ).toBe("2026-12-04");
  });

  test("unsupported or malformed rules are rejected", () => {
    expect(() => parseRrule("FREQ=HOURLY")).toThrow(RruleError);
    expect(() => parseRrule("FREQ=DAILY;BYHOUR=9")).toThrow(RruleError);
    expect(() => parseRrule("FREQ=WEEKLY;BYDAY=XX")).toThrow(RruleError);
  });
});
