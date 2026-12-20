/**
 * Wire shapes of the Tasks routes (`/todo/*`, served by the assistant's
 * `default-tasks` plugin). The routes advertise loose response bodies, so the
 * shapes are spelled out here, mirroring
 * `assistant/src/plugins/defaults/tasks/src/{types,views,store}.ts`.
 */

export type TaskStatus =
  "todo" | "in_progress" | "waiting" | "done" | "cancelled";

export interface TaskRow {
  id: string;
  projectId: string;
  parentId: string | null;
  title: string;
  notes: string | null;
  /** The card number shown as #142; absent from an older assistant. */
  number?: number | null;
  status: TaskStatus;
  boardColumnId: string | null;
  priorityLevelId: string | null;
  someday: number;
  doOn: string | null;
  dueOn: string | null;
  dueAt: number | null;
  estimateMinutes: number | null;
  seriesId: string | null;
  occurrenceOn: string | null;
  sortKey: string;
  boardSortKey: string | null;
  collapsed: number;
  completedAt: number | null;
  source: string;
  createdBy: "guardian" | "assistant";
  originConversationId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface TaskSummary {
  task: TaskRow;
  depth: number;
  project: {
    id: string;
    name: string;
    color: string | null;
    icon: string | null;
    /** The container for tasks with no project yet ("No project"). */
    isInbox?: boolean;
  };
  priority: {
    key: string;
    name: string;
    color: string | null;
    rank: number;
    /** From the nearest parent, not set on the task itself. */
    inherited: boolean;
  } | null;
  labels: string[];
  progress: { done: number; total: number } | null;
  recurring: string | null;
  isOverdue: boolean;
  isPreview: boolean;
  previewOn: string | null;
  parentTitle: string | null;
  hasEmailLink: boolean;
  /** Has subtasks: a summary task, not ticked off from lists. */
  hasChildren: boolean;
  openDescendants: number;
  /** Required fields still empty (Inbox triage). */
  missing: MissingField[];
}

export type MissingField =
  "title" | "project" | "duration" | "deadline" | "priority";

export interface ViewGroup {
  key: string;
  title: string;
  date?: string;
  items: TaskSummary[];
}

export type ViewName =
  | "today"
  | "upcoming"
  | "overdue"
  | "inbox"
  | "outline"
  | "project"
  | "search"
  | "completed"
  | "waiting"
  | "someday";

export interface ViewResult {
  view: ViewName;
  today: string;
  groups: ViewGroup[];
  total: number;
  truncated: number;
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

/** How the board's columns are made. */
export const BOARD_GROUPS = ["priority", "status"] as const;
export type BoardGroup = (typeof BOARD_GROUPS)[number];

/** Quick filters on the do-on date of the cards a board loads. */
export const BOARD_WINDOWS = ["next7", "week", "unplanned"] as const;
export type BoardWindow = (typeof BOARD_WINDOWS)[number];

export interface Project {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  boardMode: "status" | "custom";
  isInbox: number;
  archivedAt: number | null;
  sortKey: string;
  columns: { id: string; name: string; mapsToStatus: TaskStatus }[];
}

export interface BoardResult {
  project: Project | null;
  columns: BoardColumn[];
}

export interface PriorityLevel {
  id: string;
  key: string;
  name: string;
  rank: number;
  color: string | null;
  isDefault: number;
}

export interface TaskLink {
  id: string;
  taskId: string | null;
  seriesId: string | null;
  kind:
    | "email"
    | "calendar_event"
    | "conversation"
    | "url"
    | "document"
    | "attachment";
  provider: string | null;
  externalId: string | null;
  threadId: string | null;
  account: string | null;
  url: string | null;
  title: string | null;
}

export interface TaskEvent {
  id: string;
  kind: string;
  actor: "guardian" | "assistant";
  conversationId: string | null;
  createdAt: number;
}

export interface TaskDetail {
  task: TaskRow;
  project: Project;
  /** The task's own priority. */
  priority: PriorityLevel | null;
  /** Without its own: the nearest parent's, which the task uses. */
  inheritedPriority: PriorityLevel | null;
  labels: string[];
  parentChain: TaskRow[];
  subtree: { task: TaskRow; depth: number }[];
  links: TaskLink[];
  series: {
    row: {
      id: string;
      rule: string;
      mode: string;
      notes: string | null;
      pausedAt: number | null;
      endedAt: number | null;
    };
    links: TaskLink[];
  } | null;
  previousSessions: { task: TaskRow; links: TaskLink[] }[];
  history: TaskEvent[];
  /** What the task still lacks to leave the Inbox (empty when nothing). */
  missing?: MissingField[];
}

/** Body of `PATCH /todo/tasks/:id` `set` (snake_case, as the tools take it). */
export interface TaskPatch {
  title?: string;
  notes?: string | null;
  do_on?: string | null;
  due_on?: string | null;
  due_time?: string | null;
  priority?: string | null;
  someday?: boolean;
  estimate_minutes?: number | null;
  status?: "todo" | "in_progress" | "waiting";
  recurrence?: string | null;
  recurrence_mode?: "schedule" | "after_completion";
  project?: string;
  collapsed?: boolean;
}

export interface NewTask {
  title: string;
  do_on?: string;
  due_on?: string;
  priority?: string;
  subtasks?: NewTask[];
}

export interface MoveRequest {
  ids: string[];
  parent_id?: string | null;
  project?: string;
  column?: string;
  /** Priority-grouped board: the level key dropped on, null for none. */
  priority?: string | null;
  before_id?: string;
  after_id?: string;
}

/** A calendar event shown beside today's tasks (read-only; not a task). */
export interface CalendarEvent {
  id: string;
  title: string;
  /** ISO instants; null for all-day events. */
  start: string | null;
  end: string | null;
  allDay: boolean;
  /** All-day events: first day and the day after the last. */
  startDate?: string | null;
  endDate?: string | null;
  /** Busy (solid) vs free or tentative (lighter). */
  blocking: boolean;
  provider: "google" | "outlook";
  account: string;
}

export interface CalendarDay {
  date: string;
  timeZone: string;
  events: CalendarEvent[];
  accounts: { provider: "google" | "outlook"; account: string }[];
  errors: {
    provider: "google" | "outlook";
    account: string;
    message: string;
  }[];
}

// ─── Calendars & hours (T4a) ──────────────────────────────────────────────

export type CalendarProvider = "google" | "outlook";

/** A calendar of a connected account, with the guardian's choice for it. */
export interface CalendarChoice {
  provider: CalendarProvider;
  account: string;
  externalId: string;
  name: string;
  color: string | null;
  primary: boolean;
  canWrite: boolean;
  /** Set once the calendar is linked to Tasks. */
  id: string | null;
  useForBusy: boolean;
  useForBlocks: boolean;
  isDefaultTarget: boolean;
  timeMapId: string | null;
  /** Linked but no longer listed by its account. */
  missing: boolean;
}

export interface TimeWindow {
  /** ISO weekdays, Monday = 1 … Sunday = 7. */
  days: number[];
  start: string;
  end: string;
}

export interface TimeMap {
  id: string;
  name: string;
  windows: TimeWindow[];
  isDefault: boolean;
}

export interface ProjectTimebox {
  id: string;
  name: string;
  isInbox: boolean;
  targetCalendarId: string | null;
  timeMapId: string | null;
  blockShowAs: "busy" | "free";
}

export interface CalendarSettings {
  configured: boolean;
  accounts: { provider: CalendarProvider; account: string }[];
  errors: { provider: CalendarProvider; account: string; message: string }[];
  calendars: CalendarChoice[];
  timeMaps: TimeMap[];
  projects: ProjectTimebox[];
}

/** One day of Next 7 days: its events and the free time in its hours. */
export interface WeekDay {
  date: string;
  events: CalendarEvent[];
  hours: { start: string; end: string }[];
  workMinutes: number;
  busyMinutes: number;
  freeMinutes: number;
  meetings: number;
}

export interface CalendarWeek {
  from: string;
  today: string;
  timeZone: string;
  hoursName: string;
  days: WeekDay[];
  accounts: CalendarDay["accounts"];
  errors: CalendarDay["errors"];
}
