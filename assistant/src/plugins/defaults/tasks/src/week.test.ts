import { describe, expect, test } from "bun:test";

import type { DayEvent } from "./calendar-day.js";
import { buildWeek } from "./week.js";

const ev = (over: Partial<DayEvent>): DayEvent => ({
  id: Math.random().toString(36),
  title: "x",
  start: null,
  end: null,
  allDay: false,
  blocking: true,
  provider: "google",
  account: "me@x.org",
  ...over,
});

const hours = {
  id: "tmp_1",
  name: "Work",
  isDefault: true,
  // Mon–Fri 09:00–18:00 (9h), Sat 10:00–12:00.
  windows: [
    { days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" },
    { days: [6], start: "10:00", end: "12:00" },
  ],
};

describe("buildWeek", () => {
  test("free time is the hours minus busy events, overlaps counted once", () => {
    // 2026-12-07 is a Monday; Paris is UTC+1 in December.
    const events = [
      ev({ start: "2026-12-07T08:00:00Z", end: "2026-12-07T09:00:00Z" }), // 09–10
      ev({ start: "2026-12-07T08:30:00Z", end: "2026-12-07T09:30:00Z" }), // 09:30–10:30, overlaps
      ev({ start: "2026-12-07T06:00:00Z", end: "2026-12-07T07:00:00Z" }), // 07–08, outside hours
      ev({
        start: "2026-12-07T13:00:00Z",
        end: "2026-12-07T14:00:00Z",
        blocking: false,
      }), // tentative: not busy
      ev({ allDay: true, startDate: "2026-12-07", endDate: "2026-12-09" }), // Mon–Tue
    ];
    const week = buildWeek("2026-12-07", 7, "Europe/Paris", events, hours);
    const [mon, tue] = week;
    expect(mon!.workMinutes).toBe(540);
    expect(mon!.busyMinutes).toBe(90);
    expect(mon!.freeMinutes).toBe(450);
    expect(mon!.meetings).toBe(4);
    expect(mon!.events).toHaveLength(5);
    expect(tue!.events).toHaveLength(1); // the all-day event only
    expect(tue!.freeMinutes).toBe(540);
    expect(week[5]!.hours).toEqual([{ start: "10:00", end: "12:00" }]); // Saturday
    expect(week[6]!.workMinutes).toBe(0); // Sunday: no hours
  });
});
