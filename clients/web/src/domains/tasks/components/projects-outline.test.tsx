import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";

import { ProjectsOutline } from "@/domains/tasks/components/projects-outline";
import { TaskListView } from "@/domains/tasks/components/task-list-view";

import { makeSummary } from "@/domains/tasks/tasks-test-fixtures";

afterEach(cleanup);

const today = "2026-12-02";
const noop = () => {};

describe("Tasks sections", () => {
  test("Inbox rows say which required fields are missing", () => {
    const item = makeSummary(
      { title: "Call the bank" },
      { missing: ["project", "deadline"] },
    );
    const { getByText } = render(
      <TaskListView
        result={{
          view: "inbox",
          today,
          total: 1,
          truncated: 0,
          groups: [{ key: "inbox", title: "Inbox", items: [item] }],
        }}
        selectedTaskId={null}
        showProject
        onSelect={noop}
        onToggleDone={noop}
      />,
    );
    expect(getByText("Missing: project, deadline")).toBeTruthy();
  });

  test("a summary task has no tick box; its subtasks do", () => {
    const parent = makeSummary(
      { id: "p", title: "Launch deck" },
      { hasChildren: true, openDescendants: 2 },
    );
    const child = makeSummary(
      { id: "c", title: "Outline", parentId: "p" },
      { depth: 1 },
    );
    const { getAllByRole, getByLabelText } = render(
      <MemoryRouter>
        <ProjectsOutline
          result={{
            view: "outline",
            today,
            total: 2,
            truncated: 0,
            groups: [{ key: "prj_1", title: "Launch", items: [parent, child] }],
          }}
          focusProjectId={null}
          selectedTaskId={null}
          onFocus={noop}
          onSelect={noop}
          onToggleDone={noop}
          onToggleCollapse={noop}
          onMove={noop}
          onRename={noop}
          onCreateAfter={noop}
          onCreateProject={noop}
          onProjectToTask={noop}
          projectColors={{}}
          onSetProjectColor={noop}
        />
      </MemoryRouter>,
    );
    expect(getByLabelText("Has subtasks")).toBeTruthy();
    expect(getAllByRole("checkbox")).toHaveLength(1);
    expect(getAllByRole("button", { name: "Launch" })).toHaveLength(1);
  });

  test("unfiled tasks: no project chip on rows; the Outline calls their group Inbox", () => {
    const unfiled = makeSummary(
      { id: "u", title: "Call the bank" },
      {
        project: {
          id: "prj_inbox",
          name: "Inbox",
          color: null,
          icon: null,
          isInbox: true,
        },
      },
    );
    const filed = makeSummary({ id: "f", title: "Write copy" });
    const list = render(
      <TaskListView
        result={{
          view: "inbox",
          today,
          total: 2,
          truncated: 0,
          groups: [{ key: "today", title: "Today", items: [unfiled, filed] }],
        }}
        selectedTaskId={null}
        showProject
        onSelect={noop}
        onToggleDone={noop}
      />,
    );
    expect(list.queryByText("Inbox")).toBeNull();
    expect(list.getByText("Launch")).toBeTruthy();
    cleanup();
    const outline = render(
      <MemoryRouter>
        <ProjectsOutline
          result={{
            view: "outline",
            today,
            total: 1,
            truncated: 0,
            groups: [{ key: "prj_inbox", title: "Inbox", items: [unfiled] }],
          }}
          focusProjectId={null}
          selectedTaskId={null}
          onFocus={noop}
          onSelect={noop}
          onToggleDone={noop}
          onToggleCollapse={noop}
          onMove={noop}
          onRename={noop}
          onCreateAfter={noop}
          onCreateProject={noop}
          onProjectToTask={noop}
          inboxProjectId="prj_inbox"
          projectColors={{}}
          onSetProjectColor={noop}
        />
      </MemoryRouter>,
    );
    // In the Outline the unfiled tasks are the Inbox group (user, 12-06).
    expect(outline.getByRole("button", { name: "Inbox" })).toBeTruthy();
    expect(outline.queryByText("No project")).toBeNull();
  });
});
