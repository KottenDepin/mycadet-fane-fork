/**
 * Guardian task store ("Tasks"), owned by the `default-tasks` plugin
 * (`plugins/defaults/tasks/`). Design: `docs/plans/task-plugin-design.md`.
 *
 * Tables are prefixed `todo_` to stay apart from the agent's own
 * `task_progress` cards. Instants are epoch ms; calendar dates (`do_on`,
 * `due_on`, `occurrence_on`) are local `YYYY-MM-DD` strings read in the
 * guardian's timezone. Ordering uses fractional-index `sort_key` strings.
 */
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import type { TaskStatus } from "./types.js";

export const todoProjects = sqliteTable(
  "todo_projects",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    color: text("color"),
    icon: text("icon"),
    parentProjectId: text("parent_project_id"),
    boardMode: text("board_mode").notNull().default("status"), // 'status' | 'custom'
    sortKey: text("sort_key").notNull(),
    isInbox: integer("is_inbox").notNull().default(0),
    archivedAt: integer("archived_at"),
    /** Calendars and hours (T4a): where its time blocks go, and when. */
    targetCalendarId: text("target_calendar_id"),
    timeMapId: text("time_map_id"),
    blockShowAs: text("block_show_as").notNull().default("busy"), // 'busy' | 'free'
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_todo_projects_sort").on(table.sortKey)],
);

export const todoBoardColumns = sqliteTable(
  "todo_board_columns",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => todoProjects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortKey: text("sort_key").notNull(),
    mapsToStatus: text("maps_to_status").$type<TaskStatus>().notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_todo_board_columns_project").on(table.projectId)],
);

export const todoPriorityLevels = sqliteTable("todo_priority_levels", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  name: text("name").notNull(),
  rank: integer("rank").notNull(),
  color: text("color"),
  isDefault: integer("is_default").notNull().default(0),
  archivedAt: integer("archived_at"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const todoSeries = sqliteTable("todo_series", {
  id: text("id").primaryKey(),
  rule: text("rule").notNull(),
  mode: text("mode").notNull().default("schedule"), // 'schedule' | 'after_completion'
  notes: text("notes"),
  pausedAt: integer("paused_at"),
  endedAt: integer("ended_at"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const todoTasks = sqliteTable(
  "todo_tasks",
  {
    id: text("id").primaryKey(),
    /**
     * The card number shown as #142: given by the store's insert trigger,
     * never reused. Null only inside the insert itself.
     */
    number: integer("number"),
    projectId: text("project_id")
      .notNull()
      .references(() => todoProjects.id),
    parentId: text("parent_id"),
    title: text("title").notNull(),
    notes: text("notes"),
    status: text("status").notNull().default("todo"),
    boardColumnId: text("board_column_id"),
    priorityLevelId: text("priority_level_id"),
    someday: integer("someday").notNull().default(0),
    doOn: text("do_on"),
    dueOn: text("due_on"),
    dueAt: integer("due_at"),
    estimateMinutes: integer("estimate_minutes"),
    seriesId: text("series_id"),
    occurrenceOn: text("occurrence_on"),
    sortKey: text("sort_key").notNull(),
    boardSortKey: text("board_sort_key"),
    collapsed: integer("collapsed").notNull().default(0),
    completedAt: integer("completed_at"),
    source: text("source").notNull().default("chat"),
    createdBy: text("created_by").notNull().default("guardian"),
    originConversationId: text("origin_conversation_id"),
    onComplete: text("on_complete"),
    deletedAt: integer("deleted_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_todo_tasks_tree").on(
      table.projectId,
      table.parentId,
      table.sortKey,
    ),
    index("idx_todo_tasks_do_on").on(table.doOn),
    index("idx_todo_tasks_due_on").on(table.dueOn),
    index("idx_todo_tasks_series").on(table.seriesId, table.occurrenceOn),
    index("idx_todo_tasks_origin_conversation").on(table.originConversationId),
  ],
);

export const todoTaskLinks = sqliteTable(
  "todo_task_links",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id"),
    seriesId: text("series_id"),
    kind: text("kind").notNull(),
    provider: text("provider"),
    externalId: text("external_id"),
    threadId: text("thread_id"),
    account: text("account"),
    url: text("url"),
    title: text("title"),
    meta: text("meta"),
    attachmentId: text("attachment_id"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_todo_task_links_task").on(table.taskId),
    index("idx_todo_task_links_series").on(table.seriesId),
  ],
);

export const todoTimeBlocks = sqliteTable(
  "todo_time_blocks",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => todoTasks.id, { onDelete: "cascade" }),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
    calendarProvider: text("calendar_provider"),
    calendarId: text("calendar_id"),
    calendarEventId: text("calendar_event_id"),
    state: text("state").notNull().default("planned"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_todo_time_blocks_task").on(table.taskId)],
);

export const todoLabels = sqliteTable("todo_labels", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  color: text("color"),
  createdAt: integer("created_at").notNull(),
});

export const todoTaskLabels = sqliteTable(
  "todo_task_labels",
  {
    taskId: text("task_id")
      .notNull()
      .references(() => todoTasks.id, { onDelete: "cascade" }),
    labelId: text("label_id")
      .notNull()
      .references(() => todoLabels.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.taskId, table.labelId] })],
);

export const todoEvents = sqliteTable(
  "todo_events",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id"),
    seriesId: text("series_id"),
    kind: text("kind").notNull(),
    actor: text("actor").notNull(),
    conversationId: text("conversation_id"),
    data: text("data"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_todo_events_task").on(table.taskId),
    index("idx_todo_events_created").on(table.createdAt),
  ],
);

export const todoSettings = sqliteTable("todo_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/**
 * A calendar of a connected Google or Outlook account that the guardian
 * linked to Tasks: shown in Today and counted as busy, and/or allowed to
 * receive time blocks (T4b).
 */
export const todoCalendars = sqliteTable("todo_calendars", {
  id: text("id").primaryKey(),
  provider: text("provider").$type<"google" | "outlook">().notNull(),
  account: text("account").notNull(),
  externalId: text("external_id").notNull(),
  name: text("name").notNull(),
  color: text("color"),
  useForBusy: integer("use_for_busy").notNull().default(1),
  useForBlocks: integer("use_for_blocks").notNull().default(0),
  isDefaultTarget: integer("is_default_target").notNull().default(0),
  timeMapId: text("time_map_id"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** Named hours when time blocks may be placed (Skedpal's "time map"). */
export const todoTimeMaps = sqliteTable("todo_time_maps", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** JSON: [{ days: [1..7, Monday = 1], start: "HH:MM", end: "HH:MM" }]. */
  windows: text("windows").notNull(),
  isDefault: integer("is_default").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** Every table, for drizzle's typed client (`db.ts`). */
export const tasksSchema = {
  todoProjects,
  todoBoardColumns,
  todoPriorityLevels,
  todoSeries,
  todoTasks,
  todoTaskLinks,
  todoTimeBlocks,
  todoLabels,
  todoTaskLabels,
  todoEvents,
  todoSettings,
  todoCalendars,
  todoTimeMaps,
};
