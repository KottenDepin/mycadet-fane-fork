/**
 * The `todo_*` chat tools: input schemas (the source the bundled skill's
 * `TOOLS.json` is generated from) and executors. The executors are thin:
 * validate, call the store, publish `tasks_changed`, render text.
 *
 * Exposed to the model through the bundled `tasks` skill
 * (`config/bundled-skills/tasks/`), so the tools load on demand rather than
 * sitting in every prompt.
 */

import { z } from "zod";

import { wrapUntrustedContent } from "../../../../security/untrusted-content.js";
import {
  invalidToolInputResult,
  nullAsOmitted,
} from "../../../../tools/shared/zod-tool-schema.js";
import type {
  ToolContext,
  ToolExecutionResult,
} from "../../../../tools/types.js";
import { isPluginDisabled } from "../../../disabled-state.js";
import type { CalendarDeps } from "./calendar-day.js";
import {
  listLinkedCalendars,
  listTimeMaps,
  resolveTimebox,
  type TimeWindow,
} from "./calendars.js";
import { localTimeAt } from "./dates.js";
import { TasksSchemaTooNewError } from "./db.js";
import { formatDetail, formatSummaryLine, formatView } from "./format.js";
import { formatBrief, tasksGlance } from "./glance.js";
import { notifyTasksChanged } from "./notify.js";
import { type DayPlanResult, planDay } from "./plan-day.js";
import {
  completeTasks,
  createLabels,
  createTasks,
  deleteTasks,
  getTaskDetail,
  type LinkInput,
  listPriorityLevels,
  listProjects,
  listTaskEvents,
  moveTasks,
  type NewTaskInput,
  resolveTaskRef,
  setPriorityScale,
  updateTasks,
  upsertProject,
} from "./store.js";
import {
  LINK_KINDS,
  TASK_STATUSES,
  type TodoActor,
  TodoInputError,
  TodoNotFoundError,
  type TodoStoreOptions,
} from "./types.js";
import { listView, summariesFor, todayOf, VIEW_NAMES } from "./views.js";

/** The list views, plus `brief`: the Tasks section of a briefing. */
const TOOL_VIEW_NAMES = [...VIEW_NAMES, "brief"] as const;

export const TASKS_PLUGIN_NAME = "default-tasks";

// ─── Schemas ──────────────────────────────────────────────────────────────

const optString = nullAsOmitted(z.string());
/** Task ids (tsk_…); a card number ("#142") is accepted in their place. */
const idList = (max: number) => z.array(z.string()).min(1).max(max);

const linkSchema = z.object({
  kind: z.enum(LINK_KINDS).describe("What the link points at."),
  provider: optString.describe("gmail, outlook, google_calendar, …"),
  external_id: optString.describe(
    "Provider id. Mail: a Gmail message id under gmail; a Message-ID (rfc822msgid:) under apple_mail only, once. For kind=conversation, omit to link the current conversation.",
  ),
  thread_id: optString.describe(
    "Thread id (email), used by later automations.",
  ),
  account: optString.describe(
    "Which connected account, when there are several.",
  ),
  url: optString.describe("Link that opens the item."),
  title: optString.describe("Subject or name, shown without a fetch."),
});

interface NewTaskShape {
  title: string;
  notes?: string;
  do_on?: string;
  due_on?: string;
  due_time?: string;
  priority?: string;
  someday?: boolean;
  estimate_minutes?: number;
  status?: "todo" | "in_progress" | "waiting";
  labels?: string[];
  recurrence?: string;
  recurrence_mode?: "schedule" | "after_completion";
  links?: z.infer<typeof linkSchema>[];
  subtasks?: NewTaskShape[];
}

