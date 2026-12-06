import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  DayLoad,
  plannedLoad,
  WeekView,
} from "@/domains/tasks/components/week-view";
import { makeSummary } from "@/domains/tasks/tasks-test-fixtures";

import type { WeekDay } from "@/domains/tasks/types";

afterEach(cleanup);

const day = (date: string, over: Partial<WeekDay> = {}): WeekDay => ({
  date,
  events: [],
  hours: [{ start: "09:00", end: "18:00" }],
  workMinutes: 540,
  busyMinutes: 0,
  freeMinutes: 120,
  meetings: 0,
  ...over,
});

describe("Next 7 days", () => {
  test("planned time counts leaf tasks only and lists the ones without a duration", () => {
    const items = [
      makeSummary({ id: "a", estimateMinutes: 90 }),
      makeSummary({ id: "b", estimateMinutes: null }),
      makeSummary({ id: "p", estimateMinutes: 600 }, { hasChildren: true }),
    ];
    expect(plannedLoad(items)).toEqual({ minutes: 90, unestimated: 1 });
  });

  test("a day over its free time says by how much", () => {
    render(
      <DayLoad
        day={day("2026-12-07", { meetings: 2 })}
        items={[makeSummary({ id: "a", estimateMinutes: 180 })]}
        timeZone="Europe/Paris"
      />,
    );
    expect(screen.getByText("03:00 planned: over by 01:00")).toBeTruthy();
    expect(screen.getByText("2 meetings")).toBeTruthy();
  });

  test("dropping a task on another day re-plans it", () => {
    const moved: [string, string][] = [];
    render(
      <WeekView
        days={[day("2026-12-07"), day("2026-12-08")]}
        today="2026-12-07"
        timeZone="Europe/Paris"
        tasksByDay={{
          "2026-12-07": [makeSummary({ id: "t1", title: "Pick a venue" })],
        }}
        selectedTaskId={null}
        onSelect={() => {}}
        onMoveToDay={(id, date) => moved.push([id, date])}
      />,
    );
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (k: string, v: string) => data.set(k, v),
      getData: (k: string) => data.get(k) ?? "",
    };
    fireEvent.dragStart(screen.getByText("Pick a venue"), { dataTransfer });
    const targets = screen.getAllByLabelText(/^Tasks for/);
    fireEvent.drop(targets[1]!, { dataTransfer });
    expect(moved).toEqual([["t1", "2026-12-08"]]);
  });
});
