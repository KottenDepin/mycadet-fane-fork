import type { TaskRow, TaskSummary } from "@/domains/tasks/types";

let seq = 0;

export function makeTask(overrides: Partial<TaskRow> = {}): TaskRow {
  seq += 1;
  return {
    id: `tsk_${seq}`,
    projectId: "prj_1",
    parentId: null,
    title: `Task ${seq}`,
    notes: null,
    status: "todo",
    boardColumnId: null,
    priorityLevelId: null,
    someday: 0,
    doOn: null,
    dueOn: null,
    dueAt: null,
    estimateMinutes: null,
    seriesId: null,
    occurrenceOn: null,
    sortKey: `k${seq}`,
    boardSortKey: null,
    collapsed: 0,
    completedAt: null,
    source: "ui",
    createdBy: "guardian",
    originConversationId: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

export function makeSummary(
  task: Partial<TaskRow> = {},
  overrides: Partial<TaskSummary> = {},
): TaskSummary {
  return {
    task: makeTask(task),
    depth: 0,
    project: { id: "prj_1", name: "Launch", color: "#5B7CFA", icon: null },
    priority: null,
    labels: [],
    progress: null,
    recurring: null,
    isOverdue: false,
    isPreview: false,
    previewOn: null,
    parentTitle: null,
    hasEmailLink: false,
    hasChildren: false,
    openDescendants: 0,
    missing: [],
    ...overrides,
  };
}