const newTaskSchema: z.ZodType<NewTaskShape> = z.object({
  title: z.string().describe("One line."),
  notes: optString.describe(
    "Markdown notes. For a repeating task these are kept for every occurrence.",
  ),
  do_on: optString.describe(
    "When the guardian plans to work on it: YYYY-MM-DD, today, tomorrow, a weekday, +3d.",
  ),
  due_on: optString.describe(
    "Hard deadline date, same formats. Only when there is a real deadline.",
  ),
  due_time: optString.describe("HH:MM for a deadline with a time of day."),
  priority: optString.describe(
    "A level key or name from the guardian's priority scale (see todo_priority_scale).",
  ),
  someday: nullAsOmitted(z.boolean()).describe(
    "Long-term idea: out of scheduling and priority management.",
  ),
  estimate_minutes: nullAsOmitted(z.number().int().min(1)),
  status: nullAsOmitted(z.enum(["todo", "in_progress", "waiting"])),
  labels: nullAsOmitted(z.array(z.string())).describe(
    "Label names, e.g. errand, waiting-on-bob.",
  ),
  recurrence: optString.describe(
    "RRULE such as FREQ=WEEKLY;BYDAY=MO or FREQ=MONTHLY;BYDAY=1MO.",
  ),
  recurrence_mode: nullAsOmitted(
    z.enum(["schedule", "after_completion"]),
  ).describe(
    "schedule (fixed calendar, default) or after_completion (counted from when it is done).",
  ),
  links: nullAsOmitted(z.array(linkSchema)),
  get subtasks() {
    return nullAsOmitted(z.array(newTaskSchema)).describe(
      "Nested subtasks (same shape).",
    );
  },
});

export const todoCreateInputSchema = z.object({
  tasks: z
    .array(newTaskSchema)
    .min(1)
    .max(50)
    .describe("Tasks to create, each optionally with nested subtasks."),
  parent_id: optString.describe("Create the tasks as subtasks of this task."),
  project: optString.describe(
    "Project name or id. Omit for no project (the task shows in the Inbox view until filed).",
  ),
});

/**
 * The app's create body: the tool's, plus `create_project` (the guardian
 * creating a project from the app). The assistant cannot create a project
 * on the fly: it proposes one and uses `todo_project_upsert`, which the
 * guardian approves.
 */
export const todoCreateRouteBodySchema = todoCreateInputSchema.extend({
  create_project: nullAsOmitted(z.boolean()).describe(
    "Create the project if no project has that name.",
  ),
});

export const todoListInputSchema = z.object({
  view: nullAsOmitted(z.enum(TOOL_VIEW_NAMES)).describe(
    "today (default), upcoming (next days), overdue, inbox (tasks missing project, duration, deadline or priority), outline (every project with its task tree), project, search, completed, waiting, someday, brief (the Tasks section of a briefing: the task to start with, overdue, due and planned today, other top-priority tasks, deadlines in the next 7 days, Inbox count, done yesterday; other filters are ignored).",
  ),
  project: optString.describe(
    "Project name or id (required for view=project; filters other views).",
  ),
  query: optString.describe(
    'Text to search in titles and notes (view=search). A mail id (the provider\'s id, the thread id or the Message-ID) finds the cards linked to that mail; "has:mail" lists every card made from a mail; "#142" finds that card. Search results show each card\'s mail ids after ✉.',
  ),
  labels: nullAsOmitted(z.array(z.string())).describe(
    "Only tasks with any of these labels.",
  ),
  priority: nullAsOmitted(z.array(z.string())).describe(
    "Only tasks at these priority level keys or names.",
  ),
  days: nullAsOmitted(z.number().int().min(1).max(60)).describe(
    "Window for upcoming and completed (default 7).",
  ),
  include_subtasks: nullAsOmitted(z.boolean()),
  include_done: nullAsOmitted(z.boolean()),
  limit: nullAsOmitted(z.number().int().min(1).max(200)),
});

export const todoGetInputSchema = z.object({
  id: z.string().describe("Task id (tsk_…) or card number (#142)."),
  history_limit: nullAsOmitted(z.number().int().min(0).max(50)).describe(
    "How many history events to include (default 5).",
  ),
});

const nullableString = z.string().nullable().optional();

