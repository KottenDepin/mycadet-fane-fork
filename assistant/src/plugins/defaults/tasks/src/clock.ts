/**
 * Resolve the task clock: now, the guardian's timezone and the hour the task
 * day starts.
 *
 * The timezone comes from the same config the agent loop uses for temporal
 * grounding (`ui.userTimezone`, then `ui.detectedTimezone`, then the host),
 * so "today" is the same in chat, in the Tasks view and in the widget, even
 * outside a turn. The day-start hour is a Tasks setting (`todo_settings`),
 * 04:00 by default.
 */

import { getConfigReadOnly } from "../../../../config/loader.js";
import { resolveTurnTimezoneContext } from "../../../../daemon/date-context.js";
import { getDb } from "../../../../persistence/db-connection.js";
import { taskDayAt } from "./dates.js";
import { readSetting } from "./settings.js";
import type { TodoClock, TodoStoreOptions } from "./types.js";

export const DEFAULT_DAY_START_HOUR = 4;

function configuredTimeZone(): string {
  try {
    const config = getConfigReadOnly();
    return resolveTurnTimezoneContext({
      configuredUserTimeZone: config.ui?.userTimezone ?? null,
      detectedTimezone: config.ui?.detectedTimezone ?? null,
    }).effectiveTimezone;
  } catch {
    return resolveTurnTimezoneContext({}).effectiveTimezone;
  }
}

export function resolveTodoClock(opts: TodoStoreOptions = {}): TodoClock {
  const now = opts.clock?.now ?? Date.now();
  const timeZone = opts.clock?.timeZone ?? configuredTimeZone();
  let dayStartHour = opts.clock?.dayStartHour;
  if (dayStartHour === undefined) {
    const stored = readSetting(opts.db ?? getDb(), "day_start_hour");
    const parsed = stored === null ? NaN : Number(stored);
    dayStartHour =
      Number.isInteger(parsed) && parsed >= 0 && parsed <= 12
        ? parsed
        : DEFAULT_DAY_START_HOUR;
  }
  return {
    now,
    timeZone,
    dayStartHour,
    today: opts.clock?.today ?? taskDayAt(now, timeZone, dayStartHour),
  };
}
