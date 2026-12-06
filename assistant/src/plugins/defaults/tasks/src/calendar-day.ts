/**
 * The one place Tasks talks to Google Calendar and Outlook (through the
 * assistant's OAuth layer; scopes already granted: Google
 * `calendar.readonly`, Microsoft `Calendars.Read`). Read-only. Moving to
 * Google's Calendar MCP server later only touches this file.
 *
 * - `discoverCalendars`: every calendar of every connected account, for the
 *   Calendars & hours settings.
 * - `readCalendarDay`: today's events for the Tasks view, from the calendars
 *   the guardian chose ("show in Today and count as busy"), or the primary
 *   calendar of each account until they choose.
 *
 * Events are not tasks: the Tasks view draws them in a separate day view,
 * never in the task lists. Each account is reached through its own
 * connection, never the provider default.
 *
 * Each event is classified for the day view:
 * - blocking: busy / out of office, accepted or organised by the guardian;
 * - non-blocking (drawn lighter): marked free, or tentative;
 * - skipped: cancelled, or declined by the guardian.
 */

import { z } from "zod";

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
  /** All-day events: first day and the day after the last (exclusive). */
  startDate?: string | null;
  endDate?: string | null;
  /** Busy time (solid) vs free or tentative (drawn lighter). */
  blocking: boolean;
  provider: CalendarProvider;
  account: string;
}

/** A calendar as the provider lists it. */
export interface AvailableCalendar {
  provider: CalendarProvider;
  account: string;
  externalId: string;
  name: string;
  color: string | null;
  primary: boolean;
  /** The guardian can write events there (needed for time blocks). */
  canWrite: boolean;
}

