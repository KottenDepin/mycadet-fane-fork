/**
 * The Tasks page against an in-memory Tasks backend, so its layouts can be
 * checked at any width without an assistant. The backend answers the
 * `/todo/*` reads with a small invented task list and accepts every write
 * without changing anything; a story is a picture, not a store.
 *
 * Each section has a phone story; Desktop keeps the wide layout in view.
 */

// Must load before anything that reads the injected config.
import "@/domains/tasks/tasks-story-config";

import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useEffect, useState } from "react";

import { TasksPage } from "@/domains/tasks/tasks-page";
import type {
  BoardColumn,
  CalendarSettings,
  CalendarWeek,
  PriorityLevel,
  Project,
  TaskDetail,
  TaskRow,
  TaskSummary,
  ViewGroup,
  ViewResult,
} from "@/domains/tasks/types";
import { useResolvedAssistantStore } from "@/stores/resolved-assistant-store";

const ASSISTANT_ID = "assistant-tasks-story";

function isoDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const TODAY = isoDay(0);

const PRIORITIES: PriorityLevel[] = [
  {
    id: "pl_asap",
    key: "asap",
    name: "ASAP",
    rank: 1,
    color: "#E5484D",
    isDefault: 0,
  },
  {
    id: "pl_next",
    key: "next",
    name: "NEXT",
    rank: 2,
    color: "#F5A524",
    isDefault: 0,
  },
  {
    id: "pl_norm",
    key: "norm",
    name: "NORM",
    rank: 3,
    color: "#5B7CFA",
    isDefault: 1,
  },
];

function project(
  id: string,
  name: string,
  color: string | null,
  inbox = 0,
): Project {
  return {
    id,
    name,
    color,
    icon: null,
    boardMode: "status",
    isInbox: inbox,
    archivedAt: null,
    sortKey: id,
    columns: [],
  };
}

const PROJECTS: Project[] = [
  project("prj_inbox", "Inbox", null, 1),
  project("prj_home", "Maison", "#30A46C"),
  project("prj_work", "Dossier client", "#5B7CFA"),
  project("prj_ideas", "Idées & Long terme", "#8E4EC6"),
];