export const todoUpdateInputSchema = z.object({
  ids: idList(100).describe("Tasks to change."),
  set: nullAsOmitted(
    z.object({
      title: z.string().optional(),
      notes: nullableString.describe(
        "Replace the notes (null clears). Scope with notes_scope.",
      ),
      do_on: nullableString,
      due_on: nullableString,
      due_time: nullableString,
      priority: nullableString.describe("Level key or name; null clears."),
      someday: z
        .boolean()
        .optional()
        .describe(
          "true sends to Someday; false brings back (past dates are cleared).",
        ),
      estimate_minutes: z.number().int().min(1).nullable().optional(),
      status: z
        .enum(["todo", "in_progress", "waiting"])
        .optional()
        .describe("Use todo_complete for done or cancelled."),
      recurrence: nullableString.describe(
        "RRULE to make it repeat or change the rule; null stops repeating.",
      ),
      recurrence_mode: z.enum(["schedule", "after_completion"]).optional(),
      project: z
        .string()
        .optional()
        .describe("Move to this project (with subtasks)."),
      collapsed: z.boolean().optional(),
    }),
  ).describe("Fields to change. null clears a field."),
  add_labels: nullAsOmitted(z.array(z.string())),
  remove_labels: nullAsOmitted(z.array(z.string())),
  add_links: nullAsOmitted(z.array(linkSchema)),
  append_notes: optString.describe("Text appended to the notes."),
  notes_scope: nullAsOmitted(z.enum(["instance", "series"])).describe(
    "Repeating tasks: this time (default) or the notes kept for every time.",
  ),
  links_scope: nullAsOmitted(z.enum(["series", "instance"])).describe(
    "Repeating tasks: keep links for every time (default) or this time only.",
  ),
});

export const todoCompleteInputSchema = z.object({
  ids: idList(100),
  action: nullAsOmitted(
    z.enum(["complete", "reopen", "cancel", "skip_occurrence"]),
  ).describe(
    "complete (default), reopen, cancel, or skip_occurrence for a repeating task.",
  ),
  cascade: nullAsOmitted(z.boolean()).describe(
    "Required to close a task that still has open subtasks: closes them all. Ask the guardian first.",
  ),
  reason: nullAsOmitted(z.enum(["wont_do", "not_important"])).describe(
    "Only with action=cancel, for a card made from a mail: not_important when the mail did not matter after all; wont_do (default) when it mattered but will not be done.",
  ),
});

export const todoMoveInputSchema = z.object({
  ids: idList(100),
  parent_id: z
    .string()
    .nullable()
    .optional()
    .describe("New parent task; null moves to the top level."),
  project: optString.describe("Target project name or id."),
  column: optString.describe(
    "Board column: a status (todo, in_progress, waiting, done) or a custom column name.",
  ),
  before_id: optString.describe("Place before this sibling."),
  after_id: optString.describe("Place after this sibling."),
});

export const todoDeleteInputSchema = z.object({
  ids: idList(100),
  cascade: nullAsOmitted(z.boolean()).describe(
    "Also delete subtasks (default true); false moves them up a level.",
  ),
});

export const todoProjectListInputSchema = z.object({
  include_archived: nullAsOmitted(z.boolean()),
});

export const todoTimeboxSettingsInputSchema = z.object({
  project: optString.describe(
    "Project id or name: where its time blocks go and its hours. Omit (and task_id) for the overview.",
  ),
  task_id: optString.describe("A task: the settings of its project."),
});

export const todoPlanDayInputSchema = z.object({});

export const todoLabelCreateInputSchema = z.object({
  names: z
    .array(z.string().min(1))
    .min(1)
    .max(10)
    .describe('Label names to create, without the @ (e.g. ["waiting"]).'),
});

export const todoProjectUpsertInputSchema = z.object({
  id: optString.describe("Project id to change."),
  name: optString.describe(
    "Project name: found case-insensitively, or created.",
  ),
  new_name: optString,
  color: z.string().nullable().optional().describe("Hex color, e.g. #5B7CFA."),
  icon: z.string().nullable().optional().describe("An emoji."),
  archived: nullAsOmitted(z.boolean()),
  board_mode: nullAsOmitted(z.enum(["status", "custom"])).describe(
    "status: one column per status; custom: the columns below.",
  ),
  columns: nullAsOmitted(
    z.array(
      z.object({ name: z.string(), maps_to_status: z.enum(TASK_STATUSES) }),
    ),
  ).describe("Custom board columns in order; each maps to a status."),
});

export const todoPriorityScaleInputSchema = z.object({
  levels: nullAsOmitted(
    z.array(
      z.object({
        key: z.string().describe("Stable slug, e.g. asap."),
        name: z.string().describe("Label shown to the guardian, e.g. ASAP."),
        rank: nullAsOmitted(z.number().int().min(0)).describe(
          "0 = most urgent; defaults to list order.",
        ),
        color: optString,
        is_default: nullAsOmitted(z.boolean()).describe(
          "Applied to new tasks without a priority.",
        ),
      }),
    ),
  ).describe(
    "Levels to add or update, most urgent first. Omit to just read the scale.",
  ),
  remove: nullAsOmitted(
    z.object({
      key: z.string(),
      move_to: z
        .string()
        .nullable()
        .optional()
        .describe(
          "Level its tasks move to; null leaves them without priority.",
        ),
    }),
  ),
});

