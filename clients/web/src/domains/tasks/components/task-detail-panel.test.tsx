import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";

import { TaskDetailPanel } from "@/domains/tasks/components/task-detail-panel";
import { makeTask } from "@/domains/tasks/tasks-test-fixtures";

import type { TaskMutations } from "@/domains/tasks/hooks/use-tasks";
import type { Project, TaskDetail, TaskRow } from "@/domains/tasks/types";

afterEach(cleanup);

const project: Project = {
  id: "prj_1",
  name: "Clients",
  color: "#5B7CFA",
  icon: null,
  boardMode: "status",
  isInbox: 0,
  archivedAt: null,
  sortKey: "a",
  columns: [],
};

// The panel only calls `.mutate` on what the user clicks; nothing is clicked.
const mutations = new Proxy(
  {},
  { get: () => ({ mutate() {}, mutateAsync: async () => {} }) },
) as unknown as TaskMutations;

function detailOf(task: TaskRow): TaskDetail {
  return {
    task,
    project,
    priority: null,
    inheritedPriority: null,
    labels: [],
    parentChain: [],
    subtree: [],
    links: [],
    series: null,
    previousSessions: [],
    history: [],
    missing: [],
  };
}

function renderCard(task: TaskRow) {
  render(
    <TaskDetailPanel
      detail={detailOf(task)}
      isLoading={false}
      projects={[project]}
      mutations={mutations}
      onClose={() => {}}
      onSelectTask={() => {}}
      onOpenConversation={() => {}}
    />,
  );
}

describe("task card status", () => {
  test.each([
    ["todo", "To do"],
    ["in_progress", "Doing"],
    ["waiting", "Waiting"],
  ] as const)("a %s task always shows its status (%s)", (status, label) => {
    renderCard(makeTask({ title: "McKinsey follow-up", status }));
    expect(screen.getByLabelText(`Status: ${label}`)).toBeTruthy();
  });
});
