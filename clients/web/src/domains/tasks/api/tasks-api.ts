/**
 * Fetch wrappers for the Tasks routes (`/todo/*`). Each returns the typed
 * wire shape from `../types` and throws `ApiError` with the daemon's message
 * on a non-2xx answer, so mutations can toast it as is.
 */
import {
  todoCalendarsGet,
  todoCalendarsPut,
  todoCalendarTodayGet,
  todoCalendarWeekGet,
  todoExportGet,
  todoPrioritylevelsGet,
  todoProjectsByIdTotaskPost,
  todoTasksByIdToprojectPost,
  todoProjectsByIdBoardGet,
  todoProjectsByIdTimeboxPatch,
  todoProjectsGet,
  todoProjectsPost,
  todoTasksBatchPost,
  todoTasksByIdDelete,
  todoTasksByIdGet,
  todoTasksByIdPatch,
  todoTasksByIdRestorePost,
  todoTasksCompletePost,
  todoTasksMovePost,
  todoTasksPost,
  todoTimemapsByIdDelete,
  todoTimemapsPut,
  todoViewsByViewGet,
} from "@/generated/daemon/sdk.gen";
import {
  ApiError,
  assertHasResponse,
  extractErrorMessage,
} from "@/utils/api-errors";

import type {
  BoardGroup,
  BoardResult,
  BoardWindow,
  CalendarChoice,
  CalendarDay,
  CalendarSettings,
  CalendarWeek,
  MoveRequest,
  NewTask,
  PriorityLevel,
  Project,
  TaskDetail,
  TaskPatch,
  TimeMap,
  TimeWindow,
  ViewName,
  ViewResult,
} from "@/domains/tasks/types";

interface SdkResult {
  data?: unknown;
  error?: unknown;
  response?: Response;
}

async function unwrap<T>(
  call: Promise<SdkResult>,
  fallback: string,
): Promise<T> {
  const { data, error, response } = await call;
  assertHasResponse(response, error, fallback);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      extractErrorMessage(error, response, fallback),
    );
  }
  return data as T;
}

const path = (assistantId: string) => ({ assistant_id: assistantId });

export interface ViewQuery {
  project?: string;
  query?: string;
  days?: number;
  includeDone?: boolean;
  includeSubtasks?: boolean;
}

export function fetchTaskView(
  assistantId: string,
  view: ViewName,
  query: ViewQuery = {},
): Promise<ViewResult> {
  return unwrap(
    todoViewsByViewGet({
      path: { ...path(assistantId), view },
      query: {
        project: query.project,
        query: query.query,
        days: query.days,
        includeDone: query.includeDone,
        includeSubtasks: query.includeSubtasks,
        limit: 500,
      },
      throwOnError: false,
    }),
    "Failed to load tasks.",
  );
}

export function fetchBoard(
  assistantId: string,
  /** A project id, or "all" for every project. */
  projectId: string,
  group: BoardGroup,
  window: BoardWindow | null,
): Promise<BoardResult> {
  return unwrap(
    todoProjectsByIdBoardGet({
      path: { ...path(assistantId), id: projectId },
      query: { group, window: window ?? undefined },
      throwOnError: false,
    }),
    "Failed to load the board.",
  );
}

/** Today's events from the connected calendars (read-only; not tasks). */
export function fetchCalendarToday(assistantId: string): Promise<CalendarDay> {
  return unwrap(
    todoCalendarTodayGet({ path: path(assistantId), throwOnError: false }),
    "Failed to load the calendar.",
  );
}

/** The whole task store as one versioned JSON document (a backup). */
export function fetchTasksExport(assistantId: string): Promise<unknown> {
  return unwrap(
    todoExportGet({ path: path(assistantId), throwOnError: false }),
    "Failed to export tasks.",
  );
}

export function fetchTaskDetail(
  assistantId: string,
  taskId: string,
): Promise<TaskDetail> {
  return unwrap(
    todoTasksByIdGet({
      path: { ...path(assistantId), id: taskId },
      throwOnError: false,
    }),
    "Failed to load the task.",
  );
}

export async function fetchProjects(assistantId: string): Promise<Project[]> {
  const result = await unwrap<{ projects: Project[] }>(
    todoProjectsGet({ path: path(assistantId), throwOnError: false }),
    "Failed to load projects.",
  );
  return result.projects;
}

export async function fetchPriorityLevels(
  assistantId: string,
): Promise<PriorityLevel[]> {
  const result = await unwrap<{ levels: PriorityLevel[] }>(
    todoPrioritylevelsGet({ path: path(assistantId), throwOnError: false }),
    "Failed to load priorities.",
  );
  return result.levels;
}

export function createTasks(
  assistantId: string,
  body: { tasks: NewTask[]; project?: string; parent_id?: string },
): Promise<{ ids: string[] }> {
  return unwrap(
    todoTasksPost({
      path: path(assistantId),
      body: { ...body, source: "ui" },
      throwOnError: false,
    }),
    "Failed to add the task.",
  );
}

export function updateTask(
  assistantId: string,
  taskId: string,
  body: {
    set?: TaskPatch;
    append_notes?: string;
    notes_scope?: "instance" | "series";
  },
): Promise<{ messages: string[] }> {
  return unwrap(
    todoTasksByIdPatch({
      path: { ...path(assistantId), id: taskId },
      body: { ...body, set: body.set ?? {}, source: "ui" },
      throwOnError: false,
    }),
    "Failed to update the task.",
  );
}