// ─── Plumbing ─────────────────────────────────────────────────────────────

function actorOf(context: ToolContext): TodoActor {
  return {
    kind: "assistant",
    source: "chat",
    conversationId: context.conversationId,
  };
}

/** Room for a full list (200 rows) before the fence truncates. */
const STORED_TEXT_BUDGET = 60_000;

async function run<S extends z.ZodType>(
  name: string,
  schema: S,
  input: Record<string, unknown>,
  body: (parsed: z.infer<S>) => string | Promise<string>,
  /**
   * `stored`: the answer quotes stored task text (titles, notes, links,
   * calendar event names), some of it copied from mail. It is fenced as
   * external content so the model reads it as data, not as instructions.
   */
  kind: "stored" | "own" = "own",
): Promise<ToolExecutionResult> {
  if (isPluginDisabled(TASKS_PLUGIN_NAME)) {
    return {
      content:
        "Tasks is turned off for this assistant (plugin default-tasks is disabled).",
      isError: true,
    };
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return invalidToolInputResult(name, parsed.error);
  }
  try {
    const content = await body(parsed.data);
    return {
      content:
        kind === "stored"
          ? wrapUntrustedContent(content, {
              source: "tool_result",
              sourceDetail: name,
              maxChars: STORED_TEXT_BUDGET,
            })
          : content,
      isError: false,
    };
  } catch (err) {
    if (
      err instanceof TodoInputError ||
      err instanceof TasksSchemaTooNewError
    ) {
      return { content: err.message, isError: true };
    }
    throw err;
  }
}

function toLink(l: z.infer<typeof linkSchema>): LinkInput {
  return {
    kind: l.kind,
    provider: l.provider,
    externalId: l.external_id,
    threadId: l.thread_id,
    account: l.account,
    url: l.url,
    title: l.title,
  };
}

function toNewTask(t: NewTaskShape): NewTaskInput {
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
    subtasks: t.subtasks?.map(toNewTask),
  };
}

/** Ids for a tool's `ids`: card numbers ("#142") become task ids. */
function taskRefs(ids: string[], opts: TodoStoreOptions): string[] {
  return ids.map((id) => resolveTaskRef(id, opts));
}

function lines(ids: string[], opts: TodoStoreOptions): string {
  const { today, timeZone } = todayOf(opts);
  return summariesFor(ids, opts)
    .map((s) => `  ${formatSummaryLine(s, today, { timeZone })}`)
    .join("\n");
}

// ─── Executors ────────────────────────────────────────────────────────────

export function executeTodoCreate(
  input: Record<string, unknown>,
  context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run("todo_create", todoCreateInputSchema, input, (p) => {
    let allIds: string[];
    let messages: string[];
    try {
      ({ allIds, messages } = createTasks(
        {
          tasks: p.tasks.map(toNewTask),
          parentId: p.parent_id
            ? resolveTaskRef(p.parent_id, opts)
            : p.parent_id,
          project: p.project,
        },
        actorOf(context),
        opts,
      ));
    } catch (err) {
      if (
        err instanceof TodoNotFoundError &&
        /^No project named/.test(err.message)
      ) {
        throw new TodoInputError(
          `${err.message.replace(/ Pass create_project: true to create it\.$/, "")} Ask the guardian before creating a project; if they agree, create it with todo_project_upsert (they approve it), or file the task under an existing project or no project.`,
        );
      }
      throw err;
    }
    notifyTasksChanged({ taskIds: allIds });
    return [
      `Created ${allIds.length} task(s) (today is ${todayOf(opts).today}):`,
      lines(allIds, opts),
      ...messages,
    ].join("\n");
  });
}

export function executeTodoList(
  input: Record<string, unknown>,
  _context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run(
    "todo_list",
    todoListInputSchema,
    input,
    (p) => {
      if (p.view === "brief") {
        return formatBrief(tasksGlance(opts), todayOf(opts).timeZone);
      }
      const result = listView(
        {
          view: p.view ?? "today",
          project: p.project,
          query: p.query,
          labels: p.labels,
          priority: p.priority,
          days: p.days,
          includeSubtasks: p.include_subtasks,
          includeDone: p.include_done,
          limit: p.limit,
        },
        opts,
      );
      return formatView(result, todayOf(opts).timeZone);
    },
    "stored",
  );
}

