/**
 * Queries and mutations behind the Tasks view.
 *
 * Every Tasks query lives under the `["todo", assistantId]` key prefix, so a
 * mutation, or a `tasks_changed` broadcast (the assistant editing tasks from
 * chat, another client, the widget), refreshes everything with one
 * invalidation.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import {
  batchTasks,
  completeTasks,
  convertProjectToTask,
  convertTaskToProject,
  createTasks,
  deleteTask,
  deleteTimeMap,
  fetchCalendarSettings,
  fetchBoard,
  fetchCalendarToday,
  fetchCalendarWeek,
  fetchPriorityLevels,
  fetchProjects,
  fetchTaskDetail,
  fetchTaskView,
  moveTasks,
  restoreTask,
  saveCalendars,
  saveTimeMap,
  setProjectTimebox,
  updateTask,
  upsertProject,
  type ViewQuery,
} from "@/domains/tasks/api/tasks-api";
import { useBusSubscription } from "@/hooks/use-bus-subscription";
import { t } from "@/i18n";
import { captureError } from "@/lib/error-reporting/capture-error";
import { toast } from "@mycadet/design-library/components/toast";

import type {
  BoardGroup,
  CalendarChoice,
  TimeWindow,
  BoardWindow,
  MoveRequest,
  NewTask,
  TaskPatch,
  ViewName,
} from "@/domains/tasks/types";

export const tasksRootKey = (assistantId: string) =>
  ["todo", assistantId] as const;

export function useTaskView(
  assistantId: string,
  view: ViewName,
  query: ViewQuery = {},
  enabled = true,
) {
  return useQuery({
    queryKey: [...tasksRootKey(assistantId), "view", view, query],
    queryFn: () => fetchTaskView(assistantId, view, query),
    enabled,
    staleTime: 5_000,
  });
}

export function useBoard(
  assistantId: string,
  projectId: string | null,
  group: BoardGroup,
  window: BoardWindow | null,
) {
  return useQuery({
    queryKey: [...tasksRootKey(assistantId), "board", projectId, group, window],
    queryFn: () => fetchBoard(assistantId, projectId!, group, window),
    enabled: !!projectId,
    staleTime: 5_000,
  });
}

/**
 * Today's calendar events. Kept outside the Tasks query root so task edits
 * do not refetch the calendar providers; refreshed every 5 minutes.
 */
export function useCalendarToday(assistantId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["todoCalendar", assistantId, "today"],
    queryFn: () => fetchCalendarToday(assistantId),
    enabled,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: false,
  });
}

export function useCalendarWeek(assistantId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["todoCalendar", assistantId, "week"],
    queryFn: () => fetchCalendarWeek(assistantId),
    enabled,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: false,
  });
}

export function useTaskDetail(assistantId: string, taskId: string | null) {
  return useQuery({
    queryKey: [...tasksRootKey(assistantId), "task", taskId],
    queryFn: () => fetchTaskDetail(assistantId, taskId!),
    enabled: !!taskId,
    retry: false,
  });
}

export function useProjects(assistantId: string) {
  return useQuery({
    queryKey: [...tasksRootKey(assistantId), "projects"],
    queryFn: () => fetchProjects(assistantId),
    staleTime: 10_000,
  });
}

export function usePriorityLevels(assistantId: string) {
  return useQuery({
    queryKey: [...tasksRootKey(assistantId), "priorities"],
    queryFn: () => fetchPriorityLevels(assistantId),
    staleTime: 60_000,
  });
}

/** Refetch every Tasks query when the assistant broadcasts `tasks_changed`. */
export function useTasksSync(assistantId: string): void {
  const queryClient = useQueryClient();
  useBusSubscription("sse.event", (envelope) => {
    if (envelope.message.type === "tasks_changed") {
      void queryClient.invalidateQueries({
        queryKey: tasksRootKey(assistantId),
      });
    }
  });
}

function reportFailure(error: unknown, context: string) {
  captureError(error, { context });
  toast.error(
    error instanceof Error && error.message
      ? error.message
      : t("tasks:errors.generic"),
  );
}

