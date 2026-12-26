/**
 * Name, description and risk of each `todo_*` tool, next to its input
 * schema. `TOOLS.json` in the bundled `tasks` skill is generated from this
 * list (`scripts-generate-tools-json.ts`) and a drift test keeps them equal.
 */

import type { z } from "zod";

import {
  todoCompleteInputSchema,
  todoCreateInputSchema,
  todoDeleteInputSchema,
  todoGetInputSchema,
  todoLabelCreateInputSchema,
  todoListInputSchema,
  todoMoveInputSchema,
  todoPlanDayInputSchema,
  todoPriorityScaleInputSchema,
  todoProjectListInputSchema,
  todoProjectUpsertInputSchema,
  todoTimeboxSettingsInputSchema,
  todoUpdateInputSchema,
} from "./tool-handlers.js";

export interface TodoToolSpec {
  name: string;
  description: string;
  risk: "low" | "medium" | "high";
  schema: z.ZodType;
}

export const TODO_TOOL_SPECS: TodoToolSpec[] = [
  {
    name: "todo_create",
    description:
      "Create tasks in the guardian's Cadet task list, optionally with nested subtasks, dates, priority, labels, links (email, conversation, url) and a repeat rule. Search first (todo_list view=search) to avoid duplicates. Returns each task with absolute dates.",
    risk: "low",
    schema: todoCreateInputSchema,
  },
  {
    name: "todo_list",
    description:
      "List the guardian's tasks: today (overdue, today, rolled over), upcoming (by day, with a greyed preview of each repeating task's next time), overdue, inbox (tasks still missing a project, duration, deadline or priority), outline (all projects as a tree), a single project, search, completed, waiting or someday. Filter by project, labels or priority. view=brief gives the Tasks section for a briefing (morning brief, start of day).",
    risk: "low",
    schema: todoListInputSchema,
  },
  {
    name: "todo_get",
    description:
      "Show one task in full: project path, dates, priority, labels, notes, links, subtasks and history. For a repeating task: the notes and links kept for every time, this time's notes, and previous times.",
    risk: "low",
    schema: todoGetInputSchema,
  },
  {
    name: "todo_update",
    description:
      "Change tasks: title, notes, do date, deadline, priority, estimate, status (todo/in_progress/waiting), Someday, repeat rule, project, labels (existing ones; a new label needs todo_label_create) and links. null clears a field. For repeating tasks, notes_scope and links_scope choose this time or every time.",
    risk: "low",
    schema: todoUpdateInputSchema,
  },
  {
    name: "todo_complete",
    description:
      "Complete, reopen or cancel tasks, or skip a repeating task's current occurrence. A task with open subtasks is refused unless cascade is true, which closes them all: confirm with the guardian first. Completing a repeating task creates its next occurrence. Cancelling a card made from a mail: reason not_important when the mail did not matter after all.",
    risk: "low",
    schema: todoCompleteInputSchema,
  },
  {
    name: "todo_move",
    description:
      "Reorder tasks, nest them under another task or move them to the top level, move them to another project, or to a board column.",
    risk: "low",
    schema: todoMoveInputSchema,
  },
  {
    name: "todo_delete",
    description:
      "Delete tasks (with their subtasks by default). Deleted tasks can be restored from the Tasks view for 30 days. Confirm with the guardian before deleting more than a few tasks.",
    risk: "medium",
    schema: todoDeleteInputSchema,
  },
  {
    name: "todo_project_list",
    description:
      "List the guardian's task projects (Inbox first) with open-task counts.",
    risk: "low",
    schema: todoProjectListInputSchema,
  },
  {
    name: "todo_project_upsert",
    description:
      "Create, rename, recolor, archive or restore a task project, and set its board to status columns or custom columns. The guardian approves each call: propose the change first and say why.",
    risk: "medium",
    schema: todoProjectUpsertInputSchema,
  },
  {
    name: "todo_label_create",
    description:
      "Create new labels. Labels are the guardian's own way of organizing: the guardian approves each call, so propose a new label first and say why; prefer an existing label. Existing labels can be added to tasks freely (todo_create labels, todo_update add_labels).",
    risk: "medium",
    schema: todoLabelCreateInputSchema,
  },
  {
    name: "todo_priority_scale",
    description:
      "Read the guardian's priority scale (call with no arguments), or add, rename, reorder and remove levels (e.g. ASAP / NEXT / NORM) and choose the default level for new tasks.",
    risk: "low",
    schema: todoPriorityScaleInputSchema,
  },
  {
    name: "todo_timebox_settings",
    description:
      "Read the guardian's Calendars & hours settings: which calendars Tasks shows in Today and counts as busy, where time blocks may go, and the hours (time maps). With a project or task: the calendar its blocks go to, its hours and the busy calendars. Read-only; the guardian changes these in Tasks › Calendars & hours.",
    risk: "low",
    schema: todoTimeboxSettingsInputSchema,
  },
  {
    name: "todo_plan_day",
    description:
      "Propose a timeboxed plan for today: today's tasks placed in the free time left, inside each project's hours and around the busy calendar events. Tasks due today or overdue come first, then by priority level, then by the guardian's ranking. Read-only: nothing is written to a calendar or to the tasks; show the proposal to the guardian.",
    risk: "low",
    schema: todoPlanDayInputSchema,
  },
];