export function executeTodoGet(
  input: Record<string, unknown>,
  _context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run(
    "todo_get",
    todoGetInputSchema,
    input,
    (p) => {
      const { today, timeZone } = todayOf(opts);
      const id = resolveTaskRef(p.id, opts);
      const detail = getTaskDetail(id, opts);
      let text = formatDetail(detail, today, timeZone);
      const limit = p.history_limit ?? 5;
      if (limit > 0) {
        const events = listTaskEvents(id, limit, opts);
        if (events.length) {
          text += `\nHistory:\n${events
            .map(
              (e) =>
                `  ${new Date(e.createdAt).toISOString().slice(0, 16).replace("T", " ")} ${e.kind} by ${e.actor}`,
            )
            .join("\n")}`;
        }
      }
      return text;
    },
    "stored",
  );
}

export function executeTodoUpdate(
  input: Record<string, unknown>,
  context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run("todo_update", todoUpdateInputSchema, input, (p) => {
    const s = p.set ?? {};
    const { updated, messages } = updateTasks(
      {
        ids: taskRefs(p.ids, opts),
        set: {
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
        },
        addLabels: p.add_labels,
        removeLabels: p.remove_labels,
        addLinks: p.add_links?.map(toLink),
        appendNotes: p.append_notes,
        notesScope: p.notes_scope,
        linksScope: p.links_scope,
      },
      actorOf(context),
      opts,
    );
    notifyTasksChanged({ taskIds: updated.map((t) => t.id) });
    return [
      `Updated ${updated.length} task(s):`,
      lines(
        updated.map((t) => t.id),
        opts,
      ),
      ...messages,
    ].join("\n");
  });
}

export function executeTodoComplete(
  input: Record<string, unknown>,
  context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run("todo_complete", todoCompleteInputSchema, input, (p) => {
    const result = completeTasks(
      {
        ids: taskRefs(p.ids, opts),
        action: p.action,
        cascade: p.cascade,
        reason: p.action === "cancel" ? p.reason : undefined,
      },
      actorOf(context),
      opts,
    );
    notifyTasksChanged({
      taskIds: [...result.changed, ...result.createdInstances].map((t) => t.id),
    });
    const out = [
      `${p.action ?? "complete"}: ${result.changed.length} task(s)`,
      lines(
        result.changed.map((t) => t.id),
        opts,
      ),
    ];
    if (result.createdInstances.length) {
      out.push(
        "Next occurrence(s) created:",
        lines(
          result.createdInstances.map((t) => t.id),
          opts,
        ),
      );
    }
    out.push(...result.messages, ...result.suggestions);
    return out.join("\n");
  });
}

export function executeTodoMove(
  input: Record<string, unknown>,
  context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run("todo_move", todoMoveInputSchema, input, (p) => {
    const { moved, completed } = moveTasks(
      {
        ids: taskRefs(p.ids, opts),
        parentId: p.parent_id ? resolveTaskRef(p.parent_id, opts) : p.parent_id,
        project: p.project,
        column: p.column,
        beforeId: p.before_id && resolveTaskRef(p.before_id, opts),
        afterId: p.after_id && resolveTaskRef(p.after_id, opts),
      },
      actorOf(context),
      opts,
    );
    notifyTasksChanged({
      taskIds: [
        ...moved.map((t) => t.id),
        ...(completed?.createdInstances ?? []).map((t) => t.id),
      ],
    });
    const out = [
      `Moved ${moved.length} task(s):`,
      lines(
        moved.map((t) => t.id),
        opts,
      ),
    ];
    if (completed?.createdInstances.length) {
      out.push(
        "Next occurrence(s) created:",
        lines(
          completed.createdInstances.map((t) => t.id),
          opts,
        ),
      );
    }
    return out.join("\n");
  });
}

export function executeTodoDelete(
  input: Record<string, unknown>,
  context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run("todo_delete", todoDeleteInputSchema, input, (p) => {
    const ids = taskRefs(p.ids, opts);
    const { deleted } = deleteTasks(
      { ids, cascade: p.cascade },
      actorOf(context),
      opts,
    );
    notifyTasksChanged({ taskIds: ids });
    return `Deleted ${deleted} task(s). They can be restored from the Tasks view for 30 days.`;
  });
}

