import { CalendarOff } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useTranslation } from "@/i18n";
import { Notice } from "@mycadet/design-library/components/notice";
import { Skeleton } from "@mycadet/design-library/components/skeleton";

import type { CalendarDay, CalendarEvent } from "@/domains/tasks/types";

const HOUR_PX = 44;
const DEFAULT_FIRST_HOUR = 8;
const DEFAULT_LAST_HOUR = 19;

/** Minutes since local midnight of `iso` in `timeZone`. */
export function minutesInZone(iso: string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

function localDate(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(ms));
}

export interface PlacedEvent {
  event: CalendarEvent;
  /** Minutes since local midnight, clamped to the day. */
  top: number;
  bottom: number;
  lane: number;
  lanes: number;
}

/**
 * Place timed events on the day: clamp to the day (events across midnight),
 * then split overlapping clusters into side-by-side lanes.
 */
export function placeEvents(
  events: CalendarEvent[],
  day: string,
  timeZone: string,
): PlacedEvent[] {
  const timed = events
    .filter((e) => !e.allDay && e.start && e.end)
    .map((event) => {
      const startDay = localDate(Date.parse(event.start!), timeZone);
      const endDay = localDate(Date.parse(event.end!), timeZone);
      const top = startDay < day ? 0 : minutesInZone(event.start!, timeZone);
      let bottom = endDay > day ? 24 * 60 : minutesInZone(event.end!, timeZone);
      bottom = Math.max(bottom, top + 15);
      return { event, top, bottom, lane: 0, lanes: 1 };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);

  let cluster: PlacedEvent[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((p) => p.lane + 1));
    for (const p of cluster) {
      p.lanes = lanes;
    }
    cluster = [];
  };
  for (const placed of timed) {
    if (placed.top >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    const laneEnds = new Map<number, number>();
    for (const p of cluster) {
      laneEnds.set(p.lane, Math.max(laneEnds.get(p.lane) ?? 0, p.bottom));
    }
    let lane = 0;
    while ((laneEnds.get(lane) ?? -1) > placed.top) {
      lane++;
    }
    placed.lane = lane;
    cluster.push(placed);
    clusterEnd = Math.max(clusterEnd, placed.bottom);
  }
  flush();
  return timed;
}

export function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export interface CalendarDayViewProps {
  day: CalendarDay | undefined;
  isLoading: boolean;
  isError: boolean;
  /** Epoch ms used for the current-time line (injectable for tests). */
  now?: number;
}

/**
 * Today's calendar beside the task list: read-only events from the
 * connected calendars. Busy events are solid; free or tentative ones are
 * lighter. Events are not tasks and never appear in the task lists.
 */
export function CalendarDayView({
  day,
  isLoading,
  isError,
  now: nowProp,
}: CalendarDayViewProps) {
  const { t } = useTranslation("tasks");
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const now = nowProp ?? tick;
  const placed = useMemo(
    () => (day ? placeEvents(day.events, day.date, day.timeZone) : []),
    [day],
  );

  if (isLoading) {
    return <Skeleton className="h-64 w-full" />;
  }
  if (isError || !day) {
    return <Notice tone="error">{t("calendar.loadError")}</Notice>;
  }
  if (day.accounts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-[var(--border-default)] p-4 text-center">
        <CalendarOff
          className="size-5 text-[var(--content-tertiary)]"
          aria-hidden
        />
        <p className="text-body-small-default text-[var(--content-tertiary)]">
          {t("calendar.notConnected")}
        </p>
      </div>
    );
  }

  const allDay = day.events.filter((e) => e.allDay);
  const nowMinutes =
    localDate(now, day.timeZone) === day.date
      ? minutesInZone(new Date(now).toISOString(), day.timeZone)
      : null;
  const firstHour = Math.min(
    DEFAULT_FIRST_HOUR,
    ...placed.map((p) => Math.floor(p.top / 60)),
    ...(nowMinutes !== null ? [Math.floor(nowMinutes / 60)] : []),
  );
  const lastHour = Math.max(
    DEFAULT_LAST_HOUR,
    ...placed.map((p) => Math.ceil(p.bottom / 60)),
    ...(nowMinutes !== null ? [Math.ceil(nowMinutes / 60)] : []),
  );
  const hours = Array.from(
    { length: lastHour - firstHour },
    (_, i) => firstHour + i,
  );
  const y = (minutes: number) => ((minutes - firstHour * 60) / 60) * HOUR_PX;

  return (
    <section
      aria-label={t("calendar.title")}
      className="flex flex-col gap-2"
      data-testid="calendar-day-view"
    >
      <h2 className="text-label-small-default text-[var(--content-secondary)]">
        {t("calendar.title")}
      </h2>
      {day.errors.length > 0 ? (
        <Notice tone="warning">
          {t("calendar.partialError", {
            accounts: day.errors.map((e) => e.account).join(", "),
          })}
        </Notice>
      ) : null}
      {allDay.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {allDay.map((event) => (
            <li
              key={event.id}
              className={eventClass(event)}
              title={event.account}
            >
              <span className="truncate">
                {event.title || t("calendar.untitled")}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {placed.length === 0 && allDay.length === 0 ? (
        <p className="text-body-small-default text-[var(--content-tertiary)]">
          {t("calendar.empty")}
        </p>
      ) : null}
      <div className="relative" style={{ height: hours.length * HOUR_PX }}>
        {hours.map((hour) => (
          <div
            key={hour}
            className="absolute inset-x-0 flex border-t border-[var(--border-default)]"
            style={{ top: y(hour * 60) }}
          >
            <span className="w-10 shrink-0 -translate-y-2 bg-[var(--background)] pr-1 text-right text-label-small-default text-[var(--content-tertiary)]">
              {String(hour).padStart(2, "0")}
            </span>
          </div>
        ))}
        {placed.map(({ event, top, bottom, lane, lanes }) => (
          <div
            key={event.id}
            className={`absolute overflow-hidden ${eventClass(event)}`}
            style={{
              top: y(top),
              height: Math.max(((bottom - top) / 60) * HOUR_PX - 2, 16),
              left: `calc(2.75rem + (100% - 2.75rem) * ${lane / lanes})`,
              width: `calc((100% - 2.75rem) / ${lanes} - 2px)`,
            }}
            title={`${event.title} · ${formatTime(event.start!, day.timeZone)}–${formatTime(event.end!, day.timeZone)} · ${event.account}`}
          >
            <span className="block truncate">
              {event.title || t("calendar.untitled")}
            </span>
            {bottom - top >= 45 ? (
              <span className="block truncate opacity-80">
                {formatTime(event.start!, day.timeZone)}–
                {formatTime(event.end!, day.timeZone)}
              </span>
            ) : null}
          </div>
        ))}
        {nowMinutes !== null ? (
          <div
            aria-hidden
            data-testid="calendar-now-line"
            className="absolute right-0 left-10 border-t-2 border-[var(--system-negative-strong)]"
            style={{ top: y(nowMinutes) }}
          />
        ) : null}
      </div>
    </section>
  );
}

function eventClass(event: CalendarEvent): string {
  const base = "rounded-md px-2 py-0.5 text-label-small-default";
  return event.blocking
    ? `${base} border-l-4 border-[var(--accent-purple-strong)] bg-[var(--accent-purple-weak)] text-[var(--content-default)]`
    : `${base} border border-dashed border-[var(--border-default)] bg-[var(--surface-hover)] text-[var(--content-tertiary)]`;
}
