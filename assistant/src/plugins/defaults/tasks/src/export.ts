/**
 * Export the whole task store as one JSON document, so the guardian's data
 * is never locked in this plugin's database: every project, task (including
 * done and recently deleted ones), repeating series, link, label, priority
 * level, board column, time block, history event and setting.
 *
 * The document is versioned (`format`, `formatVersion`, `schemaVersion`) so a
 * later import can read files written by older versions.
 */

import { getTasksDb, TASKS_SCHEMA_VERSION, type TasksDb } from "./db.js";
import {
  todoBoardColumns,
  todoCalendars,
  todoEvents,
  todoLabels,
  todoPriorityLevels,
  todoProjects,
  todoSeries,
  todoSettings,
  todoTaskLabels,
  todoTaskLinks,
  todoTasks,
  todoTimeBlocks,
  todoTimeMaps,
} from "./schema.js";

export const EXPORT_FORMAT = "cadet-tasks";
export const EXPORT_FORMAT_VERSION = 1;

export interface TasksExport {
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  exportedAt: string;
  counts: Record<string, number>;
  data: Record<string, unknown[]>;
}

export function exportTasksData(
  db: TasksDb = getTasksDb(),
  now = Date.now(),
): TasksExport {
  return db.transaction((tx) => {
    const data: Record<string, unknown[]> = {
      projects: tx.select().from(todoProjects).all(),
      boardColumns: tx.select().from(todoBoardColumns).all(),
      priorityLevels: tx.select().from(todoPriorityLevels).all(),
      series: tx.select().from(todoSeries).all(),
      tasks: tx.select().from(todoTasks).all(),
      taskLinks: tx.select().from(todoTaskLinks).all(),
      timeBlocks: tx.select().from(todoTimeBlocks).all(),
      labels: tx.select().from(todoLabels).all(),
      taskLabels: tx.select().from(todoTaskLabels).all(),
      events: tx.select().from(todoEvents).all(),
      settings: tx.select().from(todoSettings).all(),
      calendars: tx.select().from(todoCalendars).all(),
      timeMaps: tx.select().from(todoTimeMaps).all(),
    };
    const counts = Object.fromEntries(
      Object.entries(data).map(([k, rows]) => [k, rows.length]),
    );
    return {
      format: EXPORT_FORMAT,
      formatVersion: EXPORT_FORMAT_VERSION,
      schemaVersion: TASKS_SCHEMA_VERSION,
      exportedAt: new Date(now).toISOString(),
      counts,
      data,
    };
  });
}