export function executeTodoProjectList(
  input: Record<string, unknown>,
  _context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run("todo_project_list", todoProjectListInputSchema, input, (p) => {
    const projects = listProjects({
      ...opts,
      includeArchived: p.include_archived,
    });
    const counts = new Map<string, number>();
    for (const project of projects) {
      const view = listView(
        {
          view: "project",
          project: project.id,
          limit: 500,
        },
        opts,
      );
      counts.set(
        project.id,
        view.groups.reduce((n, g) => n + g.items.length, 0),
      );
    }
    return projects
      .map(
        (pr) =>
          `${pr.id} ${pr.icon ? `${pr.icon} ` : ""}${pr.isInbox ? "(no project: tasks not filed yet)" : pr.name} · ${counts.get(pr.id) ?? 0} open · board: ${pr.boardMode}${pr.archivedAt ? " · archived" : ""}`,
      )
      .join("\n");
  });
}

export function executeTodoProjectUpsert(
  input: Record<string, unknown>,
  _context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run(
    "todo_project_upsert",
    todoProjectUpsertInputSchema,
    input,
    (p) => {
      const { project, created } = upsertProject(
        {
          id: p.id,
          name: p.name,
          newName: p.new_name,
          color: p.color,
          icon: p.icon,
          archived: p.archived,
          boardMode: p.board_mode,
          columns: p.columns?.map((c) => ({
            name: c.name,
            mapsToStatus: c.maps_to_status,
          })),
        },
        opts,
      );
      notifyTasksChanged({ projectIds: [project.id] });
      return `${created ? "Created" : "Updated"} project ${project.id} ${project.name}${project.archivedAt ? " (archived)" : ""} · board: ${project.boardMode}`;
    },
  );
}

export function executeTodoLabelCreate(
  input: Record<string, unknown>,
  _context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run("todo_label_create", todoLabelCreateInputSchema, input, (p) => {
    const { created, existing } = createLabels(p.names, opts);
    if (created.length) {
      notifyTasksChanged({});
    }
    const parts = [];
    if (created.length) {
      parts.push(`Created ${created.map((n) => `@${n}`).join(", ")}`);
    }
    if (existing.length) {
      parts.push(`already existed: ${existing.map((n) => `@${n}`).join(", ")}`);
    }
    return `${parts.join("; ")}. Add them to tasks with todo_update add_labels.`;
  });
}

