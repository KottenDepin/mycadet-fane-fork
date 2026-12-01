import { describe, expect, test } from "bun:test";

import {
  addDays,
  nextDayRollAt,
  resolveDateInput,
  taskDayAt,
  zonedToEpoch,
} from "../src/dates.js";
import {
  describeRrule,
  firstOccurrenceFrom,
  nextOccurrence,
  parseRrule,
  RruleError,
  serializeRrule,
} from "../src/rrule.js";
import { keyBetween, keysAfter } from "../src/sort-key.js";

describe("sort keys", () => {
  test("keys between neighbours always sort between them", () => {
    let keys = keysAfter(null, 5);
    expect([...keys].sort()).toEqual(keys);
    // Repeatedly insert at the front, the back and the middle.
    for (let i = 0; i < 200; i++) {
      const at = i % 3;
      if (at === 0) {
        keys = [keyBetween(null, keys[0]), ...keys];
      } else if (at === 1) {
        keys = [...keys, keyBetween(keys[keys.length - 1], null)];
      } else {
        const mid = Math.floor(keys.length / 2);
        keys = [
          ...keys.slice(0, mid),
          keyBetween(keys[mid - 1], keys[mid]),
          ...keys.slice(mid),
        ];
      }
      expect([...keys].sort()).toEqual(keys);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});

describe("dates", () => {
  test("relative inputs resolve against today", () => {
    const today = "2026-12-01"; // a Tuesday
    expect(resolveDateInput("today", today)).toBe("2026-12-01");
    expect(resolveDateInput("Tomorrow", today)).toBe("2026-12-02");
    expect(resolveDateInput("friday", today)).toBe("2026-12-04");
    expect(resolveDateInput("tuesday", today)).toBe("2026-12-01");
    expect(resolveDateInput("next tuesday", today)).toBe("2026-12-08");
    expect(resolveDateInput("+3d", today)).toBe("2026-12-04");
    expect(resolveDateInput("in 2 weeks", today)).toBe("2026-12-15");
    expect(resolveDateInput("2027-02-29", today)).toBeNull();
    expect(resolveDateInput("someday", today)).toBeNull();
  });

  test("the task day starts at the configured hour in the guardian timezone", () => {
    // 2026-12-02 01:30 in Paris (00:30Z) still belongs to Dec 1.
    const at = Date.UTC(2026, 11, 2, 0, 30);
    expect(taskDayAt(at, "Europe/Paris", 4)).toBe("2026-12-01");
    expect(taskDayAt(at, "Europe/Paris", 0)).toBe("2026-12-02");
    expect(nextDayRollAt(at, "Europe/Paris", 4)).toBe(
      Date.UTC(2026, 11, 2, 3, 0),
    );
  });

  test("wall-clock times convert across DST", () => {
    expect(zonedToEpoch("2026-07-01", "09:00", "Europe/Paris")).toBe(
      Date.UTC(2026, 6, 1, 7, 0),
    );
    expect(zonedToEpoch("2026-12-01", "09:00", "Europe/Paris")).toBe(
      Date.UTC(2026, 11, 1, 8, 0),
    );
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
  });
});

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