export function completeTasks(
  assistantId: string,
  ids: string[],
  action: "complete" | "reopen" | "cancel" | "skip_occurrence" = "complete",
  /** Close open subtasks too; required for a task that still has some. */
  cascade?: boolean,
): Promise<{ suggestions: string[]; messages: string[] }> {
  return unwrap(
    todoTasksCompletePost({
      path: path(assistantId),
      body: { ids, action, cascade, source: "ui" },
      throwOnError: false,
    }),
    "Failed to update the task.",
  );
}

export function moveTasks(
  assistantId: string,
  body: MoveRequest,
): Promise<unknown> {
  return unwrap(
    todoTasksMovePost({
      path: path(assistantId),
      body: { ...body, source: "ui" },
      throwOnError: false,
    }),
    "Failed to move the task.",
  );
}

export function deleteTask(
  assistantId: string,
  taskId: string,
): Promise<{ deleted: number }> {
  return unwrap(
    todoTasksByIdDelete({
      path: { ...path(assistantId), id: taskId },
      throwOnError: false,
    }),
    "Failed to delete the task.",
  );
}

export function restoreTask(
  assistantId: string,
  taskId: string,
): Promise<{ restored: number }> {
  return unwrap(
    todoTasksByIdRestorePost({
      path: { ...path(assistantId), id: taskId },
      throwOnError: false,
    }),
    "Failed to restore the task.",
  );
}

export function upsertProject(
  assistantId: string,
  body: {
    id?: string;
    name?: string;
    new_name?: string;
    board_mode?: "status" | "custom";
    archived?: boolean;
    /** Hex color, null to clear it. */
    color?: string | null;
  },
): Promise<{ project: Project; created: boolean }> {
  return unwrap(
    todoProjectsPost({ path: path(assistantId), body, throwOnError: false }),
    "Failed to save the project.",
  );
}

export function batchTasks(
  assistantId: string,
  ops: { op: "complete" | "reopen" | "delete"; ids: string[] }[],
): Promise<unknown> {
  return unwrap(
    todoTasksBatchPost({
      path: path(assistantId),
      body: { ops, source: "ui" },
      throwOnError: false,
    }),
    "Failed to update the tasks.",
  );
}

export function convertTaskToProject(
  assistantId: string,
  taskId: string,
): Promise<{ project: Project; moved: number }> {
  return unwrap(
    todoTasksByIdToprojectPost({
      path: { ...path(assistantId), id: taskId },
      throwOnError: false,
    }),
    "Failed to turn the task into a project.",
  );
}

export function convertProjectToTask(
  assistantId: string,
  projectId: string,
): Promise<{ task: { id: string }; moved: number }> {
  return unwrap(
    todoProjectsByIdTotaskPost({
      path: { ...path(assistantId), id: projectId },
      body: {},
      throwOnError: false,
    }),
    "Failed to turn the project into a task.",
  );
}

/** Calendars & hours: every calendar of each account, the hours, per project. */
export function fetchCalendarSettings(
  assistantId: string,
): Promise<CalendarSettings> {
  return unwrap(
    todoCalendarsGet({ path: path(assistantId), throwOnError: false }),
    "Failed to load calendars.",
  );
}

export function saveCalendars(
  assistantId: string,
  calendars: CalendarChoice[],
): Promise<unknown> {
  return unwrap(
    todoCalendarsPut({
      path: path(assistantId),
      body: {
        calendars: calendars.map((c) => ({
          provider: c.provider,
          account: c.account,
          externalId: c.externalId,
          name: c.name,
          color: c.color,
          useForBusy: c.useForBusy,
          useForBlocks: c.useForBlocks,
          isDefaultTarget: c.isDefaultTarget,
          timeMapId: c.timeMapId,
        })),
      },
      throwOnError: false,
    }),
    "Failed to save calendars.",
  );
}

export function saveTimeMap(
  assistantId: string,
  map: {
    id?: string;
    name: string;
    windows: TimeWindow[];
    isDefault?: boolean;
  },
): Promise<{ timeMap: TimeMap }> {
  return unwrap(
    todoTimemapsPut({
      path: path(assistantId),
      body: map,
      throwOnError: false,
    }),
    "Failed to save hours.",
  );
}

export function deleteTimeMap(
  assistantId: string,
  id: string,
): Promise<unknown> {
  return unwrap(
    todoTimemapsByIdDelete({
      path: { ...path(assistantId), id },
      throwOnError: false,
    }),
    "Failed to remove hours.",
  );
}

export function setProjectTimebox(
  assistantId: string,
  projectId: string,
  body: {
    targetCalendarId?: string | null;
    timeMapId?: string | null;
    blockShowAs?: "busy" | "free";
  },
): Promise<unknown> {
  return unwrap(
    todoProjectsByIdTimeboxPatch({
      path: { ...path(assistantId), id: projectId },
      body,
      throwOnError: false,
    }),
    "Failed to save the project's calendar.",
  );
}

/** The next days: events, hours and free time per day (read-only). */
export function fetchCalendarWeek(
  assistantId: string,
  days = 7,
): Promise<CalendarWeek> {
  return unwrap(
    todoCalendarWeekGet({
      path: path(assistantId),
      query: { days: String(days) },
      throwOnError: false,
    }),
    "Failed to load the calendar.",
  );
}
