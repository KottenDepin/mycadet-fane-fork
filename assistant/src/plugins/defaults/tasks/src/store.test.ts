import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { createTasksDb } from "./db.js";
import { todoEvents } from "./schema.js";
import {
  clearOriginConversation,
  completeTasks,
  convertProjectToTask,
  convertTaskToProject,
  createTasks,
  deleteTasks,
  getTask,
  getTaskDetail,
  listPriorityLevels,
  moveTasks,
  resolveTaskRef,
  restoreTask,
  setPriorityScale,
  updateTasks,
  upsertProject,
} from "./store.js";
import {
  type TodoActor,
  TodoInputError,
  type TodoStoreOptions,
} from "./types.js";
import { listView, projectBoard, taskMissingFields } from "./views.js";

const assistant: TodoActor = {
  kind: "assistant",
  source: "chat",
  conversationId: "conv-1",
};

function setup(today = "2026-12-01") {
  const { db } = createTasksDb(":memory:");
  const opts: TodoStoreOptions & { setToday(d: string): void } = {
    db,
    clock: {
      now: Date.parse(`${today}T10:00:00Z`),
      timeZone: "Europe/Paris",
      dayStartHour: 4,
      today,
    },
    setToday(d: string) {
      opts.clock = {
        ...opts.clock,
        today: d,
        now: Date.parse(`${d}T10:00:00Z`),
      };
    },
  };
  return opts;
}

function titles(result: ReturnType<typeof listView>, key: string): string[] {
  return result.groups
    .find((g) => g.key === key)!
    .items.map((i) => (i.isPreview ? `(${i.task.title})` : i.task.title));
}

