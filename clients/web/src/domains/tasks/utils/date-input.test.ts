import { describe, expect, test } from "bun:test";

import {
  dayFirst,
  formatDateInput,
  monthGrid,
  parseDateInput,
} from "@/domains/tasks/utils/date-input";

const TODAY = "2026-12-06";

describe("task date input", () => {
  test("knows the locale's day/month order", () => {
    expect(dayFirst("fr-FR")).toBe(true);
    expect(dayFirst("en-US")).toBe(false);
  });

  test("formats in the locale's order", () => {
    expect(formatDateInput("2026-12-09", "fr-FR")).toBe("09/12/2026");
    expect(formatDateInput("2026-12-09", "en-US")).toBe("12/09/2026");
  });

  test("reads ISO and the locale's order, with any separator", () => {
    expect(parseDateInput("2026-12-09", TODAY, "fr-FR")).toBe("2026-12-09");
    expect(parseDateInput("9/12/2026", TODAY, "fr-FR")).toBe("2026-12-09");
    expect(parseDateInput("09.12.26", TODAY, "fr-FR")).toBe("2026-12-09");
    expect(parseDateInput("12/9/2026", TODAY, "en-US")).toBe("2026-12-09");
  });

  test("without a year: the next such day from today", () => {
    expect(parseDateInput("9/12", TODAY, "fr-FR")).toBe("2026-12-09");
    expect(parseDateInput("5/1", TODAY, "fr-FR")).toBe("2027-01-05");
    expect(parseDateInput("6/12", TODAY, "fr-FR")).toBe("2026-12-06");
  });

  test("empty clears; anything else is rejected", () => {
    expect(parseDateInput("  ", TODAY, "fr-FR")).toBeNull();
    for (const text of ["31/02/2026", "13/13", "tomorrow", "2026-13-01"]) {
      expect(parseDateInput(text, TODAY, "fr-FR")).toBeUndefined();
    }
  });

  test("month grid starts on Monday", () => {
    const weeks = monthGrid(2026, 12); // 1 Dec 2026 is a Tuesday
    expect(weeks[0]).toEqual([
      null,
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });
});
