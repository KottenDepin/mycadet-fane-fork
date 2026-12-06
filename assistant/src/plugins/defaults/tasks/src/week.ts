/**
 * The days ahead as Next 7 days draws them: each day's events, its hours
 * (from the default time map) and how much of them is free after the busy
 * events. Task time is added by the page, which already has the tasks.
 */

import type { DayEvent } from "./calendar-day.js";
import type { TimeMap } from "./calendars.js";
import { addDays, weekdayOf, zonedToEpoch } from "./dates.js";

export interface WeekDay {
  date: string;
  /** Events that touch this day (timed or all-day). */
  events: DayEvent[];
  /** The hours of the day when time blocks may go, local "HH:MM". */
  hours: { start: string; end: string }[];
  /** Minutes inside those hours. */
  workMinutes: number;
  /** Minutes of those hours taken by busy events. */
  busyMinutes: number;
  freeMinutes: number;
  /** Timed events of the day (meetings), busy or not. */
  meetings: number;
}

const MINUTE = 60_000;

/** Total length of the union of intervals `[start, end)` in ms. */
function unionLength(intervals: [number, number][]): number {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let current: [number, number] | null = null;
  for (const [s, e] of sorted) {
    if (!current || s > current[1]) {
      if (current) {
        total += current[1] - current[0];
      }
      current = [s, e];
    } else {
      current[1] = Math.max(current[1], e);
    }
  }
  return total + (current ? current[1] - current[0] : 0);
}

export function buildWeek(
  from: string,
  days: number,
  timeZone: string,
  events: DayEvent[],
  hours: TimeMap,
): WeekDay[] {
  const out: WeekDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const dayStart = zonedToEpoch(date, "00:00", timeZone);
    const dayEnd = zonedToEpoch(addDays(date, 1), "00:00", timeZone);
    const iso = weekdayOf(date) || 7; // Monday = 1 … Sunday = 7
    const windows = hours.windows
      .filter((w) => w.days.includes(iso))
      .map((w) => ({ start: w.start, end: w.end }));
    const spans = windows.map((w): [number, number] => [
      zonedToEpoch(date, w.start, timeZone),
      zonedToEpoch(date, w.end, timeZone),
    ]);
    const dayEvents = events.filter((e) => {
      if (e.allDay) {
        const start = e.startDate ?? null;
        const end = e.endDate ?? (start ? addDays(start, 1) : null);
        return start !== null && end !== null && start <= date && date < end;
      }
      if (!e.start || !e.end) {
        return false;
      }
      return Date.parse(e.start) < dayEnd && Date.parse(e.end) > dayStart;
    });
    const timed = dayEvents.filter((e) => !e.allDay);
    // Busy time inside the hours: each busy event clipped to each window.
    const busy: [number, number][] = [];
    for (const e of timed) {
      if (!e.blocking) {
        continue;
      }
      const s = Date.parse(e.start!);
      const en = Date.parse(e.end!);
      for (const [ws, we] of spans) {
        const a = Math.max(s, ws);
        const b = Math.min(en, we);
        if (b > a) {
          busy.push([a, b]);
        }
      }
    }
    const workMinutes = Math.round(unionLength(spans) / MINUTE);
    const busyMinutes = Math.round(unionLength(busy) / MINUTE);
    out.push({
      date,
      events: dayEvents,
      hours: windows,
      workMinutes,
      busyMinutes,
      freeMinutes: Math.max(0, workMinutes - busyMinutes),
      meetings: timed.length,
    });
  }
  return out;
}
