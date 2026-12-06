import { describe, expect, test } from "bun:test";

import {
  type CalendarDeps,
  discoverCalendars,
  readCalendarDay,
} from "./calendar-day.js";
import {
  deleteTimeMap,
  type LinkedCalendarInput,
  listTimeMaps,
  resolveTimebox,
  saveLinkedCalendars,
  saveTimeMap,
  setProjectTimebox,
  todayCalendarRefs,
} from "./calendars.js";
import { createTasksDb } from "./db.js";
import { createTasks, upsertProject } from "./store.js";
import type { TodoStoreOptions } from "./types.js";

function setup(): TodoStoreOptions {
  const { db } = createTasksDb(":memory:");
  return {
    db,
    clock: {
      now: Date.parse("2026-12-07T10:00:00Z"),
      timeZone: "Europe/Paris",
      dayStartHour: 4,
      today: "2026-12-07",
    },
  };
}

const cal = (
  externalId: string,
  over: Partial<LinkedCalendarInput> = {},
): LinkedCalendarInput => ({
  provider: "google",
  account: "me@x.org",
  externalId,
  name: externalId,
  useForBusy: true,
  useForBlocks: false,
  ...over,
});

/** Two Google accounts; each lists its calendars and returns one event. */
function deps(seen: string[]): CalendarDeps {
  return {
    listAccounts: (provider) =>
      provider === "google" ? ["me@x.org", "pro@gmail.com"] : [],
    connect: async (_provider, account) => ({
      request: async (req) => {
        seen.push(`${account} ${req.path}`);
        if (req.path.endsWith("calendarList")) {
          return {
            status: 200,
            headers: {},
            body: {
              items: [
                {
                  id: account,
                  summary: account,
                  primary: true,
                  accessRole: "owner",
                },
                {
                  id: `family@${account}`,
                  summary: "Family",
                  accessRole: "reader",
                },
              ],
            },
          };
        }
        return {
          status: 200,
          headers: {},
          body: {
            items: [
              {
                id: "e1",
                summary: `event in ${req.path}`,
                start: { dateTime: "2026-12-07T09:00:00+01:00" },
                end: { dateTime: "2026-12-07T10:00:00+01:00" },
              },
            ],
          },
        };
      },
    }),
  };
}