let seq = 0;
function row(overrides: Partial<TaskRow>): TaskRow {
  seq += 1;
  return {
    id: `tsk_${seq}`,
    projectId: "prj_home",
    parentId: null,
    title: `Task ${seq}`,
    notes: null,
    status: "todo",
    boardColumnId: null,
    priorityLevelId: null,
    someday: 0,
    doOn: null,
    dueOn: null,
    dueAt: null,
    estimateMinutes: null,
    seriesId: null,
    occurrenceOn: null,
    sortKey: `k${String(seq).padStart(3, "0")}`,
    boardSortKey: null,
    collapsed: 0,
    completedAt: null,
    source: "ui",
    createdBy: "guardian",
    originConversationId: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const TASKS: TaskRow[] = [
  row({
    id: "t_renew",
    title: "Renouveler l'adhésion avant vendredi",
    projectId: "prj_home",
    doOn: TODAY,
    dueOn: isoDay(2),
    priorityLevelId: "pl_asap",
    estimateMinutes: 15,
  }),
  row({
    id: "t_shoes",
    title: "Déposer les chaussures chez le cordonnier",
    projectId: "prj_home",
    doOn: TODAY,
    priorityLevelId: "pl_next",
    estimateMinutes: 30,
  }),
  row({
    id: "t_deck",
    title: "Préparer la note de synthèse pour le comité de pilotage de jeudi",
    projectId: "prj_work",
    doOn: TODAY,
    dueOn: isoDay(3),
    priorityLevelId: "pl_asap",
    estimateMinutes: 120,
  }),
  row({
    id: "t_deck_1",
    title: "Rassembler les chiffres",
    projectId: "prj_work",
    parentId: "t_deck",
    doOn: TODAY,
    estimateMinutes: 45,
  }),
  row({
    id: "t_deck_2",
    title: "Rédiger le plan",
    projectId: "prj_work",
    parentId: "t_deck",
    status: "in_progress",
    estimateMinutes: 30,
  }),
  row({
    id: "t_deck_3",
    title: "Relire avec l'équipe",
    projectId: "prj_work",
    parentId: "t_deck",
    doOn: isoDay(2),
    estimateMinutes: 30,
  }),
  row({
    id: "t_call",
    title: "Rappeler le fournisseur",
    projectId: "prj_work",
    doOn: isoDay(1),
    status: "waiting",
    priorityLevelId: "pl_next",
  }),
  row({
    id: "t_invoice",
    title: "Vérifier la facture d'électricité",
    projectId: "prj_home",
    doOn: isoDay(4),
    estimateMinutes: 20,
  }),
  row({
    id: "t_tickets",
    title: "Réserver les billets",
    projectId: "prj_inbox",
  }),
  row({ id: "t_gift", title: "Idée cadeau pour Noël", projectId: "prj_inbox" }),
  row({
    id: "t_screen",
    title: "Écran e-paper du frigo",
    projectId: "prj_ideas",
    someday: 1,
  }),
  row({
    id: "t_piano",
    title: "Apprendre le piano",
    projectId: "prj_ideas",
    someday: 1,
  }),
  row({
    id: "t_done",
    title: "Envoyer le dossier",
    projectId: "prj_work",
    status: "done",
    completedAt: Date.now(),
  }),
];

function summarize(task: TaskRow): TaskSummary {
  const p = PROJECTS.find((x) => x.id === task.projectId)!;
  const level = PRIORITIES.find((l) => l.id === task.priorityLevelId) ?? null;
  const children = TASKS.filter((t) => t.parentId === task.id);
  let depth = 0;
  for (let parent = task.parentId; parent; depth += 1) {
    parent = TASKS.find((t) => t.id === parent)?.parentId ?? null;
  }
  const missing: TaskSummary["missing"] = p.isInbox
    ? ["project", "duration"]
    : [];
  return {
    task,
    depth,
    project: {
      id: p.id,
      name: p.name,
      color: p.color,
      icon: null,
      isInbox: !!p.isInbox,
    },
    priority: level
      ? {
          key: level.key,
          name: level.name,
          color: level.color,
          rank: level.rank,
          inherited: false,
        }
      : null,
    labels: [],
    progress: children.length
      ? {
          done: children.filter((c) => c.status === "done").length,
          total: children.length,
        }
      : null,
    recurring: null,
    isOverdue: false,
    isPreview: false,
    previewOn: null,
    parentTitle: task.parentId
      ? (TASKS.find((t) => t.id === task.parentId)?.title ?? null)
      : null,
    hasEmailLink: task.id === "t_call",
    hasChildren: children.length > 0,
    openDescendants: children.filter((c) => c.status !== "done").length,
    missing,
  };
}

const open = (t: TaskRow) => t.status !== "done" && t.status !== "cancelled";

/** Tasks in outline order: each task followed by its subtasks. */
function treeOrder(projectId: string): TaskRow[] {
  const walk = (parentId: string | null): TaskRow[] =>
    TASKS.filter((t) => t.projectId === projectId && t.parentId === parentId)
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .flatMap((t) => [t, ...walk(t.id)]);
  return walk(null);
}

function viewResult(view: ViewResult["view"], groups: ViewGroup[]): ViewResult {
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  return { view, today: TODAY, groups, total, truncated: 0 };
}

function taskView(view: string, query: URLSearchParams): ViewResult {
  switch (view) {
    case "today":
      return viewResult("today", [
        {
          key: "today",
          title: "Today",
          items: TASKS.filter((t) => open(t) && t.doOn === TODAY).map(
            summarize,
          ),
        },
      ]);
    case "upcoming":
      return viewResult(
        "upcoming",
        Array.from({ length: 7 }, (_, i) => isoDay(i)).map((date) => ({
          key: date,
          title: date,
          date,
          items: TASKS.filter((t) => open(t) && t.doOn === date).map(summarize),
        })),
      );
    case "inbox":
      return viewResult("inbox", [
        {
          key: "inbox",
          title: "Inbox",
          items: TASKS.filter(
            (t) => open(t) && t.projectId === "prj_inbox",
          ).map(summarize),
        },
      ]);
    case "someday":
      return viewResult("someday", [
        {
          key: "someday",
          title: "Someday",
          items: TASKS.filter((t) => open(t) && t.someday).map(summarize),
        },
      ]);
    case "outline":
      return viewResult(
        "outline",
        PROJECTS.map((p) => ({
          key: p.id,
          title: p.name,
          items: treeOrder(p.id).map(summarize),
        })),
      );
    case "search": {
      const q = (query.get("query") ?? "").toLowerCase();
      return viewResult("search", [
        {
          key: "search",
          title: "Search",
          items: TASKS.filter((t) => t.title.toLowerCase().includes(q)).map(
            summarize,
          ),
        },
      ]);
    }
    default:
      return viewResult("today", []);
  }
}

function board(
  projectId: string,
  group: string,
): { project: Project | null; columns: BoardColumn[] } {
  const leaves = TASKS.filter(
    (t) =>
      (projectId === "all" || t.projectId === projectId) &&
      !TASKS.some((c) => c.parentId === t.id) &&
      t.status !== "cancelled",
  );
  const columns: BoardColumn[] =
    group === "status"
      ? (
          [
            ["todo", "To do"],
            ["in_progress", "In progress"],
            ["waiting", "Waiting"],
            ["done", "Done"],
          ] as const
        ).map(([status, name]) => ({
          key: status,
          name,
          status,
          items: leaves.filter((t) => t.status === status).map(summarize),
        }))
      : [
          ...PRIORITIES.map((l) => ({
            key: l.key,
            name: l.name,
            status: "todo" as const,
            priorityKey: l.key,
            color: l.color,
            items: leaves
              .filter((t) => open(t) && t.priorityLevelId === l.id)
              .map(summarize),
          })),
          {
            key: "none",
            name: "No priority",
            status: "todo" as const,
            priorityKey: null,
            color: null,
            items: leaves
              .filter((t) => open(t) && !t.priorityLevelId)
              .map(summarize),
          },
        ];
  return {
    project: PROJECTS.find((p) => p.id === projectId) ?? null,
    columns,
  };
}

function detail(id: string): TaskDetail | null {
  const task = TASKS.find((t) => t.id === id);
  if (!task) {
    return null;
  }
  const subtree: TaskDetail["subtree"] = [];
  const walk = (parentId: string, depth: number) => {
    for (const child of TASKS.filter((t) => t.parentId === parentId)) {
      subtree.push({ task: child, depth });
      walk(child.id, depth + 1);
    }
  };
  walk(task.id, 1);
  const parentChain: TaskRow[] = [];
  for (let p = task.parentId; p;) {
    const parent = TASKS.find((t) => t.id === p)!;
    parentChain.unshift(parent);
    p = parent.parentId;
  }
  return {
    task,
    project: PROJECTS.find((p) => p.id === task.projectId)!,
    priority: PRIORITIES.find((l) => l.id === task.priorityLevelId) ?? null,
    inheritedPriority: null,
    labels: [],
    parentChain,
    subtree,
    links: [],
    series: null,
    previousSessions: [],
    history: [],
  };
}

const CALENDAR_ACCOUNT = {
  provider: "google" as const,
  account: "me@example.com",
};

function event(
  id: string,
  title: string,
  day: string,
  start: string,
  end: string,
) {
  return {
    id,
    title,
    start: `${day}T${start}:00`,
    end: `${day}T${end}:00`,
    allDay: false,
    blocking: true,
    ...CALENDAR_ACCOUNT,
  };
}

function calendarWeek(): CalendarWeek {
  return {
    from: TODAY,
    today: TODAY,
    timeZone: "Europe/Paris",
    hoursName: "Work hours",
    days: Array.from({ length: 7 }, (_, i) => {
      const date = isoDay(i);
      return {
        date,
        events:
          i % 2 === 0
            ? [event(`w${i}`, "Point d'équipe", date, "10:00", "11:00")]
            : [],
        hours: [{ start: "09:00", end: "19:00" }],
        workMinutes: 600,
        busyMinutes: i % 2 === 0 ? 60 : 0,
        freeMinutes: i % 2 === 0 ? 540 : 600,
        meetings: i % 2 === 0 ? 1 : 0,
      };
    }),
    accounts: [CALENDAR_ACCOUNT],
    errors: [],
  };
}

const CALENDAR_SETTINGS: CalendarSettings = {
  configured: true,
  accounts: [CALENDAR_ACCOUNT],
  errors: [],
  calendars: [
    {
      ...CALENDAR_ACCOUNT,
      externalId: "primary",
      name: "Agenda personnel",
      color: "#30A46C",
      primary: true,
      canWrite: true,
      id: "cal_1",
      useForBusy: true,
      useForBlocks: true,
      isDefaultTarget: true,
      timeMapId: null,
      missing: false,
    },
    {
      ...CALENDAR_ACCOUNT,
      externalId: "work",
      name: "Travail",
      color: "#5B7CFA",
      primary: false,
      canWrite: false,
      id: "cal_2",
      useForBusy: true,
      useForBlocks: false,
      isDefaultTarget: false,
      timeMapId: null,
      missing: false,
    },
  ],
  timeMaps: [
    {
      id: "tm_work",
      name: "Work hours",
      isDefault: true,
      windows: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "19:00" }],
    },
  ],
  projects: PROJECTS.map((p) => ({
    id: p.id,
    name: p.name,
    isInbox: !!p.isInbox,
    targetCalendarId: null,
    timeMapId: null,
    blockShowAs: "busy" as const,
  })),
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Answers one `/todo/*` request, or null to let it through. */
function answer(method: string, url: URL): Response | null {
  const match = url.pathname.match(/\/todo\/(.*)$/);
  if (!match) {
    return null;
  }
  const route = match[1]!;
  if (method !== "GET") {
    return json({ ok: true, ids: [], changed: [] });
  }
  let m: RegExpMatchArray | null;
  if ((m = route.match(/^views\/([^/]+)$/))) {
    return json(taskView(m[1]!, url.searchParams));
  }
  if ((m = route.match(/^projects\/([^/]+)\/board$/))) {
    return json(board(m[1]!, url.searchParams.get("group") ?? "priority"));
  }
  if ((m = route.match(/^tasks\/([^/]+)$/))) {
    const d = detail(m[1]!);
    return d ? json(d) : json({ error: { message: "Not found" } }, 404);
  }
  switch (route) {
    case "projects":
      return json({ projects: PROJECTS });
    case "priority-levels":
      return json({ levels: PRIORITIES });
    case "calendar/today":
      return json({
        date: TODAY,
        timeZone: "Europe/Paris",
        events: [
          event("e1", "Point d'équipe", TODAY, "10:00", "11:00"),
          event("e2", "Déjeuner", TODAY, "12:30", "13:30"),
        ],
        accounts: [CALENDAR_ACCOUNT],
        errors: [],
      });
    case "calendar/week":
      return json(calendarWeek());
    case "calendars":
      return json(CALENDAR_SETTINGS);
    case "settings":
      return json({});
    default:
      return json({});
  }
}

/** Puts the in-memory backend in front of `fetch` while it is mounted. */
function TasksBackend({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const previousAssistant = useResolvedAssistantStore.getState().assistantId;
    useResolvedAssistantStore.setState({ assistantId: ASSISTANT_ID });
    const realFetch = window.fetch;
    const fakeFetch = async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      const request = input instanceof Request ? input : null;
      const url = new URL(
        request ? request.url : String(input),
        window.location.href,
      );
      const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
      return answer(method, url) ?? realFetch(input, init);
    };
    window.fetch = Object.assign(fakeFetch, {
      preconnect: realFetch.preconnect,
    });
    setReady(true);
    return () => {
      window.fetch = realFetch;
      useResolvedAssistantStore.setState({ assistantId: previousAssistant });
    };
  }, []);
  return ready ? (
    <div style={{ height: "100vh", display: "flex" }}>{children}</div>
  ) : null;
}