describe("tasks store", () => {
  test("seeds Inbox and the default priority scale on first use", () => {
    const opts = setup();
    const { created } = createTasks(
      { tasks: [{ title: "Buy milk" }] },
      assistant,
      opts,
    );
    expect(created[0]!.projectId).toBeTruthy();
    const detail = getTaskDetail(created[0]!.id, opts);
    expect(detail.project.name).toBe("Inbox");
    expect(detail.task.originConversationId).toBe("conv-1");
    expect(listPriorityLevels(opts).map((l) => l.key)).toEqual([
      "asap",
      "next",
      "norm",
    ]);
  });

  test("creates a nested plan and completes it with cascade", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        project: "Launch",
        createProject: true,
        tasks: [
          {
            title: "Ship v1",
            dueOn: "friday",
            subtasks: [
              { title: "Write docs" },
              { title: "Fix bugs", subtasks: [{ title: "Bug 1" }] },
            ],
          },
        ],
      },
      assistant,
      opts,
    );
    const root = created[0]!;
    expect(root.dueOn).toBe("2026-12-04");
    const outline = listView({ view: "project", project: "Launch" }, opts);
    expect(
      outline.groups[0]!.items.map(
        (i) => `${"  ".repeat(i.depth)}${i.task.title}`,
      ),
    ).toEqual(["Ship v1", "  Write docs", "  Fix bugs", "    Bug 1"]);
    expect(outline.groups[0]!.items[0]!.progress).toEqual({
      done: 0,
      total: 2,
    });

    // A summary task with open subtasks is refused without cascade.
    expect(() => completeTasks({ ids: [root.id] }, assistant, opts)).toThrow(
      /3 open subtask/,
    );
    const result = completeTasks(
      { ids: [root.id], cascade: true },
      assistant,
      opts,
    );
    expect(result.changed[0]!.status).toBe("done");
    expect(
      listView({ view: "project", project: "Launch" }, opts).groups[0]!.items,
    ).toEqual([]);
  });

  test("suggests completing a parent when its last child closes", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          { title: "Parent", subtasks: [{ title: "A" }, { title: "B" }] },
        ],
      },
      assistant,
      opts,
    );
    const kids = getTaskDetail(created[0]!.id, opts).subtree.map(
      (d) => d.task.id,
    );
    const first = completeTasks({ ids: [kids[0]!] }, assistant, opts);
    expect(first.suggestions).toEqual([]);
    const second = completeTasks({ ids: [kids[1]!] }, assistant, opts);
    expect(second.suggestions[0]).toContain('"Parent"');
  });

  test("today groups overdue, today and rolled-over tasks by priority", () => {
    const opts = setup();
    createTasks(
      {
        tasks: [
          { title: "Late invoice", dueOn: "2026-11-28" },
          { title: "Call bank", doOn: "today", priority: "norm" },
          { title: "Urgent", doOn: "today", priority: "ASAP" },
          { title: "Yesterday's plan", doOn: "yesterday" },
          { title: "Next week", doOn: "+7d" },
          { title: "Parked", doOn: "today", someday: true },
        ],
      },
      assistant,
      opts,
    );
    const today = listView({ view: "today" }, opts);
    expect(titles(today, "overdue")).toEqual(["Late invoice"]);
    expect(titles(today, "today")).toEqual(["Urgent", "Call bank"]);
    expect(titles(today, "rolled_over")).toEqual(["Yesterday's plan"]);
    expect(listView({ view: "today", priority: ["asap"] }, opts).total).toBe(1);
  });

  test("a custom priority scale is used by name and key", () => {
    const opts = setup();
    setPriorityScale(
      {
        levels: [
          { key: "a", name: "A", color: "#f00" },
          { key: "b", name: "B" },
          { key: "c", name: "C", isDefault: true },
        ],
      },
      assistant,
      opts,
    );
    const { moved } = setPriorityScale(
      { remove: { key: "asap", moveTo: "a" } },
      assistant,
      opts,
    );
    expect(moved).toBe(0);
    setPriorityScale({ remove: { key: "next" } }, assistant, opts);
    setPriorityScale({ remove: { key: "norm" } }, assistant, opts);
    expect(listPriorityLevels(opts).map((l) => l.name)).toEqual([
      "A",
      "B",
      "C",
    ]);
    const { created } = createTasks(
      {
        tasks: [{ title: "Default level" }, { title: "Hot", priority: "a" }],
      },
      assistant,
      opts,
    );
    expect(getTaskDetail(created[0]!.id, opts).priority?.name).toBe("C");
    expect(getTaskDetail(created[1]!.id, opts).priority?.name).toBe("A");
    expect(() =>
      createTasks(
        { tasks: [{ title: "x", priority: "ASAP" }] },
        assistant,
        opts,
      ),
    ).toThrow(/A \(a\)/);
  });

  test("a weekly task rolls forward, keeps series memory and shows one preview row", () => {
    const opts = setup(); // Tue 2026-12-01
    const { created } = createTasks(
      {
        tasks: [
          {
            title: "Weekly review",
            recurrence: "FREQ=WEEKLY;BYDAY=TU",
            notes: "Checklist: inbox zero, calendar, projects",
            links: [
              {
                kind: "email",
                provider: "gmail",
                externalId: "m1",
                threadId: "t1",
                title: "Accountant",
              },
            ],
            subtasks: [{ title: "Inbox zero" }],
          },
        ],
      },
      assistant,
      opts,
    );
    const first = created[0]!;
    expect(first.doOn).toBe("2026-12-01");
    expect(first.notes).toBeNull();

    // One real row today, one greyed preview next Tuesday — not seven rows.
    const upcoming = listView({ view: "upcoming", days: 14 }, opts);
    expect(titles(upcoming, "2026-12-01")).toEqual(["Weekly review"]);
    expect(titles(upcoming, "2026-12-08")).toEqual(["(Weekly review)"]);
    expect(
      upcoming.groups.flatMap((g) => g.items).filter((i) => i.isPreview),
    ).toHaveLength(1);

    updateTasks(
      { ids: [first.id], appendNotes: "This time: Q4 numbers sent" },
      assistant,
      opts,
    );
    const result = completeTasks(
      { ids: [first.id], cascade: true },
      assistant,
      opts,
    );
    expect(result.createdInstances).toHaveLength(1);
    const next = result.createdInstances[0]!;
    expect(next.doOn).toBe("2026-12-08");
    expect(next.notes).toBeNull();

    const detail = getTaskDetail(next.id, opts);
    expect(detail.series!.row.notes).toContain("Checklist");
    expect(detail.series!.links.map((l) => l.title)).toEqual(["Accountant"]);
    expect(detail.previousSessions[0]!.task.notes).toBe(
      "This time: Q4 numbers sent",
    );
    expect(detail.subtree.map((d) => [d.task.title, d.task.status])).toEqual([
      ["Inbox zero", "todo"],
    ]);
  });

  test("a schedule series catches up; after_completion counts from completion", () => {
    const opts = setup("2026-12-10");
    const { created } = createTasks(
      {
        tasks: [
          {
            title: "Water plants",
            recurrence: "FREQ=DAILY",
            doOn: "2026-12-05",
          },
        ],
      },
      assistant,
      opts,
    );
    const r1 = completeTasks({ ids: [created[0]!.id] }, assistant, opts);
    expect(r1.createdInstances[0]!.doOn).toBe("2026-12-10");

    const { created: c2 } = createTasks(
      {
        tasks: [
          {
            title: "Haircut",
            recurrence: "FREQ=WEEKLY;INTERVAL=4",
            recurrenceMode: "after_completion",
            doOn: "2026-12-01",
          },
        ],
      },
      assistant,
      opts,
    );
    const r2 = completeTasks({ ids: [c2[0]!.id] }, assistant, opts);
    expect(r2.createdInstances[0]!.doOn).toBe("2027-01-07");
  });

  test("COUNT ends the series and skip moves the instance", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          { title: "Course", recurrence: "FREQ=DAILY;COUNT=2", doOn: "today" },
        ],
      },
      assistant,
      opts,
    );
    const second = completeTasks({ ids: [created[0]!.id] }, assistant, opts)
      .createdInstances[0]!;
    expect(
      completeTasks({ ids: [second.id] }, assistant, opts).createdInstances,
    ).toEqual([]);

    const { created: c2 } = createTasks(
      {
        tasks: [
          {
            title: "Gym",
            recurrence: "FREQ=WEEKLY;BYDAY=TU,TH",
            doOn: "today",
          },
        ],
      },
      assistant,
      opts,
    );
    const skipped = completeTasks(
      { ids: [c2[0]!.id], action: "skip_occurrence" },
      assistant,
      opts,
    );
    expect(skipped.changed[0]!.doOn).toBe("2026-12-03");
    expect(skipped.changed[0]!.status).toBe("todo");
  });

  test("Someday hides tasks, pauses series and clears past dates on return", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          {
            title: "Learn piano",
            doOn: "today",
            dueOn: "2026-12-05",
            recurrence: "FREQ=WEEKLY",
          },
        ],
      },
      assistant,
      opts,
    );
    const id = created[0]!.id;
    updateTasks({ ids: [id], set: { someday: true } }, assistant, opts);
    expect(listView({ view: "today" }, opts).total).toBe(0);
    expect(listView({ view: "upcoming" }, opts).total).toBe(0);
    expect(
      titles(
        listView({ view: "someday" }, opts),
        getTaskDetail(id, opts).project.id,
      ),
    ).toEqual(["Learn piano"]);
    expect(getTaskDetail(id, opts).series!.row.pausedAt).not.toBeNull();
    // Completing a paused instance does not create the next one.
    opts.setToday("2026-12-20");
    const { messages } = updateTasks(
      { ids: [id], set: { someday: false } },
      assistant,
      opts,
    );
    expect(messages[0]).toContain(
      "cleared past do date 2026-12-01 and due date 2026-12-05",
    );
    const back = getTaskDetail(id, opts);
    expect([
      back.task.doOn,
      back.task.dueOn,
      back.series!.row.pausedAt,
    ]).toEqual([null, null, null]);
  });

  test("a one-off task that becomes repeating moves its notes and links to the series", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          {
            title: "Pay rent",
            notes: "IBAN in 1Password",
            links: [{ kind: "url", url: "https://bank.example" }],
          },
        ],
      },
      assistant,
      opts,
    );
    updateTasks(
      {
        ids: [created[0]!.id],
        set: { recurrence: "FREQ=MONTHLY;BYMONTHDAY=1" },
      },
      assistant,
      opts,
    );
    const detail = getTaskDetail(created[0]!.id, opts);
    expect(detail.task.notes).toBeNull();
    expect(detail.task.doOn).toBe("2026-12-01");
    expect(detail.series!.row.notes).toBe("IBAN in 1Password");
    expect(detail.series!.links).toHaveLength(1);
    expect(detail.links).toHaveLength(0);
    updateTasks(
      { ids: [created[0]!.id], set: { notes: "Paid late this month" } },
      assistant,
      opts,
    );
    updateTasks(
      {
        ids: [created[0]!.id],
        appendNotes: "Landlord: Mr X",
        notesScope: "series",
      },
      assistant,
      opts,
    );
    const after = getTaskDetail(created[0]!.id, opts);
    expect(after.task.notes).toBe("Paid late this month");
    expect(after.series!.row.notes).toBe("IBAN in 1Password\n\nLandlord: Mr X");
  });

  test("moves reorder siblings, reparent with cycle checks and drive board columns", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        project: "Home",
        createProject: true,
        tasks: [{ title: "A" }, { title: "B" }, { title: "C" }],
      },
      assistant,
      opts,
    );
    const [a, b, c] = z
      .tuple([z.string(), z.string(), z.string()])
      .parse(created.map((t) => t.id));
    moveTasks({ ids: [c], beforeId: a }, assistant, opts);
    expect(
      titles(listView({ view: "project", project: "Home" }, opts), "open"),
    ).toEqual(["C", "A", "B"]);
    moveTasks({ ids: [b], parentId: a }, assistant, opts);
    expect(() => moveTasks({ ids: [a], parentId: b }, assistant, opts)).toThrow(
      /under itself/,
    );
    moveTasks({ ids: [c], column: "in progress" }, assistant, opts);
    const board = projectBoard("Home", opts);
    expect(
      board.columns
        .find((col) => col.status === "in_progress")!
        .items.map((i) => i.task.title),
    ).toEqual(["C"]);
    moveTasks({ ids: [b], column: "done" }, assistant, opts);
    expect(getTaskDetail(b, opts).task.status).toBe("done");

    upsertProject(
      {
        name: "Home",
        boardMode: "custom",
        columns: [
          { name: "Backlog", mapsToStatus: "todo" },
          { name: "Shipped", mapsToStatus: "done" },
        ],
      },
      opts,
    );
    moveTasks({ ids: [c], column: "Shipped" }, assistant, opts);
    expect(getTaskDetail(c, opts).task.status).toBe("done");
  });

  test("delete is soft and restorable with its subtree; conversation deletion clears origin", () => {
    const opts = setup();
    const { created } = createTasks(
      { tasks: [{ title: "Trip", subtasks: [{ title: "Book flight" }] }] },
      assistant,
      opts,
    );
    expect(
      deleteTasks({ ids: [created[0]!.id] }, assistant, opts).deleted,
    ).toBe(2);
    expect(listView({ view: "inbox" }, opts).total).toBe(0);
    expect(restoreTask(created[0]!.id, assistant, opts).restored).toBe(2);
    expect(listView({ view: "inbox" }, opts).total).toBe(2);
    expect(clearOriginConversation("conv-1", opts)).toBe(2);
  });

  test("inbox lists tasks missing project, duration, deadline or priority", () => {
    const opts = setup();
    upsertProject({ name: "Work" }, opts);
    createTasks(
      {
        tasks: [
          { title: "No project" },
          { title: "Parked idea", someday: true },
        ],
      },
      assistant,
      opts,
    );
    createTasks(
      {
        project: "Work",
        tasks: [
          {
            title: "Complete",
            dueOn: "friday",
            priority: "asap",
            estimateMinutes: 30,
          },
          { title: "No duration", dueOn: "friday", priority: "asap" },
          { title: "Parked at work", someday: true },
          {
            title: "Weekly sync",
            recurrence: "FREQ=WEEKLY",
            priority: "norm",
            estimateMinutes: 15,
          },
          {
            title: "Summary",
            subtasks: [
              {
                title: "Leaf",
                dueOn: "friday",
                priority: "norm",
                estimateMinutes: 5,
              },
            ],
          },
        ],
      },
      assistant,
      opts,
    );
    const inbox = listView({ view: "inbox" }, opts).groups[0]!.items;
    const byTitle = new Map(inbox.map((i) => [i.task.title, i.missing]));
    expect([...byTitle.keys()].sort()).toEqual([
      "No duration",
      "No project",
      "Parked idea",
    ]);
    expect(byTitle.get("No project")).toEqual([
      "project",
      "duration",
      "deadline",
      "priority",
    ]);
    expect(byTitle.get("No duration")).toEqual(["duration"]);
    // A Someday idea only needs a title and a project.
    expect(byTitle.get("Parked idea")).toEqual(["project"]);
  });

  test("outline holds every project as a node; boards show only leaf tasks", () => {
    const opts = setup();
    createTasks(
      {
        project: "Launch",
        createProject: true,
        tasks: [
          {
            title: "Deck",
            subtasks: [{ title: "Outline" }, { title: "Numbers" }],
          },
          { title: "Solo" },
        ],
      },
      assistant,
      opts,
    );
    const outline = listView({ view: "outline" }, opts);
    expect(outline.groups.map((g) => g.title)).toEqual([
      "No project",
      "Launch",
    ]);
    expect(
      outline.groups[1]!.items.map(
        (i) =>
          `${i.depth}:${i.task.title}:${i.hasChildren}:${i.openDescendants}`,
      ),
    ).toEqual([
      "0:Deck:true:2",
      "1:Outline:false:0",
      "1:Numbers:false:0",
      "0:Solo:false:0",
    ]);
    const cards = (board: ReturnType<typeof projectBoard>) =>
      board.columns.flatMap((c) => c.items.map((i) => i.task.title)).sort();
    expect(cards(projectBoard("Launch", opts))).toEqual([
      "Numbers",
      "Outline",
      "Solo",
    ]);
    expect(cards(projectBoard("all", opts))).toEqual([
      "Numbers",
      "Outline",
      "Solo",
    ]);
  });

  test("a top-level task becomes a project and back", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          {
            title: "Renovation",
            subtasks: [
              { title: "Quotes", subtasks: [{ title: "Call plumber" }] },
              { title: "Paint" },
            ],
          },
        ],
      },
      assistant,
      opts,
    );
    const { project, moved } = convertTaskToProject(
      created[0]!.id,
      assistant,
      opts,
    );
    expect(moved).toBe(3);
    const outline = listView({ view: "project", project: project.id }, opts);
    expect(
      outline.groups[0]!.items.map((i) => `${i.depth}:${i.task.title}`),
    ).toEqual(["0:Quotes", "1:Call plumber", "0:Paint"]);
    const back = convertProjectToTask(project.id, undefined, assistant, opts);
    expect(back.moved).toBe(3);
    const inbox = listView({ view: "outline" }, opts).groups[0]!.items;
    expect(inbox.map((i) => `${i.depth}:${i.task.title}`)).toEqual([
      "0:Renovation",
      "1:Quotes",
      "2:Call plumber",
      "1:Paint",
    ]);
  });

  test("invalid input gives fixable messages", () => {
    const opts = setup();
    expect(() =>
      createTasks(
        { tasks: [{ title: "x", dueOn: "someday" }] },
        assistant,
        opts,
      ),
    ).toThrow(/not a date/);
    expect(() =>
      createTasks(
        { tasks: [{ title: "x", recurrence: "FREQ=HOURLY" }] },
        assistant,
        opts,
      ),
    ).toThrow(/Invalid recurrence/);
    expect(() =>
      createTasks(
        { project: "Nope", tasks: [{ title: "x" }] },
        assistant,
        opts,
      ),
    ).toThrow(/create_project/);
    const { created } = createTasks(
      { tasks: [{ title: "x" }] },
      assistant,
      opts,
    );
    expect(() =>
      updateTasks(
        { ids: [created[0]!.id], set: { status: "done" } },
        assistant,
        opts,
      ),
    ).toThrow(/todo_complete/);
  });
});

