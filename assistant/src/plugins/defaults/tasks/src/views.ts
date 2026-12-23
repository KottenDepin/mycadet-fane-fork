/**
 * Read-side projections over the task store, shared by `todo_list`, the
 * Tasks REST routes and the widget snapshot. Design §4.2.
 *
 * A personal task list is small, so views load the live rows once and
 * filter in memory rather than composing SQL per view.
 */

import { eq } from "drizzle-orm";

import { addDays, weekdayOf } from "./dates.js";
import { describeRrule, nextOccurrence, parseRrule } from "./rrule.js";
import { todoTaskLinks } from "./schema.js";
import {
  isSeriesActive,
  labelsByTask,
  listBoardColumns,
  listPriorityLevels,
  listProjects,
  loadLiveTasks,
  loadSeries,
  todoContext,
} from "./store.js";
import {
  isOpenStatus,
  type PriorityLevelRow,
  type ProjectRow,
  type SeriesRow,
  TASK_STATUSES,
  type TaskRow,
  type TaskStatus,
  TodoInputError,
  type TodoStoreOptions,
} from "./types.js";

export const VIEW_NAMES = [
  "today",
  "upcoming",
  "overdue",
  "inbox",
  "outline",
  "project",
  "search",
  "completed",
  "waiting",
  "someday",
] as const;
export type ViewName = (typeof VIEW_NAMES)[number];

export interface TaskSummary {
  task: TaskRow;
  depth: number;
  /** `isInbox`: the container for tasks with no project yet. */
  project: Pick<ProjectRow, "id" | "name" | "color" | "icon"> & {
    isInbox: boolean;
  };
  /** Own or inherited from the nearest parent (`inherited` true). */
  priority:
    | (Pick<PriorityLevelRow, "key" | "name" | "color" | "rank"> & {
        inherited: boolean;
      })
    | null;
  labels: string[];
  progress: { done: number; total: number } | null;
  /** Sentence for a repeating task ("every week on Monday"), else null. */
  recurring: string | null;
  isOverdue: boolean;
  /** Greyed next occurrence of a repeating series (not a stored task). */
  isPreview: boolean;
  previewOn: string | null;
  parentTitle: string | null;
  hasEmailLink: boolean;
  /** The ids of the mails the card is linked to; given in search results only. */
  mailIds?: string[];
  /** The task has subtasks (a summary task): no tick-off from lists. */
  hasChildren: boolean;
  /** Open subtasks anywhere below it. */
  openDescendants: number;
  /** Required fields still empty; non-empty means the task is in Inbox. */
  missing: MissingField[];
}

/**
 * Fields a task needs before it leaves the Inbox (triage). Summary tasks and
 * Someday ideas only need a title and a project; everything else also needs
 * a duration, a deadline (a repeating task's schedule counts) and a
 * priority.
 */
export const MISSING_FIELDS = [
  "title",
  "project",
  "duration",
  "deadline",
  "priority",
] as const;
export type MissingField = (typeof MISSING_FIELDS)[number];

export interface ViewGroup {
  key: string;
  title: string;
  date?: string;
  items: TaskSummary[];
}

export interface ViewResult {
  view: ViewName;
  today: string;
  groups: ViewGroup[];
  total: number;
  truncated: number;
}

export interface ViewParams {
  view: ViewName;
  project?: string;
  query?: string;
  labels?: string[];
  priority?: string[];
  days?: number;
  includeSubtasks?: boolean;
  includeDone?: boolean;
  limit?: number;
}

interface Snapshot {
  today: string;
  now: number;
  tasks: TaskRow[];
  byId: Map<string, TaskRow>;
  children: Map<string, TaskRow[]>;
  projects: Map<string, ProjectRow>;
  priorities: Map<string, PriorityLevelRow>;
  labels: Map<string, string[]>;
  series: Map<string, SeriesRow>;
  emailTaskIds: Set<string>;
  /** Mail ids by task id, or by `series:<id>` for a repeating task's links. */
  emailRefs: Map<string, string[]>;
  /** The linked mails' own ids (provider id, Message-ID), as written. */
  emailIds: Map<string, string[]>;
  emailSeriesIds: Set<string>;
}

