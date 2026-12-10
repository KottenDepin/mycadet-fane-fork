/**
 * Plan my day, first step (T4b): a proposed timeboxed day.
 *
 * Read-only. It takes the tasks of the Today view, the hours of each task's
 * project and the busy time read from the calendars, and places each task in
 * free time. Nothing is written to a calendar or to the task store: the
 * guardian (or the assistant, in words) decides what to do with the proposal.
 *
 * Which task gets the hours first (design §8b, decided 2026-12-10):
 * 1. a task due today or overdue, earliest deadline first;
 * 2. the priority level's rank;
 * 3. inside a level, the board order, one ranking across all projects.
 */

import {
  type CalendarDay,
  type CalendarDeps,
  readCalendarDay,
} from "./calendar-day.js";
import {
  resolveTimebox,
  type TimeWindow,
  todayCalendarRefs,
} from "./calendars.js";
import { resolveTodoClock } from "./clock.js";
import { weekdayOf, zonedToEpoch } from "./dates.js";
import type { TodoStoreOptions } from "./types.js";
import { listView, type TaskSummary } from "./views.js";

/** Blocks start and end on this grid. */
const GRID_MS = 15 * 60_000;
/** A task split over several slots is not cut finer than this. */
const MIN_PART_MS = 30 * 60_000;

export interface PlanTask {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  /** Null: the task cannot be timeboxed until it has a duration. */
  estimateMinutes: number | null;
  dueOn: string | null;
  /** Priority level rank, 0 = most urgent; null without a priority. */
  rank: number | null;
  priorityName: string | null;
  /** Board order: `board_sort_key`, else `sort_key`. */
  orderKey: string;
  waiting: boolean;
}

export interface PlanBlock {
  taskId: string;
  title: string;
  projectName: string;
  priorityName: string | null;
  /** Epoch ms. */
  start: number;
  end: number;
  /** "1/2" when the task is split over several slots. */
  part: string | null;
}

export type UnplacedReason = "no_duration" | "waiting" | "no_room";

export interface PlanUnplaced {
  taskId: string;
  title: string;
  projectName: string;
  reason: UnplacedReason;
  estimateMinutes: number | null;
}

export interface DayPlan {
  date: string;
  timeZone: string;
  /** Nothing is placed before this instant (now, on the grid, for today). */
  from: number;
  blocks: PlanBlock[];
  unplaced: PlanUnplaced[];
  plannedMinutes: number;
}

type Span = [start: number, end: number];

/** The order tasks take free time in (see the file header). */
export function planOrder(date: string) {
  return (a: PlanTask, b: PlanTask): number => {
    const dueA = a.dueOn !== null && a.dueOn <= date ? a.dueOn : null;
    const dueB = b.dueOn !== null && b.dueOn <= date ? b.dueOn : null;
    if (dueA !== dueB) {
      if (dueA === null) {
        return 1;
      }
      if (dueB === null) {
        return -1;
      }
      return dueA < dueB ? -1 : 1;
    }
    const rank = (a.rank ?? Infinity) - (b.rank ?? Infinity);
    if (rank !== 0 && !Number.isNaN(rank)) {
      return rank;
    }
    return a.orderKey < b.orderKey ? -1 : a.orderKey > b.orderKey ? 1 : 0;
  };
}

/** `spans` minus `taken`, in order, without empty pieces. */
function subtract(spans: Span[], taken: Span[]): Span[] {
  let out = spans;
  for (const [ts, te] of taken) {
    const next: Span[] = [];
    for (const [s, e] of out) {
      if (te <= s || ts >= e) {
        next.push([s, e]);
        continue;
      }
      if (ts > s) {
        next.push([s, ts]);
      }
      if (te < e) {
        next.push([te, e]);
      }
    }
    out = next;
  }
  return out;
}

const ceilGrid = (ms: number) => Math.ceil(ms / GRID_MS) * GRID_MS;
const floorGrid = (ms: number) => Math.floor(ms / GRID_MS) * GRID_MS;

/**
 * Places `tasks` in the free time of one day. Pure: the caller gives the
 * hours of each project (as spans of that day) and the busy spans.
 */
