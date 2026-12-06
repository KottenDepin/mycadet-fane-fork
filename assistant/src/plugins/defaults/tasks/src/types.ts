import type { TasksDb } from "./db.js";
import type {
  todoPriorityLevels,
  todoProjects,
  todoSeries,
  todoTaskLinks,
  todoTasks,
} from "./schema.js";

export const TASK_STATUSES = [
  "todo",
  "in_progress",
  "waiting",
  "done",
  "cancelled",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const OPEN_STATUSES: readonly TaskStatus[] = [
  "todo",
  "in_progress",
  "waiting",
];

/** Whether `value` is one of `list`, narrowing it to the list's member type. */
export function isOneOf<T extends string>(
  list: readonly T[],
  value: string,
): value is T {
  return list.some((item) => item === value);
}

export function isOpenStatus(status: string): boolean {
  return isOneOf(OPEN_STATUSES, status);
}

export const LINK_KINDS = [
  "email",
  "calendar_event",
  "conversation",
  "url",
  "document",
  "attachment",
] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export type TaskRow = typeof todoTasks.$inferSelect;
export type ProjectRow = typeof todoProjects.$inferSelect;
export type SeriesRow = typeof todoSeries.$inferSelect;
export type LinkRow = typeof todoTaskLinks.$inferSelect;
export type PriorityLevelRow = typeof todoPriorityLevels.$inferSelect;

/** "Now", the guardian timezone and the hour the task day starts. */
export interface TodoClock {
  now: number;
  timeZone: string;
  dayStartHour: number;
  /** Task-day `YYYY-MM-DD` for `now`. */
  today: string;
}

/** Who is writing, for provenance and history. */
export interface TodoActor {
  kind: "guardian" | "assistant";
  source: "chat" | "ui" | "widget" | "email" | "briefing" | "automation";
  conversationId?: string;
}

export interface TodoStoreOptions {
  db?: TasksDb;
  /** Overrides for tests; production resolves from config and Date.now(). */
  clock?: Partial<TodoClock>;
}

/** Thrown for input the caller can fix; the message is shown verbatim. */
export class TodoInputError extends Error {}

/** Thrown when a referenced task, project or level does not exist. */
export class TodoNotFoundError extends TodoInputError {}