function snapshot(opts: TodoStoreOptions): Snapshot {
  const ctx = todoContext(opts);
  const sub = { db: ctx.db, clock: ctx.clock };
  const tasks = loadLiveTasks(sub);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const children = new Map<string, TaskRow[]>();
  for (const t of tasks) {
    if (t.parentId) {
      children.set(t.parentId, [...(children.get(t.parentId) ?? []), t]);
    }
  }
  for (const list of children.values()) {
    list.sort(bySortKey);
  }
  const emailLinks = ctx.db
    .select({
      taskId: todoTaskLinks.taskId,
      seriesId: todoTaskLinks.seriesId,
      externalId: todoTaskLinks.externalId,
      threadId: todoTaskLinks.threadId,
    })
    .from(todoTaskLinks)
    .where(eq(todoTaskLinks.kind, "email"))
    .all();
  // The mail ids of a card (provider id, thread id, Message-ID), for search.
  const emailRefs = new Map<string, string[]>();
  const emailIds = new Map<string, string[]>();
  for (const l of emailLinks) {
    const owner = l.taskId ?? (l.seriesId ? `series:${l.seriesId}` : null);
    if (!owner) {
      continue;
    }
    const refs = [l.externalId, l.threadId]
      .filter((x): x is string => !!x)
      .map((x) => x.toLowerCase());
    emailRefs.set(owner, [...(emailRefs.get(owner) ?? []), ...refs]);
    if (l.externalId) {
      emailIds.set(owner, [...(emailIds.get(owner) ?? []), l.externalId]);
    }
  }
  return {
    today: ctx.clock.today,
    now: ctx.clock.now,
    emailRefs,
    emailIds,
    tasks,
    byId,
    children,
    projects: new Map(
      listProjects({ ...sub, includeArchived: true }).map((p) => [p.id, p]),
    ),
    priorities: new Map(
      listPriorityLevels({ ...sub, includeArchived: true }).map((l) => [
        l.id,
        l,
      ]),
    ),
    labels: labelsByTask(sub),
    series: loadSeries(sub),
    emailTaskIds: new Set(
      emailLinks.map((l) => l.taskId).filter((x): x is string => !!x),
    ),
    emailSeriesIds: new Set(
      emailLinks.map((l) => l.seriesId).filter((x): x is string => !!x),
    ),
  };
}

function bySortKey(a: TaskRow, b: TaskRow): number {
  return a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0;
}

/**
 * The priority a task works with: its own, else the nearest parent's
 * (SkedPal-style inheritance). `inherited` says it came from a parent.
 */
function effectivePriority(
  s: Snapshot,
  t: TaskRow,
): { level: PriorityLevelRow; inherited: boolean } | null {
  let cur: TaskRow | undefined = t;
  let inherited = false;
  while (cur) {
    const level = cur.priorityLevelId
      ? s.priorities.get(cur.priorityLevelId)
      : undefined;
    if (level) {
      return { level, inherited };
    }
    cur = cur.parentId ? s.byId.get(cur.parentId) : undefined;
    inherited = true;
  }
  return null;
}

function rankOf(s: Snapshot, t: TaskRow): number {
  return effectivePriority(s, t)?.level.rank ?? 999;
}

function byPriorityThenOrder(s: Snapshot) {
  return (a: TaskRow, b: TaskRow) =>
    rankOf(s, a) - rankOf(s, b) ||
    (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) ||
    bySortKey(a, b);
}

function summarize(s: Snapshot, t: TaskRow, depth = 0): TaskSummary {
  const project = s.projects.get(t.projectId)!;
  const effective = effectivePriority(s, t);
  const level = effective?.level;
  const kids = s.children.get(t.id) ?? [];
  const counted = kids.filter((k) => k.status !== "cancelled" && !k.someday);
  const series = t.seriesId ? s.series.get(t.seriesId) : undefined;
  return {
    task: t,
    depth,
    project: {
      id: project.id,
      name: project.name,
      color: project.color,
      icon: project.icon,
      // The system container for tasks with no project yet (shown as
      // "No project"); the Inbox itself is the triage view.
      isInbox: project.isInbox === 1,
    },
    priority: level
      ? {
          key: level.key,
          name: level.name,
          color: level.color,
          rank: level.rank,
          inherited: effective.inherited,
        }
      : null,
    labels: s.labels.get(t.id) ?? [],
    progress: counted.length
      ? {
          done: counted.filter((k) => k.status === "done").length,
          total: counted.length,
        }
      : null,
    recurring:
      series && series.endedAt === null
        ? describeRrule(parseRrule(series.rule))
        : null,
    isOverdue:
      isOpenStatus(t.status) && !t.someday && !!t.dueOn && t.dueOn < s.today,
    isPreview: false,
    previewOn: null,
    parentTitle: t.parentId ? (s.byId.get(t.parentId)?.title ?? null) : null,
    hasEmailLink:
      s.emailTaskIds.has(t.id) ||
      (!!t.seriesId && s.emailSeriesIds.has(t.seriesId)),
    hasChildren: kids.length > 0,
    openDescendants: openDescendants(s, t.id),
    missing: missingFields(s, t),
  };
}

