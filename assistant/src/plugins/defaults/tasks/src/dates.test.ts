import { describe, expect, test } from "bun:test";

import {
  addDays,
  nextDayRollAt,
  resolveDateInput,
  taskDayAt,
  zonedToEpoch,
} from "./dates.js";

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
