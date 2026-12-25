/**
 * Tasks REST routes (design §6.1, decision Q2: typed core routes). The Tasks
 * view and the widget snapshot writers call these; they share the store with
 * the `todo_*` chat tools. Request bodies reuse the tool input shapes
 * (snake_case); responses are the store's rows (camelCase).
 *
 * Every mutation publishes `tasks_changed`. When the plugin is disabled the
 * routes answer 404 "Tasks is turned off".
 */

import { z } from "zod";

import type { RoutePolicy } from "../../../../runtime/auth/route-policy.js";
import { ACTOR_PRINCIPALS } from "../../../../runtime/auth/route-policy.js";
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../../../runtime/routes/errors.js";
import { parseBody } from "../../../../runtime/routes/parse-body.js";
import type {
  RouteDefinition,
  RouteHandlerArgs,
  RouteRequestBody,
} from "../../../../runtime/routes/types.js";
import { toToolInputSchema } from "../../../../tools/shared/zod-tool-schema.js";
import { isPluginDisabled } from "../../../disabled-state.js";
import { isAwarenessOn, setAwareness } from "./awareness.js";
import {
  discoverCalendars,
  readCalendarDay,
  readCalendarRange,
} from "./calendar-day.js";
import {
  calendarsConfigured,
  deleteTimeMap,
  listLinkedCalendars,
  listTimeMaps,
  saveLinkedCalendars,
  saveTimeMap,
  setProjectTimebox,
  timeWindowSchema,
  todayCalendarRefs,
} from "./calendars.js";
import { resolveTodoClock } from "./clock.js";
import { isLocalDate } from "./dates.js";
import { TasksSchemaTooNewError } from "./db.js";
import { exportTasksData } from "./export.js";
import { notifyTasksChanged } from "./notify.js";
import { planDay } from "./plan-day.js";
import {
  completeTasks,
  convertProjectToTask,
  convertTaskToProject,
  createTasks,
  deleteTasks,
  getTaskDetail,
  listBoardColumns,
  listPriorityLevels,
  listProjects,
  listTaskEvents,
  moveTasks,
  restoreTask,
  setDayStartHour,
  setPriorityScale,
  updateTasks,
  upsertProject,
} from "./store.js";
import {
  TASKS_PLUGIN_NAME,
  todoCompleteInputSchema,
  todoCreateRouteBodySchema,
  todoMoveInputSchema,
  todoPriorityScaleInputSchema,
  todoProjectUpsertInputSchema,
  todoUpdateInputSchema,
} from "./tool-handlers.js";
import {
  isOneOf,
  type TodoActor,
  TodoInputError,
  TodoNotFoundError,
} from "./types.js";
import {
  BOARD_GROUPS,
  BOARD_WINDOWS,
  listView,
  projectBoard,
  taskMissingFields,
  VIEW_NAMES,
} from "./views.js";
import { buildWeek } from "./week.js";
import { buildTasksWidgetSnapshot } from "./widget-snapshot.js";

const READ: RoutePolicy = {
  requiredScopes: ["settings.read"],
  allowedPrincipalTypes: ACTOR_PRINCIPALS,
};
const WRITE: RoutePolicy = {
  requiredScopes: ["settings.write"],
  allowedPrincipalTypes: ACTOR_PRINCIPALS,
};

const SourceSchema = z.enum(["ui", "widget"]).optional();

function actorFor(source: "ui" | "widget" | undefined): TodoActor {
  return { kind: "guardian", source: source ?? "ui" };
}

/** Store errors as HTTP errors; anything else unchanged. */
function toHttpError(err: unknown): unknown {
  if (err instanceof TodoNotFoundError) {
    return new NotFoundError(err.message);
  }
  if (err instanceof TodoInputError) {
    return new BadRequestError(err.message);
  }
  if (err instanceof TasksSchemaTooNewError) {
    return new ServiceUnavailableError(err.message);
  }
  return err;
}

/** Run a handler with the plugin gate and store errors mapped to HTTP. */
function guarded<T>(
  fn: (args: RouteHandlerArgs) => T,
): (args: RouteHandlerArgs) => T {
  return (args) => {
    if (isPluginDisabled(TASKS_PLUGIN_NAME)) {
      throw new NotFoundError(
        "Tasks is turned off (plugin default-tasks is disabled).",
      );
    }
    try {
      return fn(args);
    } catch (err) {
      throw toHttpError(err);
    }
  };
}