function openDescendants(s: Snapshot, id: string): number {
  let n = 0;
  for (const child of s.children.get(id) ?? []) {
    if (isOpenStatus(child.status)) {
      n += 1;
    }
    n += openDescendants(s, child.id);
  }
  return n;
}

/**
 * What a task still lacks to leave the Inbox (the Inbox view's rule), for
 * the task card. Done, cancelled and unknown tasks lack nothing.
 */
/** A project's name; the container of unfiled tasks reads "No project". */
function projectTitle(project: ProjectRow): string {
  return project.isInbox ? "No project" : project.name;
}

export function taskMissingFields(
  id: string,
  opts: TodoStoreOptions = {},
): MissingField[] {
  const s = snapshot(opts);
  const t = s.byId.get(id);
  return t && isOpenStatus(t.status) ? missingFields(s, t) : [];
}

function missingFields(s: Snapshot, t: TaskRow): MissingField[] {
  const out: MissingField[] = [];
  if (!t.title.trim()) {
    out.push("title");
  }
  if (s.projects.get(t.projectId)?.isInbox) {
    out.push("project");
  }
  const isSummary = (s.children.get(t.id) ?? []).length > 0;
  if (t.someday || isSummary) {
    return out;
  }
  if (t.estimateMinutes === null) {
    out.push("duration");
  }
  const repeating =
    !!t.seriesId && isSeriesActive(s.series.get(t.seriesId) ?? null);
  if (!t.dueOn && !repeating) {
    out.push("deadline");
  }
  if (!effectivePriority(s, t)) {
    out.push("priority");
  }
  return out;
}

/** Open, scheduled-able tasks: not done, not Someday. */
function isActive(t: TaskRow): boolean {
  return isOpenStatus(t.status) && !t.someday;
}

function applyFilters(s: Snapshot, tasks: TaskRow[], p: ViewParams): TaskRow[] {
  let out = tasks;
  if (p.labels?.length) {
    const wanted = new Set(
      p.labels.map((l) => l.replace(/^@/, "").toLowerCase()),
    );
    out = out.filter((t) =>
      (s.labels.get(t.id) ?? []).some((l) => wanted.has(l.toLowerCase())),
    );
  }
  if (p.priority?.length) {
    const wanted = new Set(p.priority.map((k) => k.toLowerCase()));
    out = out.filter((t) => {
      const level = effectivePriority(s, t)?.level;
      return (
        !!level &&
        (wanted.has(level.key) || wanted.has(level.name.toLowerCase()))
      );
    });
  }
  if (p.project && p.view !== "project") {
    const project = findProjectIn(s, p.project);
    out = out.filter((t) => t.projectId === project.id);
  }
  return out;
}

function findProjectIn(s: Snapshot, ref: string): ProjectRow {
  const wanted = ref.trim().toLowerCase();
  const found =
    s.projects.get(ref) ??
    [...s.projects.values()].find(
      (p) => p.archivedAt === null && p.name.toLowerCase() === wanted,
    );
  if (!found) {
    throw new TodoInputError(`No project named "${ref}".`);
  }
  return found;
}

/** A tree in outline order, starting at `roots`, filtered by `keep`. */
function outline(
  s: Snapshot,
  roots: TaskRow[],
  keep: (t: TaskRow) => boolean,
): TaskSummary[] {
  const out: TaskSummary[] = [];
  const walk = (list: TaskRow[], depth: number) => {
    for (const t of [...list].sort(bySortKey)) {
      if (!keep(t)) {
        continue;
      }
      out.push(summarize(s, t, depth));
      walk(s.children.get(t.id) ?? [], depth + 1);
    }
  };
  walk(roots, 0);
  return out;
}

