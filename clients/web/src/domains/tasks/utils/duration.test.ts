import { describe, expect, test } from "bun:test";

import { formatDuration, parseDuration } from "./duration";

describe("formatDuration", () => {
  test("pads hours and minutes", () => {
    expect(formatDuration(90)).toBe("01:30");
    expect(formatDuration(45)).toBe("00:45");
    expect(formatDuration(600)).toBe("10:00");
  });
});

describe("parseDuration", () => {
  test("reads H:MM and HH:MM", () => {
    expect(parseDuration("1:30")).toBe(90);
    expect(parseDuration("01:30")).toBe(90);
    expect(parseDuration(" 0:45 ")).toBe(45);
    expect(parseDuration("12:00")).toBe(720);
  });

  test("empty clears the duration", () => {
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("  ")).toBeNull();
  });

  test("a bare number is minutes", () => {
    expect(parseDuration("30")).toBe(30);
    expect(parseDuration(" 90 ")).toBe(90);
    expect(formatDuration(parseDuration("90")!)).toBe("01:30");
  });

  test("rejects anything else", () => {
    for (const text of ["1:75", "0", "1h30", "0:00", ":30", "1:3", "12345"]) {
      expect(parseDuration(text)).toBeUndefined();
    }
  });

  test("round-trips with formatDuration", () => {
    expect(parseDuration(formatDuration(135))).toBe(135);
  });
});