/** `guarded` for async handlers: a rejected promise is mapped too. */
function guardedAsync<T>(
  fn: (args: RouteHandlerArgs) => Promise<T>,
): (args: RouteHandlerArgs) => Promise<T> {
  const run = guarded(fn);
  return async (args) => {
    try {
      return await run(args);
    } catch (err) {
      throw toHttpError(err);
    }
  };
}

function csv(value: string | undefined): string[] | undefined {
  const list = value
    ?.split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  return list?.length ? list : undefined;
}

function bool(value: string | undefined): boolean | undefined {
  return value === undefined ? undefined : value === "true" || value === "1";
}

function int(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const n = Number(value);
  if (!Number.isInteger(n)) {
    throw new BadRequestError(`"${value}" is not a whole number.`);
  }
  return n;
}

function pathParam(args: RouteHandlerArgs, name: string): string {
  const value = args.pathParams?.[name];
  if (!value) {
    throw new BadRequestError(`Missing ${name}.`);
  }
  return value;
}

/**
 * Advertise a body with the JSON schema the `todo_*` tools publish. The tool
 * schemas wrap optional fields in `nullAsOmitted` (a preprocess), which the
 * OpenAPI generator would otherwise list as required.
 */
function jsonBody(schema: z.ZodType): RouteRequestBody {
  return { contentType: "application/json", schema: toToolInputSchema(schema) };
}

const OkSchema = z.object({ ok: z.literal(true) });

const settingsPatchSchema = z.object({
  dayStartHour: z.number().int().min(0).max(12).optional(),
  awareness: z.boolean().optional(),
});
const Loose = z.record(z.string(), z.unknown());

const calendarsPutSchema = z.object({
  calendars: z.array(
    z.object({
      provider: z.enum(["google", "outlook"]),
      account: z.string().min(1),
      externalId: z.string().min(1),
      name: z.string(),
      color: z.string().nullish(),
      useForBusy: z.boolean(),
      useForBlocks: z.boolean(),
      isDefaultTarget: z.boolean().optional(),
      timeMapId: z.string().nullish(),
    }),
  ),
});

const timeMapPutSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  windows: z.array(timeWindowSchema),
  isDefault: z.boolean().optional(),
});

const projectTimeboxSchema = z.object({
  targetCalendarId: z.string().nullish(),
  timeMapId: z.string().nullish(),
  blockShowAs: z.enum(["busy", "free"]).optional(),
});

/**
 * The Tasks view's move body: the todo_move tool's input plus `priority`,
 * which only the priority-grouped board sends (the tool keeps its schema).
 */
const boardMoveSchema = todoMoveInputSchema.extend({
  source: SourceSchema,
  priority: z
    .string()
    .nullable()
    .optional()
    .describe(
      'Priority level key of the board column dropped on; null for "No priority"',
    ),
});

/** Why a card made from a mail is cancelled; kept in its "cancelled" event. */
const CancelReasonSchema = z.enum(["wont_do", "not_important"]).optional();
const CompleteBodySchema = todoCompleteInputSchema.extend({
  source: SourceSchema,
  reason: CancelReasonSchema,
});

const BatchOpSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("complete"),
    ids: z.array(z.string()).min(1),
    cascade: z.boolean().optional(),
  }),
  z.object({ op: z.literal("reopen"), ids: z.array(z.string()).min(1) }),
  z.object({
    op: z.literal("cancel"),
    ids: z.array(z.string()).min(1),
    cascade: z.boolean().optional(),
    reason: CancelReasonSchema,
  }),
  z.object({
    op: z.literal("skip_occurrence"),
    ids: z.array(z.string()).min(1),
  }),
  z.object({
    op: z.literal("delete"),
    ids: z.array(z.string()).min(1),
    cascade: z.boolean().optional(),
  }),
  z.object({
    op: z.literal("update"),
    ids: z.array(z.string()).min(1),
    set: todoUpdateInputSchema.shape.set,
  }),
  z.object({
    op: z.literal("move"),
    ids: z.array(z.string()).min(1),
    parent_id: z.string().nullable().optional(),
    project: z.string().optional(),
    column: z.string().optional(),
    before_id: z.string().optional(),
    after_id: z.string().optional(),
  }),
]);