/** The next occurrence after the open instance of each active series. */
function previewRows(s: Snapshot, from: string, to: string): TaskSummary[] {
  const rows: TaskSummary[] = [];
  for (const t of s.tasks) {
    if (!t.seriesId || !isActive(t)) {
      continue;
    }
    const series = s.series.get(t.seriesId);
    if (!isSeriesActive(series)) {
      continue;
    }
    const occurrence = t.occurrenceOn ?? t.doOn ?? t.dueOn ?? s.today;
    const rule = parseRrule(series!.rule);
    let next = nextOccurrence(rule, occurrence, occurrence);
    // A schedule series catches up to today when the instance is late.
    for (let guard = 0; next && next < s.today && guard < 5000; guard++) {
      next = nextOccurrence(rule, next, next);
    }
    if (
      !next ||
      next < from ||
      next > to ||
      (rule.until && next > rule.until)
    ) {
      continue;
    }
    rows.push({
      ...summarize(s, t),
      isPreview: true,
      previewOn: next,
      isOverdue: false,
    });
  }
  return rows;
}

function effectiveDay(s: Snapshot, t: TaskRow): string | null {
  const date = t.doOn ?? t.dueOn;
  if (!date) {
    return null;
  }
  return date < s.today ? s.today : date;
}

export function listView(
  params: ViewParams,
  opts: TodoStoreOptions = {},
): ViewResult {
  const s = snapshot(opts);
  const includeSubtasks = params.includeSubtasks ?? true;
  const keepDepth = (t: TaskRow) => includeSubtasks || !t.parentId;
  let groups: ViewGroup[] = [];

  switch (params.view) {
    case "today": {
      // Waiting tasks (blocked on someone else) get their own section: those
      // with a do date or deadline from the past through the next 7 days.
      // They never count as overdue or due today; a late one keeps its
      // overdue marker inside the section.
      const weekLast = addDays(s.today, 6);
      const isWaitingSoon = (t: TaskRow) =>
        t.status === "waiting" &&
        ((t.doOn !== null && t.doOn <= weekLast) ||
          (t.dueOn !== null && t.dueOn <= weekLast));
      const waiting = applyFilters(
        s,
        s.tasks.filter((t) => isActive(t) && keepDepth(t) && isWaitingSoon(t)),
        params,
      ).sort(byPriorityThenOrder(s));
      const items = applyFilters(
        s,
        s.tasks.filter(
          (t) =>
            isActive(t) &&
            keepDepth(t) &&
            t.status !== "waiting" &&
            ((t.doOn !== null && t.doOn <= s.today) ||
              (t.dueOn !== null && t.dueOn <= s.today)),
        ),
        params,
      ).sort(byPriorityThenOrder(s));
      const overdue = items.filter(
        (t) => t.dueOn !== null && t.dueOn < s.today,
      );
      const rolled = items.filter(
        (t) =>
          !overdue.includes(t) &&
          t.doOn !== null &&
          t.doOn < s.today &&
          (t.dueOn === null || t.dueOn > s.today),
      );
      const today = items.filter(
        (t) => !overdue.includes(t) && !rolled.includes(t),
      );
      groups = [
        {
          key: "overdue",
          title: "Overdue",
          items: overdue.map((t) => summarize(s, t)),
        },
        {
          key: "today",
          title: "Today",
          items: today.map((t) => summarize(s, t)),
        },
        {
          key: "waiting",
          title: "Waiting",
          items: waiting.map((t) => summarize(s, t)),
        },
        {
          key: "rolled_over",
          title: "Rolled over",
          items: rolled.map((t) => summarize(s, t)),
        },
      ];
      break;
    }
    case "upcoming": {
      const days = Math.min(Math.max(params.days ?? 7, 1), 60);
      const last = addDays(s.today, days - 1);
      const items = applyFilters(
        s,
        s.tasks.filter((t) => {
          const day = effectiveDay(s, t);
          return isActive(t) && keepDepth(t) && day !== null && day <= last;
        }),
        params,
      ).sort(byPriorityThenOrder(s));
      const previews = previewRows(s, s.today, last).filter(
        (r) =>
          keepDepth(r.task) && applyFilters(s, [r.task], params).length > 0,
      );
      for (let i = 0; i < days; i++) {
        const date = addDays(s.today, i);
        const real = items
          .filter((t) => effectiveDay(s, t) === date)
          .map((t) => summarize(s, t));
        const ghost = previews.filter((r) => r.previewOn === date);
        groups.push({
          key: date,
          title: date,
          date,
          items: [...real, ...ghost],
        });
      }
      break;
    }
    case "overdue": {
      const items = applyFilters(
        s,
        s.tasks.filter(
          (t) =>
            isActive(t) &&
            keepDepth(t) &&
            t.dueOn !== null &&
            t.dueOn < s.today,
        ),
        params,
      ).sort((a, b) => (a.dueOn! < b.dueOn! ? -1 : 1));
      groups = [
        {
          key: "overdue",
          title: "Overdue",
          items: items.map((t) => summarize(s, t)),
        },
      ];
      break;
    }
    case "inbox": {
      // Triage: open tasks with a required field still empty.
      const items = applyFilters(
        s,
        s.tasks.filter(
          (t) =>
            isOpenStatus(t.status) &&
            keepDepth(t) &&
            missingFields(s, t).length > 0,
        ),
        params,
      ).sort((a, b) => b.createdAt - a.createdAt);
      groups = [
        {
          key: "inbox",
          title: "Inbox",
          items: items.map((t) => summarize(s, t)),
        },
      ];
      break;
    }
    case "outline": {
      // Every project as a top-level node holding its task tree.
      const projects = [...s.projects.values()]
        .filter((p) => p.archivedAt === null)
        .sort(
          (a, b) => b.isInbox - a.isInbox || (a.sortKey < b.sortKey ? -1 : 1),
        );
      const visible = (t: TaskRow) =>
        params.includeDone || isOpenStatus(t.status);
      groups = projects.map((project) => ({
        key: project.id,
        title: projectTitle(project),
        items: outline(
          s,
          s.tasks.filter((t) => t.projectId === project.id && !t.parentId),
          visible,
        ),
      }));
      break;
    }
    case "project": {
      if (!params.project) {
        throw new TodoInputError('view "project" needs a project name or id.');
      }
      const project = findProjectIn(s, params.project);
      const roots = s.tasks.filter(
        (t) => t.projectId === project.id && !t.parentId,
      );
      const visible = (t: TaskRow) =>
        (params.includeDone || isOpenStatus(t.status)) &&
        (includeSubtasks || !t.parentId);
      const matches = new Set(
        applyFilters(s, s.tasks, { ...params, project: undefined }).map(
          (t) => t.id,
        ),
      );
      const filtered = (t: TaskRow) =>
        visible(t) &&
        (matches.has(t.id) ||
          !(params.labels?.length || params.priority?.length));
      groups = [
        {
          key: "open",
          title: projectTitle(project),
          items: outline(
            s,
            roots.filter((t) => !t.someday),
            (t) => filtered(t) && !t.someday,
          ),
        },
        {
          key: "someday",
          title: "Someday",
          items: outline(
            s,
            roots.filter((t) => !!t.someday),
            filtered,
          ),
        },
      ];
      break;
    }
    case "search": {
      const q = params.query?.trim().toLowerCase();
      if (!q) {
        throw new TodoInputError('view "search" needs a query.');
      }
      // "#142" finds that card, whatever its status.
      const cardNumber = /^#(\d{1,9})$/.exec(q)?.[1];
      // A mail id (provider id, thread id or Message-ID, with or without
      // its angle brackets) finds the cards linked to that mail.
      const mailRef = q.replace(/^<|>$/g, "");
      const mailIdsOf = (t: TaskRow) => [
        ...(s.emailIds.get(t.id) ?? []),
        ...(t.seriesId ? (s.emailIds.get(`series:${t.seriesId}`) ?? []) : []),
      ];
      // "has:mail" lists every card made from a mail.
      const anyMail = q === "has:mail";
      const linkedToMail = (t: TaskRow) =>
        mailRef.length >= 8 &&
        [
          ...(s.emailRefs.get(t.id) ?? []),
          ...(t.seriesId
            ? (s.emailRefs.get(`series:${t.seriesId}`) ?? [])
            : []),
        ].includes(mailRef);
      const items = applyFilters(
        s,
        s.tasks.filter((t) =>
          cardNumber
            ? t.number === Number(cardNumber)
            : (params.includeDone || isOpenStatus(t.status)) &&
              keepDepth(t) &&
              ((anyMail && mailIdsOf(t).length > 0) ||
                linkedToMail(t) ||
                t.title.toLowerCase().includes(q) ||
                (t.notes ?? "").toLowerCase().includes(q) ||
                (t.seriesId ? (s.series.get(t.seriesId)?.notes ?? "") : "")
                  .toLowerCase()
                  .includes(q)),
        ),
        params,
      ).sort(byPriorityThenOrder(s));
      groups = [
        {
          key: "results",
          title: `Matching "${params.query}"`,
          items: items.map((t) => {
            const mailIds = mailIdsOf(t);
            return mailIds.length
              ? { ...summarize(s, t), mailIds }
              : summarize(s, t);
          }),
        },
      ];
      break;
    }
    case "completed": {
      const days = Math.min(Math.max(params.days ?? 7, 1), 60);
      const since = s.now - days * 86_400_000;
      const closed = (status: "done" | "cancelled") =>
        applyFilters(
          s,
          s.tasks.filter(
            (t) =>
              t.status === status &&
              keepDepth(t) &&
              (t.completedAt ?? 0) >= since,
          ),
          params,
        )
          .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
          .map((t) => summarize(s, t));
      const cancelled = closed("cancelled");
      groups = [
        {
          key: "completed",
          title: `Completed (last ${days} days)`,
          items: closed("done"),
        },
        // Cancelled tasks (no longer applicable) are listed apart from the
        // done ones, never counted as done.
        ...(cancelled.length
          ? [
              {
                key: "cancelled",
                title: `Cancelled (last ${days} days)`,
                items: cancelled,
              },
            ]
          : []),
      ];
      break;
    }
    case "waiting": {
      const items = applyFilters(
        s,
        s.tasks.filter(
          (t) => t.status === "waiting" && !t.someday && keepDepth(t),
        ),
        params,
      ).sort(byPriorityThenOrder(s));
      groups = [
        {
          key: "waiting",
          title: "Waiting",
          items: items.map((t) => summarize(s, t)),
        },
      ];
      break;
    }
    case "someday": {
      const items = applyFilters(
        s,
        s.tasks.filter(
          (t) => isOpenStatus(t.status) && !!t.someday && keepDepth(t),
        ),
        params,
      ).sort(bySortKey);
      const byProject = new Map<string, TaskRow[]>();
      for (const t of items) {
        byProject.set(t.projectId, [...(byProject.get(t.projectId) ?? []), t]);
      }
      groups = [...byProject.entries()].map(([projectId, list]) => ({
        key: projectId,
        title: projectTitle(s.projects.get(projectId)!),
        items: list.map((t) => summarize(s, t)),
      }));
      break;
    }
  }

  // Apply the overall limit across groups.
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 500);
  let remaining = limit;
  let total = 0;
  for (const g of groups) {
    total += g.items.length;
    const kept = g.items.slice(0, Math.max(remaining, 0));
    remaining -= kept.length;
    g.items = kept;
  }
  return {
    view: params.view,
    today: s.today,
    groups,
    total,
    truncated: Math.max(total - limit, 0),
  };
}

