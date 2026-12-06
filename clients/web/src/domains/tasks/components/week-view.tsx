import { type DragEvent, useState } from "react";

import {
  formatTime,
  placeEvents,
} from "@/domains/tasks/components/calendar-day-view";
import { formatDuration } from "@/domains/tasks/utils/duration";
import { useTranslation } from "@/i18n";

import type {
  CalendarEvent,
  TaskSummary,
  WeekDay,
} from "@/domains/tasks/types";

/** Planned task time of a day: leaf tasks only, so parents don't count twice. */
export function plannedLoad(items: TaskSummary[]): {
  minutes: number;
  unestimated: number;
} {
  let minutes = 0;
  let unestimated = 0;
  for (const item of items) {
    if (item.hasChildren) {
      continue;
    }
    const m = item.task.estimateMinutes;
    if (m) {
      minutes += m;
    } else {
      unestimated += 1;
    }
  }
  return { minutes, unestimated };
}

/**
 * How full a day is: a bar of planned task time against the free time in
 * the day's hours, with the meetings count. Shown under each day heading.
 */
export function DayLoad({
  day,
  items,
  timeZone,
  showEvents = true,
}: {
  day: WeekDay;
  items: TaskSummary[];
  timeZone: string;
  showEvents?: boolean;
}) {
  const { t } = useTranslation("tasks");
  const { minutes, unestimated } = plannedLoad(items);
  const free = day.freeMinutes;
  const over = minutes - free;
  const ratio = free > 0 ? Math.min(1, minutes / free) : minutes > 0 ? 1 : 0;
  const timed = day.events.filter((e) => !e.allDay);
  const allDay = day.events.filter((e) => e.allDay);
  return (
    <div className="flex flex-col gap-1 px-2 pb-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-small-default text-[var(--content-tertiary)]">
        <span
          aria-hidden
          className="relative block h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--content-tertiary)_25%,transparent)]"
        >
          <span
            className={`absolute inset-y-0 left-0 rounded-full ${over > 0 ? "bg-[var(--content-error,#d93025)]" : "bg-[var(--content-secondary)]"}`}
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />
        </span>
        <span
          className={
            over > 0 ? "text-[var(--content-error,#d93025)]" : undefined
          }
        >
          {day.workMinutes === 0
            ? t("week.noHours", { planned: formatDuration(minutes) })
            : over > 0
              ? t("week.over", {
                  planned: formatDuration(minutes),
                  over: formatDuration(over),
                })
              : t("week.load", {
                  planned: formatDuration(minutes),
                  free: formatDuration(free),
                })}
        </span>
        {unestimated ? (
          <span>{t("week.unestimated", { count: unestimated })}</span>
        ) : null}
        {day.meetings ? (
          <span>{t("week.meetings", { count: day.meetings })}</span>
        ) : null}
      </div>
      {showEvents && (timed.length || allDay.length) ? (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-body-small-lighter text-[var(--content-tertiary)]">
          {allDay.map((e) => (
            <span key={e.id}>{e.title || t("calendar.untitled")}</span>
          ))}
          {timed.map((e) => (
            <span key={e.id} className={e.blocking ? undefined : "italic"}>
              {formatTime(e.start!, timeZone)}{" "}
              {e.title || t("calendar.untitled")}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const HOUR_PX = 36;

export interface WeekViewProps {
  days: WeekDay[];
  today: string;
  timeZone: string;
  /** The day's tasks (planned or rolled over to it), by date. */
  tasksByDay: Record<string, TaskSummary[]>;
  selectedTaskId: string | null;
  onSelect: (taskId: string) => void;
  /** Re-plan a task to another day (sets its do date). */
  onMoveToDay: (taskId: string, date: string) => void;
}

function weekdayLabel(date: string, language: string): string {
  return new Intl.DateTimeFormat(language, {
    weekday: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

/**
 * Next 7 days as a calendar: one column per day with its all-day events,
 * its tasks (drag one to another day to re-plan it) and the timed events
 * on an hour grid, the day's hours shaded.
 */
export function WeekView({
  days,
  today,
  timeZone,
  tasksByDay,
  selectedTaskId,
  onSelect,
  onMoveToDay,
}: WeekViewProps) {
  const { t, i18n } = useTranslation("tasks");
  const [dropOn, setDropOn] = useState<string | null>(null);

  // Hour range: the hours of the week and every event, at least 08–19.
  const toMin = (hhmm: string) =>
    Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  let first = 8 * 60;
  let last = 19 * 60;
  const placedByDay = Object.fromEntries(
    days.map((d) => [d.date, placeEvents(d.events, d.date, timeZone)]),
  );
  for (const d of days) {
    for (const h of d.hours) {
      first = Math.min(first, toMin(h.start));
      last = Math.max(last, toMin(h.end));
    }
    for (const p of placedByDay[d.date] ?? []) {
      first = Math.min(first, p.top);
      last = Math.max(last, p.bottom);
    }
  }
  const firstHour = Math.floor(first / 60);
  const lastHour = Math.min(24, Math.ceil(last / 60));
  const hours = Array.from(
    { length: lastHour - firstHour },
    (_, i) => firstHour + i,
  );
  const y = (minutes: number) => ((minutes - firstHour * 60) / 60) * HOUR_PX;

  const drop = (date: string) => (e: DragEvent) => {
    e.preventDefault();
    setDropOn(null);
    const id = e.dataTransfer.getData("text/x-task-id");
    if (id) {
      onMoveToDay(id, date);
    }
  };

  const eventBox = (e: CalendarEvent) =>
    e.blocking
      ? "border-l-2 border-[var(--content-secondary)] bg-[color-mix(in_srgb,var(--content-secondary)_16%,var(--surface-lift))] text-[var(--content-default)]"
      : "border border-dashed border-[var(--border-default)] text-[var(--content-tertiary)]";

  return (
    <div
      className="grid min-w-[44rem] gap-x-1"
      style={{
        gridTemplateColumns: `3rem repeat(${days.length}, minmax(0, 1fr))`,
      }}
    >
      {/* Headings */}
      <div />
      {days.map((d) => {
        const { minutes } = plannedLoad(tasksByDay[d.date] ?? []);
        const over = minutes > d.freeMinutes;
        return (
          <div key={d.date} className="flex flex-col gap-0.5 px-1 pb-1">
            <span
              className={`text-label-small-default ${d.date === today ? "text-[var(--content-default)]" : "text-[var(--content-tertiary)]"}`}
            >
              {weekdayLabel(d.date, i18n.language)}
            </span>
            <span
              className={`text-body-small-lighter ${over ? "text-[var(--content-error,#d93025)]" : "text-[var(--content-tertiary)]"}`}
              title={t("week.load", {
                planned: formatDuration(minutes),
                free: formatDuration(d.freeMinutes),
              })}
            >
              {formatDuration(minutes)} / {formatDuration(d.freeMinutes)}
            </span>
          </div>
        );
      })}

      {/* All-day events and tasks: the drop targets */}
      <div className="pt-1 text-right text-body-small-lighter text-[var(--content-tertiary)]">
        {t("week.tasks")}
      </div>
      {days.map((d) => (
        <div
          key={d.date}
          aria-label={t("week.dayTasks", {
            day: weekdayLabel(d.date, i18n.language),
          })}
          onDragOver={(e) => {
            e.preventDefault();
            setDropOn(d.date);
          }}
          onDragLeave={() => setDropOn((cur) => (cur === d.date ? null : cur))}
          onDrop={drop(d.date)}
          className={`flex min-h-16 flex-col gap-1 rounded-md p-1 ${dropOn === d.date ? "bg-[var(--tag-bg-neutral)]" : ""}`}
        >
          {d.events
            .filter((e) => e.allDay)
            .map((e) => (
              <span
                key={e.id}
                className="truncate rounded px-1 text-body-small-default text-[var(--content-secondary)] bg-[var(--tag-bg-neutral)]"
                title={e.title}
              >
                {e.title || t("calendar.untitled")}
              </span>
            ))}
          {(tasksByDay[d.date] ?? []).map((item) => (
            <button
              type="button"
              key={
                item.isPreview
                  ? `${item.task.id}@${item.previewOn}`
                  : item.task.id
              }
              draggable={!item.isPreview}
              onDragStart={(e) =>
                e.dataTransfer.setData("text/x-task-id", item.task.id)
              }
              onClick={() => !item.isPreview && onSelect(item.task.id)}
              title={item.task.title}
              className={`truncate rounded border px-1 text-left text-body-small-default ${
                item.task.id === selectedTaskId
                  ? "border-[var(--border-active)]"
                  : "border-[var(--border-subtle)]"
              } ${item.isPreview ? "opacity-50" : ""} ${
                item.task.dueOn === d.date
                  ? "text-[var(--content-default)] font-medium"
                  : "text-[var(--content-secondary)]"
              }`}
            >
              {item.task.estimateMinutes ? (
                <span className="mr-1 text-[var(--content-tertiary)]">
                  {formatDuration(item.task.estimateMinutes)}
                </span>
              ) : null}
              {item.task.title}
            </button>
          ))}
        </div>
      ))}

      {/* Hour grid */}
      <div className="relative" style={{ height: hours.length * HOUR_PX }}>
        {hours.map((h) => (
          <span
            key={h}
            className="absolute right-1 -translate-y-1/2 text-body-small-lighter text-[var(--content-tertiary)]"
            style={{ top: y(h * 60) }}
          >
            {String(h).padStart(2, "0")}:00
          </span>
        ))}
      </div>
      {days.map((d) => (
        <div
          key={d.date}
          className="relative border-l border-[var(--border-subtle)]"
          style={{ height: hours.length * HOUR_PX }}
        >
          {d.hours.map((h) => (
            <div
              key={h.start}
              aria-hidden
              className="absolute inset-x-0 bg-[color-mix(in_srgb,var(--content-tertiary)_8%,transparent)]"
              style={{
                top: y(toMin(h.start)),
                height: y(toMin(h.end)) - y(toMin(h.start)),
              }}
            />
          ))}
          {hours.map((h) => (
            <div
              key={h}
              aria-hidden
              className="absolute inset-x-0 border-t border-[var(--border-subtle)]"
              style={{ top: y(h * 60) }}
            />
          ))}
          {(placedByDay[d.date] ?? []).map((p) => (
            <div
              key={p.event.id}
              title={`${formatTime(p.event.start!, timeZone)} ${p.event.title}`}
              className={`absolute overflow-hidden rounded px-1 text-body-small-default ${eventBox(p.event)}`}
              style={{
                top: y(p.top),
                height: Math.max(14, y(p.bottom) - y(p.top) - 1),
                left: `${(p.lane / p.lanes) * 100}%`,
                width: `${100 / p.lanes}%`,
              }}
            >
              {p.event.title || t("calendar.untitled")}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