describe("tasks board grouped by priority and quick filters", () => {
  const cardTitles = (board: ReturnType<typeof projectBoard>) =>
    Object.fromEntries(
      board.columns.map((c) => [c.name, c.items.map((i) => i.task.title)]),
    );

  test("one column per level, highest first, then No priority; open tasks only", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          { title: "Hot", priority: "asap" },
          { title: "Routine", priority: "norm", status: "in_progress" },
          { title: "Loose" },
          { title: "Finished", priority: "asap" },
        ],
      },
      assistant,
      opts,
    );
    completeTasks(
      { ids: [created[3]!.id], action: "complete" },
      assistant,
      opts,
    );
    const board = projectBoard("all", opts, { groupBy: "priority" });
    expect(board.columns.map((c) => c.name)).toEqual([
      "ASAP",
      "NEXT",
      "NORM",
      "No priority",
    ]);
    expect(cardTitles(board)).toEqual({
      ASAP: ["Hot"],
      NEXT: [],
      NORM: ["Routine"],
      "No priority": ["Loose"],
    });
  });

  test("dropping on a priority column sets priority and order, never status", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          { title: "Hot", priority: "asap" },
          { title: "Routine", priority: "norm", status: "in_progress" },
        ],
      },
      assistant,
      opts,
    );
    const [hot, routine] = created;
    moveTasks(
      { ids: [routine!.id], priority: "asap", beforeId: hot!.id },
      assistant,
      opts,
    );
    const detail = getTaskDetail(routine!.id, opts);
    expect(detail.priority?.key).toBe("asap");
    expect(detail.task.status).toBe("in_progress");
    expect(
      cardTitles(projectBoard("all", opts, { groupBy: "priority" })).ASAP,
    ).toEqual(["Routine", "Hot"]);
    moveTasks({ ids: [routine!.id], priority: null }, assistant, opts);
    expect(getTaskDetail(routine!.id, opts).priority).toBeNull();
  });

  test("quick filters: next 7 days, this week (to Sunday) and unplanned", () => {
    const opts = setup(); // Tue 2026-12-01; the week ends Sun 2026-12-06
    createTasks(
      {
        tasks: [
          { title: "Rolled over", doOn: "2026-11-30" },
          { title: "Sunday", doOn: "2026-12-06" },
          { title: "Next Monday", doOn: "2026-12-07" },
          { title: "Later", doOn: "2026-12-20" },
          { title: "Unplanned" },
        ],
      },
      assistant,
      opts,
    );
    const titlesIn = (window: "next7" | "week" | "unplanned") =>
      projectBoard("all", opts, { window })
        .columns.flatMap((c) => c.items.map((i) => i.task.title))
        .sort();
    expect(titlesIn("next7")).toEqual(["Next Monday", "Rolled over", "Sunday"]);
    expect(titlesIn("week")).toEqual(["Rolled over", "Sunday"]);
    expect(titlesIn("unplanned")).toEqual(["Unplanned"]);
  });
});

