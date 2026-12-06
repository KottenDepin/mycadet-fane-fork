import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";

import {
  CalendarDayView,
  placeEvents,
} from "@/domains/tasks/components/calendar-day-view";

import type { CalendarDay, CalendarEvent } from "@/domains/tasks/types";

afterEach(cleanup);

function event(
  id: string,
  start: string | null,
  end: string | null,
  extra: Partial<CalendarEvent> = {},
): CalendarEvent {
  return {
    id,
    title: id,
    start,
    end,
    allDay: start === null,
    blocking: true,
    provider: "google",
    account: "me@example.com",
    ...extra,
  };
}

describe("placeEvents", () => {
  test("puts overlapping events side by side and clamps across midnight", () => {
    const placed = placeEvents(
      [
        event("a", "2026-12-02T09:00:00Z", "2026-12-02T10:00:00Z"),
        event("b", "2026-12-02T09:30:00Z", "2026-12-02T10:30:00Z"),
        event("c", "2026-12-02T11:00:00Z", "2026-12-02T11:30:00Z"),
        event("late", "2026-12-02T23:00:00Z", "2026-12-03T01:00:00Z"),
        event("allday", null, null),
      ],
      "2026-12-02",
      "UTC",
    );
    const by = Object.fromEntries(placed.map((p) => [p.event.id, p]));
    expect(placed).toHaveLength(4);
    expect([by.a!.lane, by.b!.lane, by.a!.lanes]).toEqual([0, 1, 2]);
    expect([by.c!.lane, by.c!.lanes]).toEqual([0, 1]);
    expect([by.late!.top, by.late!.bottom]).toEqual([23 * 60, 24 * 60]);
  });
});

describe("CalendarDayView", () => {
  const day: CalendarDay = {
    date: "2026-12-02",
    timeZone: "UTC",
    accounts: [{ provider: "google", account: "me@example.com" }],
    errors: [],
    events: [
      event("Holiday", null, null),
      event("Standup", "2026-12-02T09:00:00Z", "2026-12-02T09:15:00Z"),
      event("Focus", "2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z", {
        blocking: false,
      }),
    ],
  };

  test("shows all-day and timed events, and the current-time line today", () => {
    render(
      <CalendarDayView
        day={day}
        isLoading={false}
        isError={false}
        now={Date.parse("2026-12-02T10:30:00Z")}
      />,
    );
    expect(screen.getByText("Holiday")).toBeTruthy();
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.getByText("Focus")).toBeTruthy();
    expect(screen.getByTestId("calendar-now-line")).toBeTruthy();
  });

  test("asks to connect a calendar when none is connected", () => {
    render(
      <CalendarDayView
        day={{ ...day, accounts: [], events: [] }}
        isLoading={false}
        isError={false}
      />,
    );
    expect(screen.queryByTestId("calendar-day-view")).toBeNull();
  });
});