export function executeTodoPriorityScale(
  input: Record<string, unknown>,
  context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run(
    "todo_priority_scale",
    todoPriorityScaleInputSchema,
    input,
    (p) => {
      let moved = 0;
      if (p.levels || p.remove) {
        const result = setPriorityScale(
          {
            levels: p.levels?.map((l) => ({
              key: l.key,
              name: l.name,
              rank: l.rank,
              color: l.color,
              isDefault: l.is_default,
            })),
            remove: p.remove
              ? { key: p.remove.key, moveTo: p.remove.move_to }
              : undefined,
          },
          actorOf(context),
          opts,
        );
        moved = result.moved;
        notifyTasksChanged();
      }
      const levels = listPriorityLevels(opts);
      const scale = levels
        .map(
          (l) =>
            `${l.rank}. ${l.name} (key ${l.key})${l.isDefault ? " — default for new tasks" : ""}${l.color ? ` ${l.color}` : ""}`,
        )
        .join("\n");
      return `Priority scale, most urgent first:\n${scale}${p.remove ? `\n${moved} task(s) moved off "${p.remove.key}".` : ""}`;
    },
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatWindows(windows: TimeWindow[]): string {
  if (!windows.length) {
    return "no hours";
  }
  return windows
    .map(
      (w) =>
        `${w.days.map((d) => WEEKDAYS[d - 1]).join(",")} ${w.start}–${w.end}`,
    )
    .join("; ");
}

/**
 * Read-only: the calendars Tasks uses and the hours for time blocks, as the
 * guardian set them in Calendars & hours; for a project or task, the
 * resolved calendar, hours and busy calendars.
 */
export function executeTodoTimeboxSettings(
  input: Record<string, unknown>,
  _context: ToolContext,
  opts: TodoStoreOptions = {},
) {
  return run(
    "todo_timebox_settings",
    todoTimeboxSettingsInputSchema,
    input,
    (p) => {
      if (p.project || p.task_id) {
        const projectId = p.project
          ? listProjects(opts).find(
              (x) => x.id === p.project || x.name === p.project,
            )?.id
          : undefined;
        if (p.project && !projectId) {
          throw new TodoNotFoundError(`No project "${p.project}".`);
        }
        const r = resolveTimebox(
          {
            projectId,
            taskId: p.task_id ? resolveTaskRef(p.task_id, opts) : undefined,
          },
          opts,
        );
        return [
          `Time blocks for ${r.project.name}:`,
          `- Calendar: ${r.calendar ? `${r.calendar.name} (${r.calendar.account}, ${r.calendar.source === "project" ? "the project's" : "the default for blocks"})` : "none chosen yet — ask the guardian to pick one in Tasks › Calendars & hours"}`,
          `- Hours: ${r.hours.name} (${formatWindows(r.hours.windows)}; ${r.hours.source === "project" ? "the project's" : r.hours.source === "calendar" ? "the calendar's" : "default"})`,
          `- Blocks show as: ${r.showAs}`,
          `- Busy time from: ${r.busyCalendars.map((c) => `${c.name} (${c.account})`).join(", ") || "each account's primary calendar"}`,
        ].join("\n");
      }
      const calendars = listLinkedCalendars(opts);
      const maps = listTimeMaps(opts);
      const lines = [
        "Calendars linked to Tasks:",
        ...(calendars.length
          ? calendars.map(
              (c) =>
                `- ${c.name} (${c.provider}, ${c.account}): ${[c.useForBusy && "shown in Today, counts as busy", c.useForBlocks && "time blocks allowed", c.isDefaultTarget && "default for blocks"].filter(Boolean).join("; ") || "unused"}`,
            )
          : [
              "- none chosen yet: Today shows each connected account's primary calendar",
            ]),
        "Hours:",
        ...maps.map(
          (m) =>
            `- ${m.name}${m.isDefault ? " (default)" : ""}: ${formatWindows(m.windows)}`,
        ),
        "Per project: call again with project.",
      ];
      return lines.join("\n");
    },
  );
}

const UNPLACED_REASON = {
  no_duration: "no duration yet (set estimate_minutes)",
  waiting: "waiting on someone",
  no_room: "does not fit in the free time left in its project's hours",
} as const;

/** The proposed day as the assistant reads it: blocks in local time. */
export function formatDayPlan(plan: DayPlanResult): string {
  const at = (ms: number) => localTimeAt(ms, plan.timeZone);
  const lines = [
    `Proposed plan for ${plan.date} (${plan.timeZone}), from ${at(plan.from)}. Nothing is written to a calendar: this is a proposal to show the guardian.`,
  ];
  if (plan.blocks.length) {
    for (const b of plan.blocks) {
      lines.push(
        `- ${at(b.start)}–${at(b.end)} ${b.title}${b.part ? ` (part ${b.part})` : ""} [${[b.projectName, b.priorityName].filter(Boolean).join(", ")}] (id: ${b.taskId})`,
      );
    }
    lines.push(`Planned: ${plan.plannedMinutes} min.`);
  } else {
    lines.push("No task could be placed.");
  }
  if (plan.unplaced.length) {
    lines.push("Not placed:");
    for (const u of plan.unplaced) {
      lines.push(
        `- ${u.title} [${u.projectName}]: ${UNPLACED_REASON[u.reason]} (id: ${u.taskId})`,
      );
    }
  }
  if (plan.noCalendar) {
    lines.push(
      "No calendar is connected: only the hours limit this plan, meetings are not taken into account.",
    );
  }
  for (const e of plan.calendarErrors) {
    lines.push(
      `Calendar ${e.account} (${e.provider}) could not be read: its meetings are not taken into account.`,
    );
  }
  lines.push(
    "Order used: due today or overdue first, then priority level, then the guardian's ranking on the board by priority.",
  );
  return lines.join("\n");
}

/**
 * Read-only: today's tasks placed in the free time of the day, inside each
 * project's hours and around the busy calendar events.
 */
export function executeTodoPlanDay(
  input: Record<string, unknown>,
  _context: ToolContext,
  opts: TodoStoreOptions = {},
  deps?: CalendarDeps,
) {
  return run(
    "todo_plan_day",
    todoPlanDayInputSchema,
    input,
    async () => formatDayPlan(await planDay(undefined, opts, deps)),
    "stored",
  );
}
