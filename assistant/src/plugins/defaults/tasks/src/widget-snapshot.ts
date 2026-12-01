/**
 * The widget snapshot (design §6.2, `TasksWidgetSnapshot` schema v1).
 *
 * Built here, in the assistant, so "today", the timezone and the day start
 * are decided in one place; app shells only relay it to their App Group.
 * Carries titles but no notes, links or email subjects, because a widget can
 * be read on a locked screen.
 */

import { nextDayRollAt } from "./dates.js";
import { listPriorityLevels, listProjects, todoContext } from "./store.js";
import type { TodoStoreOptions } from "./types.js";
import { listView, type TaskSummary } from "./views.js";

export const TASKS_WIDGET_SCHEMA_VERSION = 1;

const LIMITS = {
  today: 20,
  next7: 30,
  projects: 8,
  perProject: 10,
  title: 120,
};

export interface TasksWidgetTask {
  title: string;
  projectId: string;
  parentTitle: string | null;
  status: string;
  priority: string | null;
  doOn: string | null;
  dueOn: string | null;
  dueAt: string | null;
  isOverdue: boolean;
  isPreview: boolean;
  estimateMinutes: number | null;
  subtasks: { done: number; total: number } | null;
  recurring: boolean;
  hasEmailLink: boolean;
}

export interface TasksWidgetSnapshot {
  schemaVersion: number;
  generatedAt: string;
  timezone: string;
  today: string;
  dayRollsAt: string;
  counts: { today: number; overdue: number; doneToday: number; next7: number };
  priorityLevels: { key: string; name: string; color: string | null }[];
  todayGroups: { key: string; title: string; taskIds: string[] }[];
  next7: { date: string; taskIds: string[] }[];
  projects: {
    id: string;
    name: string;
    color: string | null;
    icon: string | null;
    openCount: number;
    taskIds: string[];
  }[];
  tasks: Record<string, TasksWidgetTask>;
}

function clip(title: string): string {
  return title.length > LIMITS.title
    ? `${title.slice(0, LIMITS.title - 1)}…`
    : title;
}

export function buildTasksWidgetSnapshot(
  opts: TodoStoreOptions = {},
): TasksWidgetSnapshot {
  const ctx = todoContext(opts);
  const sub = { db: ctx.db, clock: ctx.clock };
  const tasks: Record<string, TasksWidgetTask> = {};
  const add = (item: TaskSummary): string => {
    // A preview row shares its task's id; key it apart so both can coexist.
    const id = item.isPreview
      ? `${item.task.id}@${item.previewOn}`
      : item.task.id;
    tasks[id] = {
      title: clip(item.task.title),
      projectId: item.project.id,
      parentTitle: item.parentTitle ? clip(item.parentTitle) : null,
      status: item.task.status,
      priority: item.priority?.key ?? null,
      doOn: item.isPreview ? item.previewOn : item.task.doOn,
      dueOn: item.isPreview ? null : item.task.dueOn,
      dueAt:
        !item.isPreview && item.task.dueAt !== null
          ? new Date(item.task.dueAt).toISOString()
          : null,
      isOverdue: item.isOverdue,
      isPreview: item.isPreview,
      estimateMinutes: item.task.estimateMinutes,
      subtasks: item.progress,
      recurring: item.recurring !== null,
      hasEmailLink: item.hasEmailLink,
    };
    return id;
  };

  const today = listView({ view: "today", limit: LIMITS.today }, sub);
  const next7 = listView(
    { view: "upcoming", days: 7, limit: LIMITS.next7 },
    sub,
  );
  const done = listView({ view: "completed", days: 1, limit: 200 }, sub);
  const doneToday = done.groups[0]!.items.filter(
    (i) =>
      i.task.completedAt !== null &&
      i.task.completedAt >= ctx.clock.now - 86_400_000,
  ).length;

  const projects = listProjects(sub)
    .map((p) => {
      const view = listView(
        {
          view: p.isInbox ? "inbox" : "project",
          project: p.id,
          includeSubtasks: false,
          limit: 500,
        },
        sub,
      );
      const open = view.groups.find((g) => g.key === "open")!.items;
      return { project: p, open };
    })
    .filter((p) => p.open.length > 0)
    .sort(
      (a, b) =>
        Math.max(...b.open.map((i) => i.task.updatedAt)) -
        Math.max(...a.open.map((i) => i.task.updatedAt)),
    )
    .slice(0, LIMITS.projects);

  return {
    schemaVersion: TASKS_WIDGET_SCHEMA_VERSION,
    generatedAt: new Date(ctx.clock.now).toISOString(),
    timezone: ctx.clock.timeZone,
    today: ctx.clock.today,
    dayRollsAt: new Date(
      nextDayRollAt(ctx.clock.now, ctx.clock.timeZone, ctx.clock.dayStartHour),
    ).toISOString(),
    counts: {
      today: today.total,
      overdue: today.groups.find((g) => g.key === "overdue")!.items.length,
      doneToday,
      next7: next7.groups.reduce(
        (n, g) => n + g.items.filter((i) => !i.isPreview).length,
        0,
      ),
    },
    priorityLevels: listPriorityLevels(sub).map((l) => ({
      key: l.key,
      name: l.name,
      color: l.color,
    })),
    todayGroups: today.groups.map((g) => ({
      key: g.key,
      title: g.title,
      taskIds: g.items.map(add),
    })),
    next7: next7.groups.map((g) => ({
      date: g.date!,
      taskIds: g.items.map(add),
    })),
    projects: projects.map(({ project, open }) => ({
      id: project.id,
      name: project.name,
      color: project.color,
      icon: project.icon,
      openCount: open.length,
      taskIds: open.slice(0, LIMITS.perProject).map(add),
    })),
    tasks,
  };
}
