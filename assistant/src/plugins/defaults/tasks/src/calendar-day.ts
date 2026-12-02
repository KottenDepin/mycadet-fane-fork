/**
 * Read today's calendar for the Tasks view: events from the primary
 * calendar of every connected Google and Outlook account, through the
 * assistant's OAuth layer (scopes already granted: Google
 * `calendar.readonly`, Microsoft `Calendars.Read`). Read-only.
 *
 * Events are not tasks: the Tasks view draws them in a separate day view,
 * never in the task lists. Until the calendar settings (T4a) exist, every
 * connected account's primary calendar is read.
 *
 * Each event is classified for the day view:
 * - blocking: busy / out of office, accepted or organised by the guardian;
 * - non-blocking (drawn lighter): marked free, or tentative;
 * - skipped: cancelled, or declined by the guardian.
 */

import type { OAuthConnection } from "../../../../oauth/connection.js";
import { resolveOAuthConnection } from "../../../../oauth/connection-resolver.js";
import { listActiveConnectionsByProvider } from "../../../../oauth/oauth-store.js";
import { addDays, zonedToEpoch } from "./dates.js";

export type CalendarProvider = "google" | "outlook";

export interface DayEvent {
  id: string;
  title: string;
  /** ISO instants; null for all-day events. */
  start: string | null;
  end: string | null;
  allDay: boolean;
  /** Busy time (solid) vs free or tentative (drawn lighter). */
  blocking: boolean;
  provider: CalendarProvider;
  account: string;
}

export interface CalendarDay {
  date: string;
  timeZone: string;
  events: DayEvent[];
  /** Accounts that were read, for "no calendar connected" messaging. */
  accounts: { provider: CalendarProvider; account: string }[];
  errors: { provider: CalendarProvider; account: string; message: string }[];
}

/** Seams for tests: which accounts exist and how to reach them. */
export interface CalendarDeps {
  listAccounts(provider: CalendarProvider): string[];
  connect(
    provider: CalendarProvider,
    account: string,
  ): Promise<Pick<OAuthConnection, "request">>;
}

const defaultDeps: CalendarDeps = {
  listAccounts: (provider) =>
    listActiveConnectionsByProvider(provider).map(
      (row) => row.accountInfo ?? row.label ?? row.id,
    ),
  connect: (provider, account) => resolveOAuthConnection(provider, { account }),
};

interface GoogleEvent {
  id: string;
  summary?: string;
  status?: string;
  transparency?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
}

interface OutlookEvent {
  id: string;
  subject?: string;
  isAllDay?: boolean;
  isCancelled?: boolean;
  showAs?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  responseStatus?: { response?: string };
}

function errorMessage(status: number, body: unknown): string {
  const detail =
    typeof body === "object" && body !== null && "error" in body
      ? JSON.stringify((body as { error: unknown }).error).slice(0, 200)
      : "";
  return `HTTP ${status}${detail ? `: ${detail}` : ""}`;
}

async function googleDay(
  conn: Pick<OAuthConnection, "request">,
  account: string,
  timeMin: string,
  timeMax: string,
): Promise<DayEvent[]> {
  const res = await conn.request({
    method: "GET",
    path: "/calendar/v3/calendars/primary/events",
    query: {
      timeMin,
      timeMax,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
    },
  });
  if (res.status >= 400) {
    throw new Error(errorMessage(res.status, res.body));
  }
  const items = ((res.body as { items?: GoogleEvent[] })?.items ??
    []) as GoogleEvent[];
  const out: DayEvent[] = [];
  for (const e of items) {
    const mine = e.attendees?.find((a) => a.self)?.responseStatus;
    if (e.status === "cancelled" || mine === "declined") {
      continue;
    }
    const allDay = !e.start?.dateTime;
    out.push({
      id: `google:${account}:${e.id}`,
      title: e.summary ?? "",
      start: e.start?.dateTime
        ? new Date(e.start.dateTime).toISOString()
        : null,
      end: e.end?.dateTime ? new Date(e.end.dateTime).toISOString() : null,
      allDay,
      blocking:
        e.transparency !== "transparent" &&
        e.status !== "tentative" &&
        mine !== "tentative" &&
        mine !== "needsAction",
      provider: "google",
      account,
    });
  }
  return out;
}

async function outlookDay(
  conn: Pick<OAuthConnection, "request">,
  account: string,
  timeMin: string,
  timeMax: string,
): Promise<DayEvent[]> {
  const res = await conn.request({
    method: "GET",
    path: "/v1.0/me/calendarView",
    query: {
      startDateTime: timeMin,
      endDateTime: timeMax,
      $select:
        "id,subject,start,end,isAllDay,isCancelled,showAs,responseStatus",
      $orderby: "start/dateTime",
      $top: "250",
    },
    headers: { Prefer: 'outlook.timezone="UTC"' },
  });
  if (res.status >= 400) {
    throw new Error(errorMessage(res.status, res.body));
  }
  const items = ((res.body as { value?: OutlookEvent[] })?.value ??
    []) as OutlookEvent[];
  const out: DayEvent[] = [];
  for (const e of items) {
    const response = e.responseStatus?.response;
    if (e.isCancelled || response === "declined") {
      continue;
    }
    // Graph returns UTC wall time without a zone when Prefer asks for UTC.
    const iso = (v?: string) =>
      v ? new Date(v.endsWith("Z") ? v : `${v}Z`).toISOString() : null;
    out.push({
      id: `outlook:${account}:${e.id}`,
      title: e.subject ?? "",
      start: e.isAllDay ? null : iso(e.start?.dateTime),
      end: e.isAllDay ? null : iso(e.end?.dateTime),
      allDay: !!e.isAllDay,
      blocking:
        (e.showAs === "busy" ||
          e.showAs === "oof" ||
          e.showAs === "workingElsewhere") &&
        response !== "tentativelyAccepted" &&
        response !== "notResponded",
      provider: "outlook",
      account,
    });
  }
  return out;
}

/** Events of local day `date` in `timeZone`, from every connected account. */
export async function readCalendarDay(
  date: string,
  timeZone: string,
  deps: CalendarDeps = defaultDeps,
): Promise<CalendarDay> {
  const timeMin = new Date(zonedToEpoch(date, "00:00", timeZone)).toISOString();
  const timeMax = new Date(
    zonedToEpoch(addDays(date, 1), "00:00", timeZone),
  ).toISOString();
  const day: CalendarDay = {
    date,
    timeZone,
    events: [],
    accounts: [],
    errors: [],
  };
  const jobs: Promise<void>[] = [];
  for (const provider of ["google", "outlook"] as const) {
    let accounts: string[] = [];
    try {
      accounts = deps.listAccounts(provider);
    } catch {
      accounts = [];
    }
    for (const account of accounts) {
      day.accounts.push({ provider, account });
      jobs.push(
        (async () => {
          try {
            const conn = await deps.connect(provider, account);
            const events =
              provider === "google"
                ? await googleDay(conn, account, timeMin, timeMax)
                : await outlookDay(conn, account, timeMin, timeMax);
            day.events.push(...events);
          } catch (err) {
            day.errors.push({
              provider,
              account,
              message: err instanceof Error ? err.message : String(err),
            });
          }
        })(),
      );
    }
  }
  await Promise.all(jobs);
  day.events.sort(
    (a, b) =>
      Number(b.allDay) - Number(a.allDay) ||
      (a.start ?? "").localeCompare(b.start ?? ""),
  );
  return day;
}
