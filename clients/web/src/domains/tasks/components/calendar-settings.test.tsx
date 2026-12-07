import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  CalendarSettingsView,
  daysToWindows,
  windowsToDays,
} from "@/domains/tasks/components/calendar-settings";

import type { CalendarChoice, CalendarSettings } from "@/domains/tasks/types";

afterEach(cleanup);

const calendar = (over: Partial<CalendarChoice>): CalendarChoice => ({
  provider: "google",
  account: "me@x.org",
  externalId: "primary",
  name: "Me",
  color: "#4285f4",
  primary: true,
  canWrite: true,
  id: null,
  useForBusy: true,
  useForBlocks: false,
  isDefaultTarget: false,
  timeMapId: null,
  missing: false,
  ...over,
});

const settings: CalendarSettings = {
  configured: false,
  accounts: [{ provider: "google", account: "me@x.org" }],
  errors: [],
  calendars: [
    calendar({}),
    calendar({
      externalId: "family",
      name: "Family",
      primary: false,
      canWrite: false,
      useForBusy: false,
    }),
  ],
  timeMaps: [
    {
      id: "tmp_1",
      name: "Default hours",
      isDefault: true,
      windows: [{ days: [1, 2, 3, 4, 5, 6, 7], start: "08:00", end: "21:00" }],
    },
  ],
  projects: [
    {
      id: "prj_1",
      name: "Work",
      isInbox: false,
      targetCalendarId: null,
      timeMapId: null,
      blockShowAs: "busy",
    },
  ],
};

describe("Calendars & hours", () => {
  test("weekly hours round-trip through the per-day form", () => {
    const windows = [
      { days: [1, 2, 3, 4, 5], start: "08:00", end: "19:00" },
      { days: [6], start: "10:00", end: "12:00" },
    ];
    const days = windowsToDays(windows);
    expect(days[6]!.on).toBe(false);
    expect(daysToWindows(days)).toEqual(windows);
  });

  test("lists each account's calendars; a read-only calendar cannot take blocks", () => {
    let saved: CalendarChoice[] | null = null;
    render(
      <CalendarSettingsView
        settings={settings}
        onSaveCalendars={(c) => (saved = c)}
        onSaveTimeMap={() => {}}
        onDeleteTimeMap={() => {}}
        onSetProject={() => {}}
      />,
    );
    expect(screen.getByText("Family")).toBeTruthy();
    const blocks = screen.getAllByRole("checkbox", { name: "Time blocks" });
    expect(blocks[1]!.hasAttribute("disabled")).toBe(true);
    fireEvent.click(blocks[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Save calendars" }));
    expect(saved![0]!.useForBlocks).toBe(true);
  });
});
