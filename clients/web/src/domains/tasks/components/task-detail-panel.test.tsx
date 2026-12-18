import { afterEach, describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

import { TaskDetailPanel } from "@/domains/tasks/components/task-detail-panel";
import { useTaskMutations } from "@/domains/tasks/hooks/use-tasks";
import { makeTask } from "@/domains/tasks/tasks-test-fixtures";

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

/** The real mutations; nothing is clicked, so nothing is sent. */
function Card({ task }: { task: TaskRow }) {
  const mutations = useTaskMutations("assistant-test");
  return (
    <TaskDetailPanel
      detail={detailOf(task)}
      isLoading={false}
      projects={[project]}
      mutations={mutations}
      onClose={() => {}}
      onSelectTask={() => {}}
      onOpenConversation={() => {}}
    />
  );
}

function renderCard(task: TaskRow) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Card task={task} />
    </QueryClientProvider>,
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

  test("Doing and Waiting have their own colour, To do has none", () => {
    const colorOf = (
      status: "todo" | "in_progress" | "waiting",
      label: string,
    ) => {
      const { unmount } = renderCard(
        makeTask({ title: "McKinsey follow-up", status }),
      );
      const color = screen.getByLabelText(`Status: ${label}`).style.color;
      unmount();
      return color;
    };
    const todo = colorOf("todo", "To do");
    const doing = colorOf("in_progress", "Doing");
    const waiting = colorOf("waiting", "Waiting");
    expect(todo).toBe("");
    expect(doing).not.toBe("");
    expect(waiting).not.toBe("");
    expect(doing).not.toBe(waiting);
  });
});