/** Which calendar to read: `primary` is each provider's main calendar. */
export interface CalendarRef {
  provider: CalendarProvider;
  account: string;
  externalId: string;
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

// Provider replies are checked field by field: an event that does not have
// the expected shape is skipped rather than breaking the whole day.
const googleTime = z
  .object({ dateTime: z.string().nullish(), date: z.string().nullish() })
  .nullish();
const googleEventSchema = z.object({
  id: z.string(),
  summary: z.string().nullish(),
  status: z.string().nullish(),
  transparency: z.string().nullish(),
  start: googleTime,
  end: googleTime,
  attendees: z
    .array(
      z.object({
        self: z.boolean().nullish(),
        responseStatus: z.string().nullish(),
      }),
    )
    .nullish(),
});
const googleListSchema = z.object({ items: z.array(z.unknown()).nullish() });

const outlookTime = z.object({ dateTime: z.string().nullish() }).nullish();
const outlookEventSchema = z.object({
  id: z.string(),
  subject: z.string().nullish(),
  isAllDay: z.boolean().nullish(),
  isCancelled: z.boolean().nullish(),
  showAs: z.string().nullish(),
  start: outlookTime,
  end: outlookTime,
  responseStatus: z.object({ response: z.string().nullish() }).nullish(),
});
const outlookListSchema = z.object({ value: z.array(z.unknown()).nullish() });

/** The entries of `raw` that match `schema`; the others are skipped. */
function validEvents<T>(
  raw: unknown[] | null | undefined,
  schema: z.ZodType<T>,
): T[] {
  const out: T[] = [];
  for (const entry of raw ?? []) {
    const parsed = schema.safeParse(entry);
    if (parsed.success) {
      out.push(parsed.data);
    }
  }
  return out;
}

function errorMessage(status: number, body: unknown): string {
  const detail =
    typeof body === "object" && body !== null && "error" in body
      ? JSON.stringify(body.error).slice(0, 200)
      : "";
  return `HTTP ${status}${detail ? `: ${detail}` : ""}`;
}

async function googleDay(
  conn: Pick<OAuthConnection, "request">,
  account: string,
  timeMin: string,
  timeMax: string,
  calendarId = "primary",
): Promise<DayEvent[]> {
  const res = await conn.request({
    method: "GET",
    path: `/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    query: {
      timeMin,
      timeMax,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "2500",
    },
  });
  if (res.status >= 400) {
    throw new Error(errorMessage(res.status, res.body));
  }
  const items = validEvents(
    googleListSchema.safeParse(res.body).data?.items,
    googleEventSchema,
  );
  const out: DayEvent[] = [];
  for (const e of items) {
    const mine = e.attendees?.find((a) => a.self)?.responseStatus;
    if (e.status === "cancelled" || mine === "declined") {
      continue;
    }
    const allDay = !e.start?.dateTime;
    out.push({
      id: `google:${account}:${calendarId}:${e.id}`,
      title: e.summary ?? "",
      start: e.start?.dateTime
        ? new Date(e.start.dateTime).toISOString()
        : null,
      end: e.end?.dateTime ? new Date(e.end.dateTime).toISOString() : null,
      allDay,
      startDate: allDay ? (e.start?.date ?? null) : null,
      endDate: allDay ? (e.end?.date ?? null) : null,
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
  calendarId = "primary",
): Promise<DayEvent[]> {
  const res = await conn.request({
    method: "GET",
    path:
      calendarId === "primary"
        ? "/v1.0/me/calendarView"
        : `/v1.0/me/calendars/${encodeURIComponent(calendarId)}/calendarView`,
    query: {
      startDateTime: timeMin,
      endDateTime: timeMax,
      $select:
        "id,subject,start,end,isAllDay,isCancelled,showAs,responseStatus",
      $orderby: "start/dateTime",
      $top: "1000",
    },
    headers: { Prefer: 'outlook.timezone="UTC"' },
  });
  if (res.status >= 400) {
    throw new Error(errorMessage(res.status, res.body));
  }
  const items = validEvents(
    outlookListSchema.safeParse(res.body).data?.value,
    outlookEventSchema,
  );
  const out: DayEvent[] = [];
  for (const e of items) {
    const response = e.responseStatus?.response;
    if (e.isCancelled || response === "declined") {
      continue;
    }
    // Graph returns UTC wall time without a zone when Prefer asks for UTC.
    const iso = (v?: string | null) =>
      v ? new Date(v.endsWith("Z") ? v : `${v}Z`).toISOString() : null;
    out.push({
      id: `outlook:${account}:${calendarId}:${e.id}`,
      title: e.subject ?? "",
      start: e.isAllDay ? null : iso(e.start?.dateTime),
      end: e.isAllDay ? null : iso(e.end?.dateTime),
      allDay: !!e.isAllDay,
      startDate: e.isAllDay ? (e.start?.dateTime?.slice(0, 10) ?? null) : null,
      endDate: e.isAllDay ? (e.end?.dateTime?.slice(0, 10) ?? null) : null,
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

/** Every connected account, per provider (an unreadable list counts as none). */
function connectedAccounts(
  deps: CalendarDeps,
): { provider: CalendarProvider; account: string }[] {
  const out: { provider: CalendarProvider; account: string }[] = [];
  for (const provider of ["google", "outlook"] as const) {
    try {
      for (const account of deps.listAccounts(provider)) {
        out.push({ provider, account });
      }
    } catch {
      // No connection store for this provider: nothing to read.
    }
  }
  return out;
}

/**
 * Events of local day `date` in `timeZone`. `calendars` names the calendars
 * to read; without it, the primary calendar of every connected account.
 * A chosen calendar whose account is no longer connected is skipped.
 */
export async function readCalendarDay(
  date: string,
  timeZone: string,
  deps: CalendarDeps = defaultDeps,
  calendars?: CalendarRef[],
): Promise<CalendarDay> {
  const range = await readCalendarRange(date, 1, timeZone, deps, calendars);
  return {
    date,
    timeZone,
    events: range.events,
    accounts: range.accounts,
    errors: range.errors,
  };
}

export interface CalendarRange {
  from: string;
  days: number;
  timeZone: string;
  events: DayEvent[];
  accounts: CalendarDay["accounts"];
  errors: CalendarDay["errors"];
}

/** Events of `days` local days from `from` (same rules as `readCalendarDay`). */
export async function readCalendarRange(
  from: string,
  days: number,
  timeZone: string,
  deps: CalendarDeps = defaultDeps,
  calendars?: CalendarRef[],
): Promise<CalendarRange> {
  const timeMin = new Date(zonedToEpoch(from, "00:00", timeZone)).toISOString();
  const timeMax = new Date(
    zonedToEpoch(addDays(from, days), "00:00", timeZone),
  ).toISOString();
  const accounts = connectedAccounts(deps);
  const day: CalendarRange = {
    from,
    days,
    timeZone,
    events: [],
    accounts,
    errors: [],
  };
  const isConnected = (ref: CalendarRef) =>
    accounts.some(
      (a) => a.provider === ref.provider && a.account === ref.account,
    );
  const refs: CalendarRef[] = calendars
    ? calendars.filter(isConnected)
    : accounts.map((a) => ({ ...a, externalId: "primary" }));
  // One connection per account, shared by its calendars.
  const connections = new Map<
    string,
    Promise<Pick<OAuthConnection, "request">>
  >();
  const connectionFor = (ref: CalendarRef) => {
    const key = `${ref.provider}:${ref.account}`;
    let conn = connections.get(key);
    if (!conn) {
      conn = deps.connect(ref.provider, ref.account);
      connections.set(key, conn);
    }
    return conn;
  };
  await Promise.all(
    refs.map(async (ref) => {
      try {
        const conn = await connectionFor(ref);
        const events =
          ref.provider === "google"
            ? await googleDay(
                conn,
                ref.account,
                timeMin,
                timeMax,
                ref.externalId,
              )
            : await outlookDay(
                conn,
                ref.account,
                timeMin,
                timeMax,
                ref.externalId,
              );
        day.events.push(...events);
      } catch (err) {
        if (
          !day.errors.some(
            (e) => e.provider === ref.provider && e.account === ref.account,
          )
        ) {
          day.errors.push({
            provider: ref.provider,
            account: ref.account,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }),
  );
  day.events.sort(
    (a, b) =>
      Number(b.allDay) - Number(a.allDay) ||
      (a.start ?? "").localeCompare(b.start ?? ""),
  );
  return day;
}

const googleCalendarSchema = z.object({
  id: z.string(),
  summary: z.string().nullish(),
  summaryOverride: z.string().nullish(),
  backgroundColor: z.string().nullish(),
  primary: z.boolean().nullish(),
  accessRole: z.string().nullish(),
});
const outlookCalendarSchema = z.object({
  id: z.string(),
  name: z.string().nullish(),
  hexColor: z.string().nullish(),
  canEdit: z.boolean().nullish(),
  isDefaultCalendar: z.boolean().nullish(),
});

async function googleCalendars(
  conn: Pick<OAuthConnection, "request">,
  account: string,
): Promise<AvailableCalendar[]> {
  const res = await conn.request({
    method: "GET",
    path: "/calendar/v3/users/me/calendarList",
    query: { maxResults: "250" },
  });
  if (res.status >= 400) {
    throw new Error(errorMessage(res.status, res.body));
  }
  return validEvents(
    googleListSchema.safeParse(res.body).data?.items,
    googleCalendarSchema,
  ).map((c) => ({
    provider: "google",
    account,
    // The primary calendar is read as "primary", like before T4a.
    externalId: c.primary ? "primary" : c.id,
    name: c.summaryOverride ?? c.summary ?? c.id,
    color: c.backgroundColor ?? null,
    primary: !!c.primary,
    canWrite: c.accessRole === "owner" || c.accessRole === "writer",
  }));
}

async function outlookCalendars(
  conn: Pick<OAuthConnection, "request">,
  account: string,
): Promise<AvailableCalendar[]> {
  const res = await conn.request({
    method: "GET",
    path: "/v1.0/me/calendars",
    query: { $select: "id,name,hexColor,canEdit,isDefaultCalendar" },
  });
  if (res.status >= 400) {
    throw new Error(errorMessage(res.status, res.body));
  }
  return validEvents(
    outlookListSchema.safeParse(res.body).data?.value,
    outlookCalendarSchema,
  ).map((c) => ({
    provider: "outlook",
    account,
    externalId: c.isDefaultCalendar ? "primary" : c.id,
    name: c.name ?? c.id,
    color: c.hexColor || null,
    primary: !!c.isDefaultCalendar,
    canWrite: !!c.canEdit,
  }));
}

/** Every calendar of every connected Google and Outlook account. */
export async function discoverCalendars(
  deps: CalendarDeps = defaultDeps,
): Promise<{
  calendars: AvailableCalendar[];
  accounts: { provider: CalendarProvider; account: string }[];
  errors: CalendarDay["errors"];
}> {
  const accounts = connectedAccounts(deps);
  const calendars: AvailableCalendar[] = [];
  const errors: CalendarDay["errors"] = [];
  await Promise.all(
    accounts.map(async ({ provider, account }) => {
      try {
        const conn = await deps.connect(provider, account);
        calendars.push(
          ...(provider === "google"
            ? await googleCalendars(conn, account)
            : await outlookCalendars(conn, account)),
        );
      } catch (err) {
        errors.push({
          provider,
          account,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }),
  );
  calendars.sort(
    (a, b) =>
      a.account.localeCompare(b.account) ||
      Number(b.primary) - Number(a.primary) ||
      a.name.localeCompare(b.name),
  );
  return { calendars, accounts, errors };
}