export interface BoardColumn {
  key: string;
  name: string;
  status: TaskStatus;
  /** Priority-grouped board: the level key, null for "No priority". */
  priorityKey?: string | null;
  /** Priority-grouped board: the level's color. */
  color?: string | null;
  items: TaskSummary[];
}

/** How a board's columns are made: by status (or custom columns) or by priority. */
export const BOARD_GROUPS = ["status", "priority"] as const;
export type BoardGroup = (typeof BOARD_GROUPS)[number];

/** Quick filters on the do-on date of the cards a board loads. */
export const BOARD_WINDOWS = ["next7", "week", "unplanned"] as const;
export type BoardWindow = (typeof BOARD_WINDOWS)[number];

export interface BoardOptions {
  groupBy?: BoardGroup;
  window?: BoardWindow | null;
}

/**
 * Whether a task's do-on date falls in a board quick filter. "next7" runs
 * to today + 6 and "week" to this Sunday (Monday-to-Sunday weeks). Earlier
 * days count too: a task planned for a past day and still on the board is
 * due now. "unplanned" is a task with no do-on date.
 */
function inBoardWindow(
  doOn: string | null,
  window: BoardWindow,
  today: string,
): boolean {
  if (window === "unplanned") {
    return doOn === null;
  }
  if (doOn === null) {
    return false;
  }
  const end =
    window === "next7"
      ? addDays(today, 6)
      : addDays(today, (7 - weekdayOf(today)) % 7);
  return doOn <= end;
}

