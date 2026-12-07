import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { TaskActionsProvider } from "@/domains/tasks/components/task-actions";
import { TaskListView } from "@/domains/tasks/components/task-list-view";
import { addDays, relativeDay } from "@/domains/tasks/utils/dates";

import { makeSummary } from "@/domains/tasks/tasks-test-fixtures";

afterEach(cleanup);

const today = "2026-12-01";

describe("dates", () => {
  test("relative days come from the server's today, not the browser clock", () => {
    expect(relativeDay(today, today)).toBe("today");
    expect(relativeDay(addDays(today, 1), today)).toBe("tomorrow");
    expect(relativeDay(addDays(today, -1), today)).toBe("yesterday");
    expect(relativeDay(addDays(today, 3), today)).toBeNull();
  });
});

describe("TaskListView", () => {
  test("renders groups, ticks a task, and shows a repeating preview without a checkbox", () => {
    const onToggleDone = mock(() => {});
    const onSelect = mock(() => {});
    const real = makeSummary(
      { id: "t1", title: "Weekly review", doOn: today },
      { recurring: "every week on Tuesday" },
    );
    const preview = makeSummary(
      { id: "t1", title: "Weekly review", doOn: today },
      {
        recurring: "every week on Tuesday",
        isPreview: true,
        previewOn: addDays(today, 7),
      },
    );
    const { getAllByText, getAllByRole } = render(
      <TaskListView
        result={{
          view: "upcoming",
          today,
          total: 2,
          truncated: 0,
          groups: [
            { key: today, title: today, date: today, items: [real] },
            {
              key: addDays(today, 7),
              title: "",
              date: addDays(today, 7),
              items: [preview],
            },
          ],
        }}
        selectedTaskId={null}
        showProject
        onSelect={onSelect}
        onToggleDone={onToggleDone}
      />,
    );
    expect(getAllByText("Weekly review")).toHaveLength(2);
    // One checkbox: the preview row cannot be ticked.
    const boxes = getAllByRole("checkbox");
    expect(boxes).toHaveLength(1);
    fireEvent.click(boxes[0]!);
    expect(onToggleDone).toHaveBeenCalledWith("t1", true);
    fireEvent.click(getAllByText("Weekly review")[0]!);
    expect(onSelect).toHaveBeenCalledWith("t1");
    expect(getAllByText("Launch")).toHaveLength(2);
  });

  test("an empty Today still shows its group with a friendly line", () => {
    const { getByText } = render(
      <TaskListView
        result={{
          view: "today",
          today,
          total: 0,
          truncated: 0,
          groups: [
            { key: "overdue", title: "Overdue", items: [] },
            { key: "today", title: "Today", items: [] },
          ],
        }}
        selectedTaskId={null}
        showProject
        onSelect={() => {}}
        onToggleDone={() => {}}
      />,
    );
    expect(getByText("Nothing planned for today.")).toBeTruthy();
  });
});

describe("Row actions", () => {
  test("rows get a … menu only where actions exist; cancelled rows say so", () => {
    const open = makeSummary({ id: "a", title: "Book venue", doOn: today });
    const cancelled = makeSummary({
      id: "b",
      title: "Old idea",
      status: "cancelled",
    });
    const result = {
      view: "today" as const,
      today,
      total: 2,
      truncated: 0,
      groups: [{ key: "today", title: "Today", items: [open, cancelled] }],
    };
    const list = (
      <TaskListView
        result={result}
        selectedTaskId={null}
        showProject={false}
        onSelect={() => {}}
        onToggleDone={() => {}}
      />
    );
    const plain = render(list);
    expect(plain.queryByLabelText("More actions for “Book venue”")).toBeNull();
    expect(plain.getByText("Cancelled")).toBeTruthy();
    cleanup();

    const withActions = render(
      <TaskActionsProvider actions={{ cancel: () => {}, remove: () => {} }}>
        {list}
      </TaskActionsProvider>,
    );
    expect(
      withActions.getByLabelText("More actions for “Book venue”"),
    ).toBeTruthy();
    expect(
      withActions.getByLabelText("More actions for “Old idea”"),
    ).toBeTruthy();
  });
});

describe("Someday rows", () => {
  test("a Someday task shows Someday where its priority goes; the priority is kept", () => {
    const priority = {
      key: "next",
      name: "NEXT",
      rank: 1,
      color: null,
      inherited: false,
    };
    const idea = makeSummary(
      { id: "s", title: "Learn Rust", someday: 1 },
      { priority },
    );
    const planned = makeSummary(
      { id: "p", title: "Send invoice" },
      { priority },
    );
    const { getByText, queryAllByText } = render(
      <TaskListView
        result={{
          view: "today",
          today,
          total: 2,
          truncated: 0,
          groups: [{ key: "today", title: "Today", items: [idea, planned] }],
        }}
        selectedTaskId={null}
        showProject={false}
        onSelect={() => {}}
        onToggleDone={() => {}}
      />,
    );
    expect(getByText("Someday")).toBeTruthy();
    // Only the planned task shows its NEXT label.
    expect(queryAllByText("NEXT")).toHaveLength(1);
  });
});