describe("status board columns", () => {
  test("To do / Doing / Done; Waiting only while it holds cards", () => {
    const opts = setup();
    const { created } = createTasks(
      { tasks: [{ title: "Pending reply" }] },
      assistant,
      opts,
    );
    const names = () => projectBoard("all", opts).columns.map((c) => c.name);
    expect(names()).toEqual(["To do", "Doing", "Done"]);
    updateTasks(
      { ids: [created[0]!.id], set: { status: "waiting" } },
      assistant,
      opts,
    );
    expect(names()).toEqual(["To do", "Doing", "Waiting", "Done"]);
  });
});

describe("priority inheritance", () => {
  test("a subtask without its own priority uses its nearest parent's", () => {
    const opts = setup();
    createTasks(
      {
        tasks: [
          {
            title: "Launch",
            priority: "asap",
            subtasks: [
              { title: "Write copy" },
              { title: "Ship", priority: "norm" },
            ],
          },
        ],
      },
      assistant,
      opts,
    );
    const all = projectBoard("all", opts, { groupBy: "priority" });
    const byName = Object.fromEntries(
      all.columns.map((c) => [c.name, c.items.map((i) => i.task.title)]),
    );
    expect(byName.ASAP).toEqual(["Write copy"]);
    expect(byName.NORM).toEqual(["Ship"]);
    const copy = all.columns[0]!.items[0]!;
    expect(copy.priority?.inherited).toBe(true);
    const detail = getTaskDetail(copy.task.id, opts);
    expect(detail.priority).toBeNull();
    expect(detail.inheritedPriority?.key).toBe("asap");
    const inbox = listView({ view: "inbox" }, opts).groups[0]!.items;
    expect(
      inbox.find((i) => i.task.id === copy.task.id)?.missing ?? [],
    ).not.toContain("priority");
  });
});