/**
 * A board: one column per status (Cancelled hidden) or the project's custom
 * columns. Only the lowest level of tasks appears (tasks without subtasks),
 * so a card is always something to do; its parent shows as a breadcrumb.
 * `projectRef` null (or "all") gives one board across every project, with
 * status columns (To do, Doing, Done, and Waiting only while it holds
 * cards). Done cards are limited to the last 30 days.
 *
 * Grouped by priority (SkedPal-style), there is one column per level,
 * highest first, then "No priority"; only open tasks appear, and the order
 * inside a column is the relative priority. A quick filter (`window`) keeps
 * only the cards whose do-on date it covers.
 */
export function projectBoard(
  projectRef: string | null,
  opts: TodoStoreOptions = {},
  board: BoardOptions = {},
): { project: ProjectRow | null; columns: BoardColumn[] } {
  const s = snapshot(opts);
  const project =
    projectRef && projectRef !== "all" ? findProjectIn(s, projectRef) : null;
  const byPriority = board.groupBy === "priority";
  const custom =
    project?.boardMode === "custom" && !byPriority
      ? listBoardColumns(project.id, opts)
      : [];
  const levels = [...s.priorities.values()].sort((a, b) => a.rank - b.rank);
  const columns: BoardColumn[] = byPriority
    ? [
        ...levels.map((l) => ({
          key: `priority:${l.key}`,
          name: l.name,
          status: "todo" as const,
          priorityKey: l.key,
          color: l.color,
          items: [],
        })),
        {
          key: "priority:none",
          name: "No priority",
          status: "todo" as const,
          priorityKey: null,
          color: null,
          items: [],
        },
      ]
    : custom.length
      ? custom.map((c) => ({
          key: c.id,
          name: c.name,
          status: c.mapsToStatus,
          items: [],
        }))
      : TASK_STATUSES.filter((st) => st !== "cancelled").map((st) => ({
          key: st,
          name: {
            todo: "To do",
            in_progress: "Doing",
            waiting: "Waiting",
            done: "Done",
            cancelled: "Cancelled",
          }[st],
          status: st,
          items: [],
        }));
  const doneSince = s.now - 30 * 86_400_000;
  const cards = s.tasks
    .filter(
      (t) =>
        (!project || t.projectId === project.id) &&
        !t.someday &&
        (s.children.get(t.id) ?? []).length === 0 &&
        (isOpenStatus(t.status) ||
          (!byPriority &&
            t.status === "done" &&
            (t.completedAt ?? 0) >= doneSince)) &&
        (!board.window || inBoardWindow(t.doOn, board.window, s.today)),
    )
    .sort((a, b) => {
      const ka = a.boardSortKey ?? a.sortKey;
      const kb = b.boardSortKey ?? b.sortKey;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  for (const t of cards) {
    const levelKey = effectivePriority(s, t)?.level.key ?? null;
    const column = byPriority
      ? columns.find((c) => c.priorityKey === levelKey)
      : (t.boardColumnId && columns.find((c) => c.key === t.boardColumnId)) ||
        columns.find((c) => c.status === t.status);
    column?.items.push(summarize(s, t));
  }
  // To do / Doing / Done: the Waiting column only shows while it holds cards.
  return {
    project,
    columns: columns.filter(
      (c) => !(c.key === "waiting" && c.items.length === 0),
    ),
  };
}

/** Summaries for specific tasks (tool results after a write), in tree order. */
export function summariesFor(
  ids: string[],
  opts: TodoStoreOptions = {},
): TaskSummary[] {
  const s = snapshot(opts);
  const out: TaskSummary[] = [];
  const seen = new Set<string>();
  const wanted = new Set(ids);
  const walk = (t: TaskRow, depth: number) => {
    if (seen.has(t.id)) {
      return;
    }
    seen.add(t.id);
    out.push(summarize(s, t, depth));
    for (const c of s.children.get(t.id) ?? []) {
      if (wanted.has(c.id)) {
        walk(c, depth + 1);
      }
    }
  };
  for (const id of ids) {
    const t = s.byId.get(id);
    if (t && !(t.parentId && wanted.has(t.parentId))) {
      walk(t, 0);
    }
  }
  return out;
}

export function todayOf(opts: TodoStoreOptions = {}): {
  today: string;
  timeZone: string;
} {
  const ctx = todoContext(opts);
  return { today: ctx.clock.today, timeZone: ctx.clock.timeZone };
}
