import { describe, expect, test } from "bun:test";

import type { ToolContext } from "../../../../tools/types.js";
import type { CalendarDeps } from "./calendar-day.js";
import { saveTimeMap, setProjectTimebox } from "./calendars.js";
import { localTimeAt } from "./dates.js";
import { createTasksDb } from "./db.js";
import { planDay, type PlanTask, proposeDayPlan } from "./plan-day.js";
import { createTasks, listProjects, moveTasks } from "./store.js";
import { executeTodoPlanDay } from "./tool-handlers.js";
import type { TodoActor, TodoStoreOptions } from "./types.js";

const TZ = "Europe/Paris";
const DAY = "2026-12-07"; // a Monday
const at = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00+01:00`);
const assistant: TodoActor = {
  kind: "assistant",
  source: "chat",
  conversationId: "conv-1",
};
const context: ToolContext = {
  workingDir: "/tmp",
  conversationId: "conv-1",
  trustClass: "guardian",
};
type Span = [number, number];

function setup(): TodoStoreOptions {
  const { db } = createTasksDb(":memory:");
  return {
    db,
    clock: { now: at("09:05"), timeZone: TZ, dayStartHour: 4, today: DAY },
  };
}

const task = (id: string, over: Partial<PlanTask> = {}): PlanTask => ({
  id,
  title: id,
  projectId: "p",
  projectName: "P",
  estimateMinutes: 60,
  dueOn: null,
  rank: null,
  priorityName: null,
  orderKey: id,
  waiting: false,
  ...over,
});

const show = (plan: {
  blocks: { title: string; start: number; end: number }[];
}) =>
  plan.blocks.map(
    (b) => `${b.title} ${localTimeAt(b.start, TZ)}-${localTimeAt(b.end, TZ)}`,
  );

describe("proposeDayPlan", () => {
  const base = {
    date: DAY,
    timeZone: TZ,
    from: at("09:05"),
    hoursOf: (): Span[] => [[at("09:00"), at("18:00")]],
    busy: [[at("10:00"), at("11:00")]] satisfies Span[],
  };

  test("orders by deadline today, then level, then ranking, around busy time", () => {
    const plan = proposeDayPlan({
      ...base,
      tasks: [
        task("ranked-second", { rank: 0, orderKey: "b" }),
        task("norm", { rank: 2, orderKey: "a" }),
        task("ranked-first", { rank: 0, orderKey: "a", estimateMinutes: 30 }),
        task("due", { rank: 2, dueOn: DAY, estimateMinutes: 45 }),
        task("overdue", { dueOn: "2026-12-01", estimateMinutes: 20 }),
        task("due-later", { rank: 2, dueOn: "2026-12-20", orderKey: "z" }),
      ],
    });
    expect(show(plan)).toEqual([
      // Starts on the 15-minute grid after "now"; 20 min takes two steps.
      "overdue 09:15-09:45",
      // 45 min does not fit before the 10:00 meeting: after it.
      "due 11:00-11:45",
      "ranked-first 11:45-12:15",
      "ranked-second 12:15-13:15",
      "norm 13:15-14:15",
      "due-later 14:15-15:15",
    ]);
    expect(plan.unplaced).toEqual([]);
    expect(plan.plannedMinutes).toBe(285);
  });

  test("each project keeps to its own hours when they overlap", () => {
    const plan = proposeDayPlan({
      ...base,
      busy: [],
      hoursOf: (p) =>
        p === "work"
          ? [[at("09:00"), at("12:00")]]
          : [[at("11:00"), at("14:00")]],
      tasks: [
        task("home-asap", { projectId: "home", rank: 0, orderKey: "a" }),
        task("work-asap", {
          projectId: "work",
          rank: 0,
          orderKey: "b",
          estimateMinutes: 90,
        }),
        task("work-next", { projectId: "work", rank: 1, estimateMinutes: 60 }),
      ],
    });
    expect(show(plan)).toEqual([
      "work-asap 09:15-10:45",
      "home-asap 11:00-12:00",
    ]);
    // The shared hour went to the task ranked first; work-next has no room.
    expect(plan.unplaced.map((u) => `${u.title}:${u.reason}`)).toEqual([
      "work-next:no_room",
    ]);
  });

  test("splits a long task over slots, and says what cannot be placed", () => {
    const plan = proposeDayPlan({
      ...base,
      from: at("09:00"),
      hoursOf: () => [[at("09:00"), at("12:30")]],
      tasks: [
        task("long", { estimateMinutes: 120, rank: 0 }),
        task("no-duration", { estimateMinutes: null }),
        task("waiting", { waiting: true }),
        task("too-big", { estimateMinutes: 240, rank: 3 }),
      ],
    });
    expect(
      plan.blocks.map(
        (b) =>
          `${b.title} ${b.part} ${localTimeAt(b.start, TZ)}-${localTimeAt(b.end, TZ)}`,
      ),
    ).toEqual(["long 1/2 09:00-10:00", "long 2/2 11:00-12:00"]);
    expect(plan.unplaced.map((u) => `${u.title}:${u.reason}`).sort()).toEqual([
      "no-duration:no_duration",
      "too-big:no_room",
      "waiting:waiting",
    ]);
  });
});

describe("planDay", () => {
  const deps = (events: unknown[]): CalendarDeps => ({
    listAccounts: (provider) => (provider === "google" ? ["me@x.org"] : []),
    connect: async () => ({
      request: async () => ({
        status: 200,
        headers: {},
        body: { items: events },
      }),
    }),
  });
  const meeting = {
    id: "m",
    summary: "Meeting",
    start: { dateTime: `${DAY}T10:00:00+01:00` },
    end: { dateTime: `${DAY}T11:30:00+01:00` },
  };

  test("plans today's tasks in project hours, by the cross-project ranking", async () => {
    const opts = setup();
    for (const [project, titles] of [
      ["Desk", ["Desk one", "Desk two"]],
      ["Home", ["Home one"]],
    ] as const) {
      createTasks(
        {
          tasks: titles.map((title) => ({
            title,
            doOn: DAY,
            estimateMinutes: 30,
            priority: "asap",
          })),
          project,
          createProject: true,
        },
        assistant,
        opts,
      );
    }
    createTasks(
      {
        tasks: [
          { title: "Tomorrow", doOn: "2026-12-08", estimateMinutes: 30 },
          { title: "No estimate", doOn: DAY },
        ],
        project: "Desk",
      },
      assistant,
      opts,
    );
    const mornings = saveTimeMap(
      {
        name: "Mornings",
        windows: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "12:00" }],
      },
      opts,
    );
    const desk = listProjects(opts).find((p) => p.name === "Desk")!;
    setProjectTimebox(desk.id, { timeMapId: mornings.id }, opts);
    const first = await planDay(undefined, opts, deps([meeting]));
    const id = (title: string) =>
      [...first.blocks, ...first.unplaced].find((b) => b.title === title)!
        .taskId;
    // The guardian ranks Home one above everything on the board.
    moveTasks(
      { ids: [id("Home one")], priority: "asap", beforeId: id("Desk one") },
      assistant,
      opts,
    );
    const plan = await planDay(undefined, opts, deps([meeting]));
    // Home one is ranked first and takes the half hour before the meeting;
    // Desk one takes the half hour left after it in Desk's morning hours,
    // and Desk two no longer fits.
    expect(show(plan)).toEqual([
      "Home one 09:15-09:45",
      "Desk one 11:30-12:00",
    ]);
    expect(plan.unplaced.map((u) => `${u.title}:${u.reason}`).sort()).toEqual([
      "Desk two:no_room",
      "No estimate:no_duration",
    ]);
    expect(plan.noCalendar).toBe(false);
  });

  test("the tool gives the proposal in local time and says nothing is written", async () => {
    const opts = setup();
    createTasks(
      {
        tasks: [{ title: "Write report", doOn: DAY, estimateMinutes: 45 }],
        project: "Desk",
        createProject: true,
      },
      assistant,
      opts,
    );
    const result = await executeTodoPlanDay({}, context, opts, {
      listAccounts: () => [],
      connect: async () => {
        throw new Error("none");
      },
    });
    expect(result.isError).toBe(false);
    expect(result.content).toContain("- 09:15–10:00 Write report [Desk]");
    expect(result.content).toContain("Nothing is written to a calendar");
    expect(result.content).toContain("No calendar is connected");
  });
});
