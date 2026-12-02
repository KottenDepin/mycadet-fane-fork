import { describe, expect, test } from "bun:test";

import { type CalendarDeps, readCalendarDay } from "../src/calendar-day.js";

function deps(
  responses: Record<string, { status: number; body: unknown }>,
  seen: {
    provider: string;
    path: string;
    query?: Record<string, unknown>;
  }[] = [],
): CalendarDeps {
  return {
    listAccounts: (provider) =>
      provider === "google"
        ? ["me@gmail.com"]
        : provider === "outlook"
          ? ["me@work.com"]
          : [],
    connect: async (provider) => ({
      request: async (req) => {
        seen.push({
          provider,
          path: req.path,
          query: req.query as Record<string, unknown>,
        });
        const res = responses[provider];
        if (!res) {
          throw new Error("token expired");
        }
        return { status: res.status, headers: {}, body: res.body };
      },
    }),
  };
}

describe("readCalendarDay", () => {
  test("reads the local day from every account and classifies events", async () => {
    const seen: {
      provider: string;
      path: string;
      query?: Record<string, unknown>;
    }[] = [];
    const day = await readCalendarDay(
      "2026-12-02",
      "Europe/Paris",
      deps(
        {
          google: {
            status: 200,
            body: {
              items: [
                {
                  id: "a",
                  summary: "Standup",
                  start: { dateTime: "2026-12-02T09:00:00+01:00" },
                  end: { dateTime: "2026-12-02T09:15:00+01:00" },
                },
                {
                  id: "b",
                  summary: "Focus (free)",
                  transparency: "transparent",
                  start: { dateTime: "2026-12-02T10:00:00+01:00" },
                  end: { dateTime: "2026-12-02T11:00:00+01:00" },
                },
                {
                  id: "c",
                  summary: "Declined",
                  attendees: [{ self: true, responseStatus: "declined" }],
                  start: { dateTime: "2026-12-02T12:00:00+01:00" },
                  end: { dateTime: "2026-12-02T13:00:00+01:00" },
                },
                {
                  id: "d",
                  summary: "Holiday",
                  start: { date: "2026-12-02" },
                  end: { date: "2026-12-03" },
                },
                {
                  id: "e",
                  summary: "Maybe",
                  attendees: [{ self: true, responseStatus: "tentative" }],
                  start: { dateTime: "2026-12-02T14:00:00+01:00" },
                  end: { dateTime: "2026-12-02T15:00:00+01:00" },
                },
              ],
            },
          },
          outlook: {
            status: 200,
            body: {
              value: [
                {
                  id: "o1",
                  subject: "Board",
                  showAs: "busy",
                  start: { dateTime: "2026-12-02T08:00:00.0000000" },
                  end: { dateTime: "2026-12-02T09:00:00.0000000" },
                },
                {
                  id: "o2",
                  subject: "Cancelled",
                  isCancelled: true,
                  showAs: "busy",
                  start: { dateTime: "2026-12-02T10:00:00" },
                  end: { dateTime: "2026-12-02T11:00:00" },
                },
              ],
            },
          },
        },
        seen,
      ),
    );

    // Paris midnight = 23:00Z the day before.
    const google = seen.find((s) => s.provider === "google")!;
    expect(google.path).toBe("/calendar/v3/calendars/primary/events");
    expect(google.query?.timeMin).toBe("2026-12-01T23:00:00.000Z");
    expect(google.query?.timeMax).toBe("2026-12-02T23:00:00.000Z");

    expect(day.errors).toEqual([]);
    expect(day.accounts).toHaveLength(2);
    expect(day.events.map((e) => e.title)).toEqual([
      "Holiday",
      "Standup",
      "Board",
      "Focus (free)",
      "Maybe",
    ]);
    const byTitle = Object.fromEntries(day.events.map((e) => [e.title, e]));
    expect(byTitle.Holiday!.allDay).toBe(true);
    expect(byTitle.Standup!.blocking).toBe(true);
    expect(byTitle.Standup!.start).toBe("2026-12-02T08:00:00.000Z");
    expect(byTitle["Focus (free)"]!.blocking).toBe(false);
    expect(byTitle.Maybe!.blocking).toBe(false);
    expect(byTitle.Board!.blocking).toBe(true);
    expect(byTitle.Board!.start).toBe("2026-12-02T08:00:00.000Z");
  });

  test("one failing account does not hide the others", async () => {
    const day = await readCalendarDay(
      "2026-12-02",
      "UTC",
      deps({ google: { status: 200, body: { items: [] } } }),
    );
    expect(day.events).toEqual([]);
    expect(day.errors).toEqual([
      { provider: "outlook", account: "me@work.com", message: "token expired" },
    ]);
  });

  test("HTTP errors are reported per account", async () => {
    const day = await readCalendarDay(
      "2026-12-02",
      "UTC",
      deps({
        google: {
          status: 403,
          body: { error: { message: "insufficient scope" } },
        },
        outlook: { status: 200, body: { value: [] } },
      }),
    );
    expect(day.errors).toHaveLength(1);
    expect(day.errors[0]!.message).toContain("HTTP 403");
  });
});