export function proposeDayPlan(input: {
  date: string;
  timeZone: string;
  /** Nothing is placed before this instant. */
  from: number;
  tasks: PlanTask[];
  hoursOf: (projectId: string) => Span[];
  busy: Span[];
}): DayPlan {
  const from = ceilGrid(input.from);
  const taken: Span[] = [...input.busy];
  const blocks: PlanBlock[] = [];
  const unplaced: PlanUnplaced[] = [];
  const skip = (t: PlanTask, reason: UnplacedReason) =>
    unplaced.push({
      taskId: t.id,
      title: t.title,
      projectName: t.projectName,
      reason,
      estimateMinutes: t.estimateMinutes,
    });
  for (const t of [...input.tasks].sort(planOrder(input.date))) {
    if (t.waiting) {
      skip(t, "waiting");
      continue;
    }
    if (!t.estimateMinutes || t.estimateMinutes <= 0) {
      skip(t, "no_duration");
      continue;
    }
    const need = ceilGrid(t.estimateMinutes * 60_000);
    const free = subtract(input.hoursOf(t.projectId), taken)
      .map(([s, e]): Span => [ceilGrid(Math.max(s, from)), floorGrid(e)])
      .filter(([s, e]) => e - s >= GRID_MS)
      .sort((a, b) => a[0] - b[0]);
    const whole = free.find(([s, e]) => e - s >= need);
    const parts: Span[] = [];
    if (whole) {
      parts.push([whole[0], whole[0] + need]);
    } else {
      // No single slot is long enough: split over the slots, in order.
      let left = need;
      for (const [s, e] of free) {
        const take = Math.min(left, e - s);
        if (take < Math.min(MIN_PART_MS, left)) {
          continue;
        }
        parts.push([s, s + take]);
        left -= take;
        if (left <= 0) {
          break;
        }
      }
      if (left > 0) {
        skip(t, "no_room");
        continue;
      }
    }
    parts.forEach(([start, end], i) => {
      taken.push([start, end]);
      blocks.push({
        taskId: t.id,
        title: t.title,
        projectName: t.projectName,
        priorityName: t.priorityName,
        start,
        end,
        part: parts.length > 1 ? `${i + 1}/${parts.length}` : null,
      });
    });
  }
  blocks.sort((a, b) => a.start - b.start);
  return {
    date: input.date,
    timeZone: input.timeZone,
    from,
    blocks,
    unplaced,
    plannedMinutes: blocks.reduce((n, b) => n + (b.end - b.start) / 60_000, 0),
  };
}

/** A time map's windows as spans of local day `date`. */
export function windowsOn(
  windows: TimeWindow[],
  date: string,
  timeZone: string,
): Span[] {
  const isoDay = weekdayOf(date) || 7;
  return windows
    .filter((w) => w.days.includes(isoDay))
    .map(
      (w): Span => [
        zonedToEpoch(date, w.start, timeZone),
        zonedToEpoch(date, w.end, timeZone),
      ],
    )
    .sort((a, b) => a[0] - b[0]);
}

function toPlanTask(item: TaskSummary): PlanTask {
  const t = item.task;
  return {
    id: t.id,
    title: t.title,
    projectId: t.projectId,
    projectName: item.project.isInbox ? "No project" : item.project.name,
    estimateMinutes: t.estimateMinutes,
    dueOn: t.dueOn,
    rank: item.priority?.rank ?? null,
    priorityName: item.priority?.name ?? null,
    orderKey: t.boardSortKey ?? t.sortKey,
    waiting: t.status === "waiting",
  };
}

export interface DayPlanResult extends DayPlan {
  /** Calendar accounts that could not be read: their busy time is unknown. */
  calendarErrors: CalendarDay["errors"];
  /** No calendar account is connected: only the hours limit the plan. */
  noCalendar: boolean;
}

/**
 * The proposed plan for `date` (default: the task day): today's tasks that
 * can be worked on (no summary tasks), in each project's hours, around the
 * blocking events of the calendars that count as busy.
 */
export async function planDay(
  date: string | undefined,
  opts: TodoStoreOptions = {},
  deps?: CalendarDeps,
): Promise<DayPlanResult> {
  const clock = resolveTodoClock(opts);
  const day = date ?? clock.today;
  const view = listView({ view: "today" }, opts);
  const tasks = view.groups
    .flatMap((g) => g.items)
    .filter((i) => !i.isPreview && i.openDescendants === 0)
    .map(toPlanTask);
  const calendar = await readCalendarDay(
    day,
    clock.timeZone,
    deps,
    todayCalendarRefs(opts),
  );
  const busy = calendar.events
    .filter((e) => e.blocking && !e.allDay && e.start && e.end)
    .map((e): Span => [Date.parse(e.start!), Date.parse(e.end!)])
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s);
  const hours = new Map<string, Span[]>();
  const hoursOf = (projectId: string) => {
    let spans = hours.get(projectId);
    if (!spans) {
      spans = windowsOn(
        resolveTimebox({ projectId }, opts).hours.windows,
        day,
        clock.timeZone,
      );
      hours.set(projectId, spans);
    }
    return spans;
  };
  const plan = proposeDayPlan({
    date: day,
    timeZone: clock.timeZone,
    from: day === clock.today ? clock.now : 0,
    tasks,
    hoursOf,
    busy,
  });
  return {
    ...plan,
    calendarErrors: calendar.errors,
    noCalendar: calendar.accounts.length === 0,
  };
}