describe("calendars and hours (T4a)", () => {
  test("default hours exist; hours are checked; the default cannot be removed", () => {
    const opts = setup();
    const [def] = listTimeMaps(opts);
    expect(def!.name).toBe("Default hours");
    expect(def!.isDefault).toBe(true);
    expect(def!.windows).toEqual([
      { days: [1, 2, 3, 4, 5, 6, 7], start: "08:00", end: "21:00" },
    ]);
    expect(() =>
      saveTimeMap(
        { name: "Bad", windows: [{ days: [1], start: "18:00", end: "09:00" }] },
        opts,
      ),
    ).toThrow("end after");
    const work = saveTimeMap(
      {
        name: "Work hours",
        windows: [{ days: [1, 2, 3, 4, 5], start: "08:00", end: "19:00" }],
      },
      opts,
    );
    expect(() => deleteTimeMap(def!.id, opts)).toThrow("default");
    saveTimeMap({ ...work, isDefault: true }, opts);
    expect(listTimeMaps(opts)[0]!.name).toBe("Work hours");
    deleteTimeMap(def!.id, opts);
    expect(listTimeMaps(opts).map((m) => m.name)).toEqual(["Work hours"]);
  });

  test("saving the choice keeps ids, enforces one default for blocks, and projects fall back", () => {
    const opts = setup();
    expect(todayCalendarRefs(opts)).toBeUndefined();
    const first = saveLinkedCalendars(
      [
        cal("primary", { useForBlocks: true, isDefaultTarget: true }),
        cal("work@x.org", { useForBlocks: true }),
        cal("family@x.org", { useForBusy: false }),
      ],
      opts,
    );
    // An unused calendar is not stored.
    expect(first.map((c) => c.externalId).sort()).toEqual([
      "primary",
      "work@x.org",
    ]);
    const work = first.find((c) => c.externalId === "work@x.org")!;
    const { project } = upsertProject({ name: "Work" }, opts);
    setProjectTimebox(project.id, { targetCalendarId: work.id }, opts);
    expect(
      resolveTimebox({ projectId: project.id }, opts).calendar,
    ).toMatchObject({ name: "work@x.org", source: "project" });

    expect(() =>
      saveLinkedCalendars(
        [
          cal("primary", { useForBlocks: true, isDefaultTarget: true }),
          cal("work@x.org", { useForBlocks: true, isDefaultTarget: true }),
        ],
        opts,
      ),
    ).toThrow("Only one");

    // Same calendar again: same id. Blocks no longer allowed on work: the
    // project falls back to the default calendar.
    const second = saveLinkedCalendars(
      [
        cal("primary", { useForBlocks: true, isDefaultTarget: true }),
        cal("work@x.org"),
      ],
      opts,
    );
    expect(second.find((c) => c.externalId === "work@x.org")!.id).toBe(work.id);
    expect(
      resolveTimebox({ projectId: project.id }, opts).calendar,
    ).toMatchObject({ externalId: "primary", source: "default" });
    expect(() =>
      setProjectTimebox(project.id, { targetCalendarId: work.id }, opts),
    ).toThrow("allows them");
    expect(
      todayCalendarRefs(opts)!
        .map((r) => r.externalId)
        .sort(),
    ).toEqual(["primary", "work@x.org"]);
  });

  test("a task resolves its project's hours, else the calendar's, else the default", () => {
    const opts = setup();
    const evenings = saveTimeMap(
      {
        name: "Evenings",
        windows: [{ days: [1, 2, 3, 4, 5], start: "19:00", end: "22:00" }],
      },
      opts,
    );
    const weekend = saveTimeMap(
      {
        name: "Weekend",
        windows: [{ days: [6, 7], start: "10:00", end: "18:00" }],
      },
      opts,
    );
    const [home] = saveLinkedCalendars(
      [
        cal("primary", {
          useForBlocks: true,
          isDefaultTarget: true,
          timeMapId: weekend.id,
        }),
      ],
      opts,
    );
    const { created } = createTasks(
      { project: "Perso", createProject: true, tasks: [{ title: "Run" }] },
      { kind: "guardian", source: "ui" },
      opts,
    );
    const task = created[0]!;
    // No project hours: the default calendar's hours.
    let r = resolveTimebox({ taskId: task.id }, opts);
    expect(r.project.name).toBe("Perso");
    expect(r.calendar?.id).toBe(home!.id);
    expect(r.hours).toMatchObject({ name: "Weekend", source: "calendar" });
    expect(r.showAs).toBe("busy");
    setProjectTimebox(
      task.projectId,
      { timeMapId: evenings.id, blockShowAs: "free" },
      opts,
    );
    r = resolveTimebox({ taskId: task.id }, opts);
    expect(r.hours).toMatchObject({ name: "Evenings", source: "project" });
    expect(r.showAs).toBe("free");
    // Removing those hours: the project falls back again.
    deleteTimeMap(evenings.id, opts);
    expect(resolveTimebox({ taskId: task.id }, opts).hours.name).toBe(
      "Weekend",
    );
  });

  test("discovery lists every account's calendars; Today reads only the chosen ones", async () => {
    const seen: string[] = [];
    const found = await discoverCalendars(deps(seen));
    expect(found.calendars.map((c) => `${c.account}:${c.externalId}`)).toEqual([
      "me@x.org:primary",
      "me@x.org:family@me@x.org",
      "pro@gmail.com:primary",
      "pro@gmail.com:family@pro@gmail.com",
    ]);
    expect(found.calendars[0]).toMatchObject({ primary: true, canWrite: true });
    expect(found.calendars[1]).toMatchObject({
      name: "Family",
      canWrite: false,
    });

    // Not chosen yet: each account's primary calendar.
    seen.length = 0;
    await readCalendarDay("2026-12-07", "Europe/Paris", deps(seen));
    expect(seen.sort()).toEqual([
      "me@x.org /calendar/v3/calendars/primary/events",
      "pro@gmail.com /calendar/v3/calendars/primary/events",
    ]);

    // Chosen: one calendar of the first account, plus one of an account
    // that is no longer connected (skipped).
    seen.length = 0;
    const day = await readCalendarDay(
      "2026-12-07",
      "Europe/Paris",
      deps(seen),
      [
        {
          provider: "google",
          account: "me@x.org",
          externalId: "family@me@x.org",
        },
        { provider: "google", account: "gone@x.org", externalId: "primary" },
      ],
    );
    expect(seen).toEqual([
      "me@x.org /calendar/v3/calendars/family%40me%40x.org/events",
    ]);
    expect(day.events).toHaveLength(1);
    expect(day.errors).toEqual([]);
  });
});