describe("task card: what is missing to leave the Inbox", () => {
  test("lists the empty required fields, counting an inherited priority", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          {
            title: "Launch",
            priority: "asap",
            subtasks: [{ title: "Write copy", estimateMinutes: 30 }],
          },
        ],
        project: "Work",
        createProject: true,
      },
      assistant,
      opts,
    );
    const copy = getTaskDetail(created[0]!.id, opts).subtree.find(
      (d) => d.task.title === "Write copy",
    )!.task;
    expect(taskMissingFields(copy.id, opts)).toEqual(["deadline"]);
    const loose = createTasks({ tasks: [{ title: "Loose" }] }, assistant, opts);
    expect(taskMissingFields(loose.created[0]!.id, opts)).toEqual([
      "project",
      "duration",
      "deadline",
      "priority",
    ]);
  });
});

describe("no project", () => {
  test('"none", "no project" and the old "Inbox" all mean no project', () => {
    const opts = setup();
    const { created } = createTasks(
      { tasks: [{ title: "Filed" }], project: "Work", createProject: true },
      assistant,
      opts,
    );
    for (const ref of ["none", "No project", "Inbox"]) {
      moveTasks({ ids: [created[0]!.id], project: "Work" }, assistant, opts);
      moveTasks({ ids: [created[0]!.id], project: ref }, assistant, opts);
      expect(getTaskDetail(created[0]!.id, opts).project.isInbox).toBe(1);
    }
  });
  test("a cancelled card keeps the reason it was given, in its event", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          { title: "From a mail" },
          { title: "Plain" },
          { title: "Done" },
        ],
      },
      assistant,
      opts,
    );
    const ids = created.map((t) => t.id);
    completeTasks(
      { ids: [ids[0]!], action: "cancel", reason: "not_important" },
      assistant,
      opts,
    );
    completeTasks({ ids: [ids[1]!], action: "cancel" }, assistant, opts);
    // A reason only means something on a cancel.
    completeTasks(
      { ids: [ids[2]!], action: "complete", reason: "not_important" },
      assistant,
      opts,
    );
    const data = (id: string, kind: string) =>
      JSON.parse(
        opts
          .db!.select()
          .from(todoEvents)
          .all()
          .find((e) => e.taskId === id && e.kind === kind)!.data!,
      );
    expect(data(ids[0]!, "cancelled")).toEqual({
      source: "chat",
      reason: "not_important",
    });
    expect(data(ids[1]!, "cancelled")).toEqual({ source: "chat" });
    expect(data(ids[2]!, "completed")).toEqual({ source: "chat" });
  });
  test("cancelling a repeating task with its subtasks keeps them on the next occurrence", () => {
    const opts = setup();
    const { created, allIds } = createTasks(
      {
        tasks: [
          {
            title: "Weekly",
            doOn: "2026-12-01",
            recurrence: "FREQ=WEEKLY",
            subtasks: [{ title: "s1" }, { title: "s2" }, { title: "dropped" }],
          },
        ],
      },
      assistant,
      opts,
    );
    const dropped = allIds.find(
      (id) => getTaskDetail(id, opts).task.title === "dropped",
    )!;
    // Dropped by hand before the close: it does not come back.
    completeTasks({ ids: [dropped], action: "cancel" }, assistant, opts);
    const result = completeTasks(
      { ids: [created[0]!.id], action: "cancel", cascade: true },
      assistant,
      opts,
    );
    const next = result.createdInstances[0]!;
    expect(next.doOn).toBe("2026-12-08");
    const detail = getTaskDetail(next.id, opts);
    expect(
      detail.subtree.map((d) => `${d.task.title}:${d.task.status}`),
    ).toEqual(["s1:todo", "s2:todo"]);
  });

  test("a restored subtask whose parent is still deleted comes back at the top level", () => {
    const opts = setup();
    const { created, allIds } = createTasks(
      { tasks: [{ title: "Parent", subtasks: [{ title: "Kid" }] }] },
      assistant,
      opts,
    );
    const kid = allIds.find((id) => id !== created[0]!.id)!;
    deleteTasks({ ids: [kid] }, assistant, opts);
    opts.clock = { ...opts.clock, now: opts.clock!.now! + 1000 };
    deleteTasks({ ids: [created[0]!.id] }, assistant, opts);
    restoreTask(kid, assistant, opts);
    expect(getTaskDetail(kid, opts).task.parentId).toBeNull();
    const outline = listView({ view: "outline" }, opts);
    expect(
      outline.groups.flatMap((g) => g.items).map((i) => i.task.title),
    ).toContain("Kid");
  });

  test("a restored task never shares a sort key with a sibling", () => {
    const opts = setup();
    const { created } = createTasks(
      { tasks: [{ title: "one" }, { title: "two" }] },
      assistant,
      opts,
    );
    deleteTasks({ ids: [created[1]!.id] }, assistant, opts);
    const { created: later } = createTasks(
      { tasks: [{ title: "three" }, { title: "four" }] },
      assistant,
      opts,
    );
    // "three" took the key the deleted "two" still holds.
    expect(later[0]!.sortKey).toBe(created[1]!.sortKey);
    restoreTask(created[1]!.id, assistant, opts);
    const keys = [created[0]!, later[0]!, created[1]!, later[1]!].map(
      (t) => getTaskDetail(t.id, opts).task.sortKey,
    );
    expect(new Set(keys).size).toBe(4);
    // It sits right after the sibling that took its place.
    expect(keys[2]! > keys[1]! && keys[2]! < keys[3]!).toBe(true);
  });
  test("a board drop before or after a never-moved card lands next to it", () => {
    const opts = setup();
    createTasks(
      {
        tasks: ["A", "B", "C", "D", "E"].map((title) => ({ title })),
        project: "Desk",
        createProject: true,
      },
      assistant,
      opts,
    );
    const items = () => projectBoard("Desk", opts).columns[0]!.items;
    const order = () =>
      items()
        .map((i) => i.task.title)
        .join("");
    const id = (t: string) => items().find((i) => i.task.title === t)!.task.id;
    moveTasks(
      { ids: [id("E")], column: "todo", priority: "asap", beforeId: id("B") },
      assistant,
      opts,
    );
    expect(order()).toBe("AEBCD");
    moveTasks(
      { ids: [id("A")], column: "todo", priority: "asap", afterId: id("D") },
      assistant,
      opts,
    );
    expect(order()).toBe("EBCDA");
    moveTasks(
      { ids: [id("C")], column: "todo", afterId: id("E") },
      assistant,
      opts,
    );
    expect(order()).toBe("ECBDA");
  });
  test("board order is one ranking across projects", () => {
    const opts = setup();
    for (const [project, titles] of [
      ["Desk", ["A", "B", "C"]],
      ["Home", ["X", "Y", "Z"]],
    ] as const) {
      createTasks(
        {
          tasks: titles.map((title) => ({ title, priority: "asap" })),
          project,
          createProject: true,
        },
        assistant,
        opts,
      );
    }
    const asap = (ref: string) =>
      projectBoard(ref, opts, { groupBy: "priority" })
        .columns[0]!.items.map((i) => i.task.title)
        .join("");
    const id = (t: string) =>
      projectBoard("all", opts)
        .columns.flatMap((c) => c.items)
        .find((i) => i.task.title === t)!.task.id;
    const only = (letters: string) =>
      [...asap("all")].filter((c) => letters.includes(c)).join("");
    // Each project's own order survives the first cross-project drop.
    moveTasks(
      { ids: [id("Z")], priority: "asap", beforeId: id("A") },
      assistant,
      opts,
    );
    expect(asap("all")).toContain("ZA");
    expect(asap("Desk")).toBe("ABC");
    expect(only("XY")).toBe("XY");
    moveTasks(
      { ids: [id("B")], priority: "asap", afterId: id("X") },
      assistant,
      opts,
    );
    moveTasks(
      { ids: [id("C")], priority: "asap", beforeId: id("Z") },
      assistant,
      opts,
    );
    expect(asap("all")).toContain("XB");
    expect(asap("all")).toContain("CZA");
    // A project's board is the same ranking, filtered.
    expect(asap("Desk")).toBe(only("ABC"));
    expect(asap("Home")).toBe(only("XYZ"));
    // A drop inside one project leaves the other project's order alone.
    const desk = asap("Desk");
    moveTasks(
      { ids: [id("Y")], priority: "asap", beforeId: id("Z") },
      assistant,
      opts,
    );
    expect(asap("all")).toContain("CYZA");
    expect(asap("Desk")).toBe(desk);
    expect(asap("all")).toHaveLength(6);
  });

  test("a link only keeps an address that opens a page, a mail or Cadet", () => {
    const opts = setup();
    const add = (url: string) =>
      createTasks(
        { tasks: [{ title: "Read", links: [{ kind: "url", url }] }] },
        assistant,
        opts,
      );
    for (const url of [
      "https://example.com/a",
      "mailto:someone@example.com",
      "cadet://conversation/1",
    ]) {
      expect(add(url).created).toHaveLength(1);
    }
    for (const url of [
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "data:text/html,x",
      "file:///etc/passwd",
    ]) {
      expect(() => add(url)).toThrow(TodoInputError);
    }
  });
  test("card numbers: one per task, never reused, usable as a reference", () => {
    const opts = setup();
    const { created } = createTasks(
      {
        tasks: [
          { title: "First" },
          { title: "Water plants", recurrence: "FREQ=DAILY" },
          { title: "Third" },
        ],
      },
      assistant,
      opts,
    );
    expect(created.map((t) => getTask(t.id, opts).number)).toEqual([1, 2, 3]);
    expect(resolveTaskRef("#2", opts)).toBe(created[1]!.id);
    expect(resolveTaskRef(" 3 ", opts)).toBe(created[2]!.id);
    expect(resolveTaskRef(created[0]!.id, opts)).toBe(created[0]!.id);
    expect(() => resolveTaskRef("#99", opts)).toThrow(
      /No card with number #99/,
    );

    // The next time of a repeating task is a new card with its own number.
    const next = completeTasks(
      { ids: ["#2"].map((r) => resolveTaskRef(r, opts)) },
      assistant,
      opts,
    ).createdInstances[0]!;
    expect(getTask(next.id, opts).number).toBe(4);

    // A deleted card keeps its number: it is not given to the next task.
    deleteTasks({ ids: [next.id] }, assistant, opts);
    expect(() => resolveTaskRef("#4", opts)).toThrow();
    const later = createTasks({ tasks: [{ title: "Later" }] }, assistant, opts);
    expect(getTask(later.created[0]!.id, opts).number).toBe(5);

    const found = listView({ view: "search", query: "#3" }, opts);
    expect(
      found.groups.flatMap((g) => g.items).map((i) => i.task.title),
    ).toEqual(["Third"]);
  });

  test("search finds a card by the mail it is linked to", () => {
    const opts = setup();
    const assistant: TodoActor = { kind: "assistant", source: "chat" };
    createTasks(
      {
        tasks: [
          {
            title: "Pay the invoice",
            links: [
              {
                kind: "email",
                provider: "gmail",
                externalId: "18f0aa11bb22cc33",
                threadId: "18f0aa11bb22cc00",
              },
              {
                kind: "email",
                provider: "apple_mail",
                externalId: "Invoice-77@Billing.example",
              },
            ],
          },
          { title: "Unrelated" },
        ],
      },
      assistant,
      opts,
    );
    const titles = (query: string) =>
      listView({ view: "search", query }, opts)
        .groups.flatMap((g) => g.items)
        .map((i) => i.task.title);
    expect(titles("18f0aa11bb22cc33")).toEqual(["Pay the invoice"]);
    expect(titles("18f0aa11bb22cc00")).toEqual(["Pay the invoice"]);
    expect(titles("<invoice-77@billing.example>")).toEqual(["Pay the invoice"]);
    expect(titles("18f0aa11")).toEqual([]);
    expect(titles("has:mail")).toEqual(["Pay the invoice"]);
    const item = listView({ view: "search", query: "has:mail" }, opts)
      .groups[0]!.items[0]!;
    expect(item.mailIds).toEqual([
      "18f0aa11bb22cc33",
      "Invoice-77@Billing.example",
    ]);
    expect(
      listView({ view: "today" }, opts)
        .groups.flatMap((g) => g.items)
        .every((i) => i.mailIds === undefined),
    ).toBe(true);
  });

  test("only the guardian creates labels on the fly", () => {
    const opts = setup();
    const guardian: TodoActor = { kind: "guardian", source: "ui" };
    const { created } = createTasks(
      { tasks: [{ title: "Errand", labels: ["errand"] }] },
      guardian,
      opts,
    );
    expect(() =>
      updateTasks(
        { ids: [created[0]!.id], addLabels: ["waiting"] },
        assistant,
        opts,
      ),
    ).toThrow(/No label named "waiting"/);
    // An existing label is fine for the assistant.
    updateTasks(
      { ids: [created[0]!.id], addLabels: ["Errand"] },
      assistant,
      opts,
    );
    expect(getTaskDetail(created[0]!.id, opts).labels).toEqual(["errand"]);
  });
});