const withTasksBackend: Decorator = (Story) => (
  <TasksBackend>
    <Story />
  </TasksBackend>
);

const TASK_PATHS = ["/assistant/tasks", "/assistant/tasks/:view"];

const meta = {
  title: "Tasks/Tasks page",
  component: TasksPage,
  decorators: [withTasksBackend],
  parameters: {
    layout: "fullscreen",
    router: { initialEntries: ["/assistant/tasks/today"], paths: TASK_PATHS },
  },
} satisfies Meta<typeof TasksPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const phone = (entry: string): Story => ({
  globals: { viewport: { value: "sbMobile", isRotated: false } },
  parameters: {
    router: { initialEntries: [entry], paths: TASK_PATHS },
  },
});

export const Desktop: Story = {};
export const PhoneToday: Story = phone("/assistant/tasks/today");
export const PhoneInbox: Story = phone("/assistant/tasks/inbox");
export const PhoneNext7: Story = phone("/assistant/tasks/next7");
export const PhoneNext7Week: Story = phone(
  "/assistant/tasks/next7?layout=week",
);
export const PhoneOutline: Story = phone("/assistant/tasks/outline");
export const PhoneBoards: Story = phone("/assistant/tasks/boards");
export const PhoneBoardsByStatus: Story = phone(
  "/assistant/tasks/boards?group=status",
);
export const PhoneSomeday: Story = phone("/assistant/tasks/someday");
export const PhoneCalendars: Story = phone("/assistant/tasks/calendars");
export const PhoneTaskCard: Story = phone("/assistant/tasks/today?task=t_deck");