const BatchBodySchema = z.object({
  ops: z.array(BatchOpSchema).min(1).max(200),
  source: SourceSchema,
  /** Widget outbox drain: drop ops on tasks that no longer exist instead of failing. */
  skip_missing: z.boolean().optional(),
});

function updatePatch(set: z.infer<typeof todoUpdateInputSchema>["set"]) {
  const s = set ?? {};
  return {
    title: s.title,
    notes: s.notes,
    doOn: s.do_on,
    dueOn: s.due_on,
    dueTime: s.due_time,
    priority: s.priority,
    someday: s.someday,
    estimateMinutes: s.estimate_minutes,
    status: s.status,
    recurrence: s.recurrence,
    recurrenceMode: s.recurrence_mode,
    project: s.project,
    collapsed: s.collapsed,
  };
}

const toLink = (l: {
  kind: string;
  provider?: string;
  external_id?: string;
  thread_id?: string;
  account?: string;
  url?: string;
  title?: string;
}) => ({
  kind: l.kind,
  provider: l.provider,
  externalId: l.external_id,
  threadId: l.thread_id,
  account: l.account,
  url: l.url,
  title: l.title,
});

export const ROUTES: RouteDefinition[] = [
  {
    operationId: "listTodoView",
    endpoint: "todo/views/:view",
    method: "GET",
    policy: READ,
    summary: "List a Tasks view",
    description: `Return a computed task view: ${VIEW_NAMES.join(", ")}. Groups hold task summaries in display order.`,
    tags: ["tasks"],
    pathParams: [{ name: "view", description: VIEW_NAMES.join(" | ") }],
    queryParams: [
      { name: "project", description: "Project id or name" },
      { name: "query", description: "Search text (view=search)" },
      { name: "labels", description: "Comma-separated label names" },
      { name: "priority", description: "Comma-separated priority level keys" },
      {
        name: "days",
        schema: { type: "integer" },
        description: "Window for upcoming/completed",
      },
      { name: "includeSubtasks", schema: { type: "boolean" } },
      { name: "includeDone", schema: { type: "boolean" } },
      { name: "limit", schema: { type: "integer" } },
    ],
    responseBody: Loose,
    handler: guarded((args) => {
      const view = pathParam(args, "view");
      if (!isOneOf(VIEW_NAMES, view)) {
        throw new BadRequestError(
          `Unknown view "${view}". Views: ${VIEW_NAMES.join(", ")}.`,
        );
      }
      const q = args.queryParams ?? {};
      return listView({
        view,
        project: q.project,
        query: q.query,
        labels: csv(q.labels),
        priority: csv(q.priority),
        days: int(q.days),
        includeSubtasks: bool(q.includeSubtasks),
        includeDone: bool(q.includeDone),
        limit: int(q.limit) ?? 200,
      });
    }),
  },
  {
    operationId: "getTodoBoard",
    endpoint: "todo/projects/:id/board",
    method: "GET",
    policy: READ,
    summary:
      'Get a board (lowest-level tasks only); id "all" for every project',
    tags: ["tasks"],
    pathParams: [{ name: "id", description: 'Project id or name, or "all"' }],
    queryParams: [
      {
        name: "group",
        description: 'Columns by "status" (default) or "priority"',
      },
      {
        name: "window",
        description:
          'Quick filter on do-on dates: "next7", "week" or "unplanned"',
      },
    ],
    responseBody: Loose,
    handler: guarded((args) => {
      const q = args.queryParams ?? {};
      const group = q.group ?? "status";
      const window = q.window || null;
      if (!isOneOf(BOARD_GROUPS, group)) {
        throw new BadRequestError(
          `Unknown board group "${group}". Groups: ${BOARD_GROUPS.join(", ")}.`,
        );
      }
      if (window !== null && !isOneOf(BOARD_WINDOWS, window)) {
        throw new BadRequestError(
          `Unknown board filter "${window}". Filters: ${BOARD_WINDOWS.join(", ")}.`,
        );
      }
      return projectBoard(
        pathParam(args, "id"),
        {},
        { groupBy: group, window },
      );
    }),
  },
  {
    operationId: "getTodoTask",
    endpoint: "todo/tasks/:id",
    method: "GET",
    policy: READ,
    summary: "Get a task with its subtree, links, series memory and history",
    tags: ["tasks"],
    pathParams: [{ name: "id" }],
    responseBody: Loose,
    handler: guarded((args) => {
      const id = pathParam(args, "id");
      return {
        ...getTaskDetail(id),
        history: listTaskEvents(id, 20),
        missing: taskMissingFields(id),
      };
    }),
  },
  {
    operationId: "createTodoTasks",
    endpoint: "todo/tasks",
    method: "POST",
    policy: WRITE,
    summary: "Create tasks (same body as the todo_create tool)",
    tags: ["tasks"],
    requestBody: jsonBody(
      todoCreateRouteBodySchema.extend({ source: SourceSchema }),
    ),
    responseStatus: "201",
    responseBody: Loose,
    handler: guarded((args) => {
      const body = parseBody(
        todoCreateRouteBodySchema.extend({ source: SourceSchema }),
        args.body,
      );
      const { created, allIds } = createTasks(
        {
          tasks: body.tasks.map(function map(t): Parameters<
            typeof createTasks
          >[0]["tasks"][number] {
            return {
              title: t.title,
              notes: t.notes,
              doOn: t.do_on,
              dueOn: t.due_on,
              dueTime: t.due_time,
              priority: t.priority,
              someday: t.someday,
              estimateMinutes: t.estimate_minutes,
              status: t.status,
              labels: t.labels,
              recurrence: t.recurrence,
              recurrenceMode: t.recurrence_mode,
              links: t.links?.map(toLink),
              subtasks: t.subtasks?.map(map),
            };
          }),
          parentId: body.parent_id,
          project: body.project,
          createProject: body.create_project,
        },
        actorFor(body.source),
      );
      notifyTasksChanged({ taskIds: allIds });
      return { created, ids: allIds };
    }),
  },
  {
    operationId: "updateTodoTask",
    endpoint: "todo/tasks/:id",
    method: "PATCH",
    policy: WRITE,
    summary: "Update a task (same body as todo_update, without ids)",
    tags: ["tasks"],
    pathParams: [{ name: "id" }],
    requestBody: jsonBody(
      todoUpdateInputSchema
        .omit({ ids: true })
        .extend({ source: SourceSchema }),
    ),
    responseBody: Loose,
    handler: guarded((args) => {
      const body = parseBody(
        todoUpdateInputSchema
          .omit({ ids: true })
          .extend({ source: SourceSchema }),
        args.body,
      );
      const result = updateTasks(
        {
          ids: [pathParam(args, "id")],
          set: updatePatch(body.set),
          addLabels: body.add_labels,
          removeLabels: body.remove_labels,
          addLinks: body.add_links?.map(toLink),
          appendNotes: body.append_notes,
          notesScope: body.notes_scope,
          linksScope: body.links_scope,
        },
        actorFor(body.source),
      );
      notifyTasksChanged({ taskIds: result.updated.map((t) => t.id) });
      return result;
    }),
  },
  {
    operationId: "moveTodoTasks",
    endpoint: "todo/tasks/move",
    method: "POST",
    policy: WRITE,
    summary:
      "Reorder, reparent, change project or board column (same body as todo_move)",
    tags: ["tasks"],
    requestBody: jsonBody(boardMoveSchema),
    responseBody: Loose,
    handler: guarded((args) => {
      const body = parseBody(boardMoveSchema, args.body);
      const result = moveTasks(
        {
          ids: body.ids,
          parentId: body.parent_id,
          project: body.project,
          column: body.column,
          priority: body.priority,
          beforeId: body.before_id,
          afterId: body.after_id,
        },
        actorFor(body.source),
      );
      notifyTasksChanged({
        taskIds: [
          ...result.moved,
          ...(result.completed?.createdInstances ?? []),
        ].map((t) => t.id),
      });
      return result;
    }),
  },
  {
    operationId: "completeTodoTasks",
    endpoint: "todo/tasks/complete",
    method: "POST",
    policy: WRITE,
    summary: "Complete, reopen, cancel or skip (same body as todo_complete)",
    tags: ["tasks"],
    requestBody: jsonBody(
      CompleteBodySchema,
    ),
    responseBody: Loose,
    handler: guarded((args) => {
      const body = parseBody(
        CompleteBodySchema,
        args.body,
      );
      const result = completeTasks(
        {
          ids: body.ids,
          action: body.action,
          cascade: body.cascade,
          reason: body.action === "cancel" ? body.reason : undefined,
        },
        actorFor(body.source),
      );
      notifyTasksChanged({
        taskIds: [...result.changed, ...result.createdInstances].map(
          (t) => t.id,
        ),
      });
      return result;
    }),
  },
  {
    operationId: "batchTodoTasks",
    endpoint: "todo/tasks/batch",
    method: "POST",
    policy: WRITE,
    summary:
      "Apply several task operations in order (multi-select, widget outbox drain)",
    tags: ["tasks"],
    requestBody: BatchBodySchema,
    responseBody: z.object({ results: z.array(Loose) }),
    handler: guarded((args) => {
      const body = parseBody(BatchBodySchema, args.body);
      const actor = actorFor(body.source);
      const results: Record<string, unknown>[] = [];
      const touched: string[] = [];
      for (const op of body.ops) {
        try {
          switch (op.op) {
            case "complete":
            case "reopen":
            case "cancel":
            case "skip_occurrence": {
              const r = completeTasks(
                {
                  ids: op.ids,
                  action: op.op,
                  cascade: "cascade" in op ? op.cascade : undefined,
                  reason: op.op === "cancel" ? op.reason : undefined,
                },
                actor,
              );
              touched.push(
                ...r.changed.map((t) => t.id),
                ...r.createdInstances.map((t) => t.id),
              );
              results.push({
                op: op.op,
                ok: true,
                createdInstances: r.createdInstances.map((t) => t.id),
                suggestions: r.suggestions,
              });
              break;
            }
            case "delete":
              results.push({
                op: op.op,
                ok: true,
                ...deleteTasks({ ids: op.ids, cascade: op.cascade }, actor),
              });
              touched.push(...op.ids);
              break;
            case "update": {
              const r = updateTasks(
                { ids: op.ids, set: updatePatch(op.set) },
                actor,
              );
              touched.push(...op.ids);
              results.push({ op: op.op, ok: true, messages: r.messages });
              break;
            }
            case "move": {
              moveTasks(
                {
                  ids: op.ids,
                  parentId: op.parent_id,
                  project: op.project,
                  column: op.column,
                  beforeId: op.before_id,
                  afterId: op.after_id,
                },
                actor,
              );
              touched.push(...op.ids);
              results.push({ op: op.op, ok: true });
              break;
            }
          }
        } catch (err) {
          if (body.skip_missing && err instanceof TodoNotFoundError) {
            results.push({
              op: op.op,
              ok: false,
              skipped: true,
              error: err.message,
            });
            continue;
          }
          throw err;
        }
      }
      notifyTasksChanged({ taskIds: touched });
      return { results };
    }),
  },
  {
    operationId: "deleteTodoTask",
    endpoint: "todo/tasks/:id",
    method: "DELETE",
    policy: WRITE,
    summary: "Delete a task (soft; restorable for 30 days)",
    tags: ["tasks"],
    pathParams: [{ name: "id" }],
    queryParams: [
      {
        name: "cascade",
        schema: { type: "boolean" },
        description: "Also delete subtasks (default true)",
      },
    ],
    responseBody: z.object({ deleted: z.number() }),
    handler: guarded((args) => {
      const id = pathParam(args, "id");
      const result = deleteTasks(
        { ids: [id], cascade: bool(args.queryParams?.cascade) },
        actorFor("ui"),
      );
      notifyTasksChanged({ taskIds: [id] });
      return result;
    }),
  },
  {
    operationId: "restoreTodoTask",
    endpoint: "todo/tasks/:id/restore",
    method: "POST",
    policy: WRITE,
    summary: "Restore a deleted task and the subtasks deleted with it",
    tags: ["tasks"],
    pathParams: [{ name: "id" }],
    responseBody: z.object({ restored: z.number() }),
    handler: guarded((args) => {
      const id = pathParam(args, "id");
      const result = restoreTask(id, actorFor("ui"));
      notifyTasksChanged({ taskIds: [id] });
      return result;
    }),
  },
  {
    operationId: "listTodoProjects",
    endpoint: "todo/projects",
    method: "GET",
    policy: READ,
    summary: "List task projects (Inbox first)",
    tags: ["tasks"],
    queryParams: [{ name: "includeArchived", schema: { type: "boolean" } }],
    responseBody: Loose,
    handler: guarded((args) => ({
      projects: listProjects({
        includeArchived: bool(args.queryParams?.includeArchived),
      }).map((p) => ({
        ...p,
        columns: p.boardMode === "custom" ? listBoardColumns(p.id) : [],
      })),
    })),
  },
  {
    operationId: "upsertTodoProject",
    endpoint: "todo/projects",
    method: "POST",
    policy: WRITE,
    summary: "Create or update a project (same body as todo_project_upsert)",
    tags: ["tasks"],
    requestBody: jsonBody(todoProjectUpsertInputSchema),
    responseBody: Loose,
    handler: guarded((args) => {
      const body = parseBody(todoProjectUpsertInputSchema, args.body);
      const result = upsertProject({
        id: body.id,
        name: body.name,
        newName: body.new_name,
        color: body.color,
        icon: body.icon,
        archived: body.archived,
        boardMode: body.board_mode,
        columns: body.columns?.map((c) => ({
          name: c.name,
          mapsToStatus: c.maps_to_status,
        })),
      });
      notifyTasksChanged({ projectIds: [result.project.id] });
      return result;
    }),
  },
  {
    operationId: "convertTodoTaskToProject",
    endpoint: "todo/tasks/:id/to-project",
    method: "POST",
    policy: WRITE,
    summary:
      "Turn a top-level task into a project (its subtasks become the project's tasks)",
    tags: ["tasks"],
    pathParams: [{ name: "id" }],
    responseBody: Loose,
    handler: guarded((args) => {
      const result = convertTaskToProject(
        pathParam(args, "id"),
        actorFor("ui"),
      );
      notifyTasksChanged({ projectIds: [result.project.id] });
      return result;
    }),
  },
  {
    operationId: "convertTodoProjectToTask",
    endpoint: "todo/projects/:id/to-task",
    method: "POST",
    policy: WRITE,
    summary:
      "Turn a project into a summary task in another project (Inbox by default)",
    tags: ["tasks"],
    pathParams: [{ name: "id" }],
    requestBody: z.object({ project: z.string().optional() }),
    responseBody: Loose,
    handler: guarded((args) => {
      const body = parseBody(
        z.object({ project: z.string().optional() }),
        args.body ?? {},
      );
      const result = convertProjectToTask(
        pathParam(args, "id"),
        body.project,
        actorFor("ui"),
      );
      notifyTasksChanged({ taskIds: [result.task.id] });
      return result;
    }),
  },
  {
    operationId: "getTodoPriorityScale",
    endpoint: "todo/priority-levels",
    method: "GET",
    policy: READ,
    summary: "The guardian's priority scale, most urgent first",
    tags: ["tasks"],
    responseBody: Loose,
    handler: guarded(() => ({ levels: listPriorityLevels() })),
  },
  {
    operationId: "setTodoPriorityScale",
    endpoint: "todo/priority-levels",
    method: "PUT",
    policy: WRITE,
    summary:
      "Add, rename, reorder or remove priority levels (same body as todo_priority_scale)",
    tags: ["tasks"],
    requestBody: jsonBody(todoPriorityScaleInputSchema),
    responseBody: Loose,
    handler: guarded((args) => {
      const body = parseBody(todoPriorityScaleInputSchema, args.body);
      const result = setPriorityScale(
        {
          levels: body.levels?.map((l) => ({
            key: l.key,
            name: l.name,
            rank: l.rank,
            color: l.color,
            isDefault: l.is_default,
          })),
          remove: body.remove
            ? { key: body.remove.key, moveTo: body.remove.move_to }
            : undefined,
        },
        actorFor("ui"),
      );
      notifyTasksChanged();
      return result;
    }),
  },
  {
    operationId: "getTodoSettings",
    endpoint: "todo/settings",
    method: "GET",
    policy: READ,
    summary:
      "Tasks settings: timezone in use, the hour the task day starts, and whether the assistant sees a tasks glance on turns about work and plans",
    tags: ["tasks"],
    responseBody: z.object({
      timeZone: z.string(),
      dayStartHour: z.number(),
      today: z.string(),
      awareness: z.boolean(),
    }),
    handler: guarded(() => {
      const clock = resolveTodoClock();
      return {
        timeZone: clock.timeZone,
        dayStartHour: clock.dayStartHour,
        today: clock.today,
        awareness: isAwarenessOn(),
      };
    }),
  },
  {
    operationId: "updateTodoSettings",
    endpoint: "todo/settings",
    method: "PATCH",
    policy: WRITE,
    summary:
      "Change the hour the task day starts (0–12) and/or switch the tasks glance on or off",
    tags: ["tasks"],
    requestBody: settingsPatchSchema,
    responseBody: OkSchema,
    handler: guarded((args) => {
      const body = parseBody(settingsPatchSchema, args.body);
      if (body.dayStartHour !== undefined) {
        setDayStartHour(body.dayStartHour);
      }
      if (body.awareness !== undefined) {
        setAwareness(body.awareness);
      }
      notifyTasksChanged();
      return { ok: true as const };
    }),
  },
  {
    operationId: "getTodoWidgetSnapshot",
    endpoint: "todo/widget-snapshot",
    method: "GET",
    policy: READ,
    summary:
      "The Tasks widget snapshot (schema v1) for app shells to relay to their App Group",
    tags: ["tasks"],
    responseBody: Loose,
    handler: guarded(() => buildTasksWidgetSnapshot()),
  },
  {
    operationId: "getTodoCalendarToday",
    endpoint: "todo/calendar/today",
    method: "GET",
    policy: READ,
    summary:
      "Read-only events of the task day from the calendars chosen in Calendars & hours, or the primary calendar of each connected Google and Outlook account until a choice is saved (events are not tasks)",
    tags: ["tasks"],
    queryParams: [
      {
        name: "date",
        description: "Local date YYYY-MM-DD (default: the task day)",
      },
    ],
    responseBody: Loose,
    handler: guarded((args) => {
      const clock = resolveTodoClock();
      const date = args.queryParams?.date;
      return readCalendarDay(
        date && isLocalDate(date) ? date : clock.today,
        clock.timeZone,
        undefined,
        todayCalendarRefs(),
      );
    }),
  },
  {
    operationId: "getTodoPlanDay",
    endpoint: "todo/plan/day",
    method: "GET",
    policy: READ,
    summary:
      "Proposed timeboxed plan for the task day: today's tasks in the free time, inside each project's hours and around busy events (read-only, nothing is written)",
    tags: ["tasks"],
    responseBody: Loose,
    handler: guardedAsync(() => planDay(undefined)),
  },
  {
    operationId: "getTodoCalendarWeek",
    endpoint: "todo/calendar/week",
    method: "GET",
    policy: READ,
    summary:
      "The days ahead for Next 7 days: each day's events (read-only), the default hours, and the free minutes left in them after busy events",
    tags: ["tasks"],
    queryParams: [
      { name: "from", description: "First local date (default: the task day)" },
      { name: "days", description: "Number of days, 1–31 (default 7)" },
    ],
    responseBody: Loose,
    handler: guardedAsync(async (args) => {
      const clock = resolveTodoClock();
      const fromParam = args.queryParams?.from;
      const from =
        fromParam && isLocalDate(fromParam) ? fromParam : clock.today;
      const days = Math.min(
        Math.max(Number(args.queryParams?.days) || 7, 1),
        31,
      );
      const hours =
        listTimeMaps().find((m) => m.isDefault) ?? listTimeMaps()[0]!;
      const range = await readCalendarRange(
        from,
        days,
        clock.timeZone,
        undefined,
        todayCalendarRefs(),
      );
      return {
        from,
        today: clock.today,
        timeZone: clock.timeZone,
        hoursName: hours.name,
        days: buildWeek(from, days, clock.timeZone, range.events, hours),
        accounts: range.accounts,
        errors: range.errors,
      };
    }),
  },
  {
    operationId: "getTodoCalendars",
    endpoint: "todo/calendars",
    method: "GET",
    policy: READ,
    summary:
      "Calendars & hours settings: every calendar of each connected account (live) with the guardian's choice, the hours (time maps), and each project's calendar and hours",
    tags: ["tasks"],
    responseBody: Loose,
    handler: guardedAsync(async () => {
      const live = await discoverCalendars();
      const linked = listLinkedCalendars();
      const configured = calendarsConfigured();
      const key = (c: {
        provider: string;
        account: string;
        externalId: string;
      }) => `${c.provider}:${c.account}:${c.externalId}`;
      const byKey = new Map(linked.map((c) => [key(c), c]));
      const calendars = live.calendars.map((c) => {
        const row = byKey.get(key(c));
        byKey.delete(key(c));
        return {
          ...c,
          id: row?.id ?? null,
          // Until a choice is saved, Today reads each account's primary calendar.
          useForBusy: row ? row.useForBusy === 1 : !configured && c.primary,
          useForBlocks: row ? row.useForBlocks === 1 : false,
          isDefaultTarget: row ? row.isDefaultTarget === 1 : false,
          timeMapId: row?.timeMapId ?? null,
          missing: false,
        };
      });
      // Linked calendars the provider did not list (account unreachable or
      // calendar removed): kept, flagged.
      for (const row of byKey.values()) {
        calendars.push({
          provider: row.provider,
          account: row.account,
          externalId: row.externalId,
          name: row.name,
          color: row.color,
          primary: row.externalId === "primary",
          canWrite: row.useForBlocks === 1,
          id: row.id,
          useForBusy: row.useForBusy === 1,
          useForBlocks: row.useForBlocks === 1,
          isDefaultTarget: row.isDefaultTarget === 1,
          timeMapId: row.timeMapId,
          missing: true,
        });
      }
      return {
        configured,
        accounts: live.accounts,
        errors: live.errors,
        calendars,
        timeMaps: listTimeMaps(),
        projects: listProjects({}).map((p) => ({
          id: p.id,
          name: p.name,
          isInbox: p.isInbox === 1,
          targetCalendarId: p.targetCalendarId,
          timeMapId: p.timeMapId,
          blockShowAs: p.blockShowAs,
        })),
      };
    }),
  },
  {
    operationId: "saveTodoCalendars",
    endpoint: "todo/calendars",
    method: "PUT",
    policy: WRITE,
    summary:
      "Save which calendars Tasks uses: shown in Today and counted as busy, allowed for time blocks, the default for blocks, and their hours",
    tags: ["tasks"],
    requestBody: calendarsPutSchema,
    responseBody: Loose,
    handler: guarded((args) => {
      const body = parseBody(calendarsPutSchema, args.body);
      const calendars = saveLinkedCalendars(body.calendars);
      notifyTasksChanged();
      return { calendars };
    }),
  },
  {
    operationId: "saveTodoTimeMap",
    endpoint: "todo/time-maps",
    method: "PUT",
    policy: WRITE,
    summary:
      "Create or change hours (a time map): named weekly windows when time blocks may be placed",
    tags: ["tasks"],
    requestBody: timeMapPutSchema,
    responseBody: Loose,
    handler: guarded((args) => {
      const body = parseBody(timeMapPutSchema, args.body);
      const timeMap = saveTimeMap(body);
      notifyTasksChanged();
      return { timeMap };
    }),
  },
  {
    operationId: "deleteTodoTimeMap",
    endpoint: "todo/time-maps/:id",
    method: "DELETE",
    policy: WRITE,
    summary: "Remove hours that are not the default",
    tags: ["tasks"],
    pathParams: [{ name: "id" }],
    responseBody: OkSchema,
    handler: guarded((args) => {
      deleteTimeMap(pathParam(args, "id"));
      notifyTasksChanged();
      return { ok: true as const };
    }),
  },
  {
    operationId: "setTodoProjectTimebox",
    endpoint: "todo/projects/:id/timebox",
    method: "PATCH",
    policy: WRITE,
    summary:
      "Set where a project's time blocks go, its hours, and whether blocks show as busy or free",
    tags: ["tasks"],
    pathParams: [{ name: "id" }],
    requestBody: projectTimeboxSchema,
    responseBody: OkSchema,
    handler: guarded((args) => {
      const body = parseBody(projectTimeboxSchema, args.body);
      setProjectTimebox(pathParam(args, "id"), body);
      notifyTasksChanged();
      return { ok: true as const };
    }),
  },
  {
    operationId: "getTodoExport",
    endpoint: "todo/export",
    method: "GET",
    policy: READ,
    summary:
      "Export every project, task, series, link and setting of the Tasks store as one versioned JSON document",
    tags: ["tasks"],
    responseBody: Loose,
    handler: guarded(() => exportTasksData()),
  },
];