/** All task mutations, each refreshing the Tasks queries when it settles. */
export function useTaskMutations(assistantId: string) {
  const queryClient = useQueryClient();
  const invalidate = useCallback(
    () =>
      queryClient.invalidateQueries({ queryKey: tasksRootKey(assistantId) }),
    [queryClient, assistantId],
  );
  const options = (context: string) => ({
    onError: (error: unknown) => reportFailure(error, context),
    onSettled: invalidate,
  });

  const create = useMutation({
    mutationFn: (body: {
      tasks: NewTask[];
      project?: string;
      parent_id?: string;
    }) => createTasks(assistantId, body),
    ...options("tasks_create"),
  });
  const update = useMutation({
    mutationFn: (args: {
      id: string;
      set?: TaskPatch;
      appendNotes?: string;
      notesScope?: "instance" | "series";
    }) =>
      updateTask(assistantId, args.id, {
        set: args.set,
        append_notes: args.appendNotes,
        notes_scope: args.notesScope,
      }),
    onSuccess: (result: { messages: string[] }) => {
      for (const message of result.messages ?? []) {
        toast.info(message);
      }
    },
    ...options("tasks_update"),
  });
  const complete = useMutation({
    mutationFn: (args: {
      ids: string[];
      action?: "complete" | "reopen" | "cancel" | "skip_occurrence";
      cascade?: boolean;
    }) => completeTasks(assistantId, args.ids, args.action, args.cascade),
    onSuccess: (result: { suggestions: string[]; messages: string[] }) => {
      for (const message of [
        ...(result.messages ?? []),
        ...(result.suggestions ?? []),
      ]) {
        toast.info(message);
      }
    },
    ...options("tasks_complete"),
  });
  const move = useMutation({
    mutationFn: (body: MoveRequest) => moveTasks(assistantId, body),
    ...options("tasks_move"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteTask(assistantId, id),
    ...options("tasks_delete"),
  });
  const restore = useMutation({
    mutationFn: (id: string) => restoreTask(assistantId, id),
    ...options("tasks_restore"),
  });
  const saveProject = useMutation({
    mutationFn: (body: Parameters<typeof upsertProject>[1]) =>
      upsertProject(assistantId, body),
    ...options("tasks_project"),
  });
  const batch = useMutation({
    mutationFn: (ops: Parameters<typeof batchTasks>[1]) =>
      batchTasks(assistantId, ops),
    ...options("tasks_batch"),
  });

  const toProject = useMutation({
    mutationFn: (taskId: string) => convertTaskToProject(assistantId, taskId),
    ...options("tasks_to_project"),
  });
  const toTask = useMutation({
    mutationFn: (projectId: string) =>
      convertProjectToTask(assistantId, projectId),
    ...options("tasks_to_task"),
  });

  return {
    create,
    update,
    complete,
    move,
    remove,
    restore,
    saveProject,
    batch,
    toProject,
    toTask,
  };
}

export type TaskMutations = ReturnType<typeof useTaskMutations>;

/** Calendars & hours settings (lists each account's calendars live). */
export function useCalendarSettings(assistantId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...tasksRootKey(assistantId), "calendarSettings"],
    queryFn: () => fetchCalendarSettings(assistantId),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

export function useCalendarSettingsMutations(assistantId: string) {
  const queryClient = useQueryClient();
  const options = (context: string) => ({
    onError: (error: unknown) => reportFailure(error, context),
    onSuccess: () => toast.success(t("tasks:calendars.saved")),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: tasksRootKey(assistantId) }),
        queryClient.invalidateQueries({
          queryKey: ["todoCalendar", assistantId],
        }),
      ]),
  });
  const calendars = useMutation({
    mutationFn: (choices: CalendarChoice[]) =>
      saveCalendars(assistantId, choices),
    ...options("tasks_calendars_save"),
  });
  const timeMap = useMutation({
    mutationFn: (map: {
      id?: string;
      name: string;
      windows: TimeWindow[];
      isDefault?: boolean;
    }) => saveTimeMap(assistantId, map),
    ...options("tasks_time_map_save"),
  });
  const removeTimeMap = useMutation({
    mutationFn: (id: string) => deleteTimeMap(assistantId, id),
    ...options("tasks_time_map_delete"),
  });
  const project = useMutation({
    mutationFn: (args: {
      projectId: string;
      targetCalendarId?: string | null;
      timeMapId?: string | null;
      blockShowAs?: "busy" | "free";
    }) => {
      const { projectId, ...body } = args;
      return setProjectTimebox(assistantId, projectId, body);
    },
    ...options("tasks_project_timebox"),
  });
  return { calendars, timeMap, removeTimeMap, project };
}
