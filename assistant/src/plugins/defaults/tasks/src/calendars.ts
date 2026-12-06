/**
 * Calendars and hours (T4a). Which calendars of the connected accounts Tasks
 * uses, the hours time blocks may take (time maps), and per project where
 * its blocks go. Read-only towards the calendars themselves: nothing here
 * writes an event (that is T4b). Design: `task-plugin-design.md`, "Settings
 * model".
 */

import { asc, eq } from "drizzle-orm";
import { z } from "zod";

import type { CalendarProvider, CalendarRef } from "./calendar-day.js";
import { newTodoId } from "./ids.js";
import {
  todoCalendars,
  todoProjects,
  todoTasks,
  todoTimeMaps,
} from "./schema.js";
import { readSetting, writeSetting } from "./settings.js";
import { todoContext } from "./store.js";
import {
  TodoInputError,
  TodoNotFoundError,
  type TodoStoreOptions,
} from "./types.js";

export type CalendarRow = typeof todoCalendars.$inferSelect;
export type TimeMapRow = typeof todoTimeMaps.$inferSelect;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const timeWindowSchema = z.object({
  /** ISO weekdays, Monday = 1 … Sunday = 7. */
  days: z.array(z.number().int().min(1).max(7)).min(1),
  start: z.string().regex(HHMM, "start must be HH:MM"),
  end: z.string().regex(HHMM, "end must be HH:MM"),
});
export type TimeWindow = z.infer<typeof timeWindowSchema>;

export interface TimeMap {
  id: string;
  name: string;
  windows: TimeWindow[];
  isDefault: boolean;
}

/** Shipped default: every day 08:00–21:00 (design, "Settings model"). */
const DEFAULT_WINDOWS: TimeWindow[] = [
  { days: [1, 2, 3, 4, 5, 6, 7], start: "08:00", end: "21:00" },
];

function toTimeMap(row: TimeMapRow): TimeMap {
  const parsed = z.array(timeWindowSchema).safeParse(JSON.parse(row.windows));
  return {
    id: row.id,
    name: row.name,
    windows: parsed.success ? parsed.data : [],
    isDefault: row.isDefault === 1,
  };
}

function checkWindows(windows: TimeWindow[]): void {
  for (const w of windows) {
    if (w.start >= w.end) {
      throw new TodoInputError(
        `Hours must end after they start (${w.start}–${w.end}).`,
      );
    }
  }
}

// ─── Time maps ────────────────────────────────────────────────────────────

/** Every time map, the default first; creates "Default hours" if none. */
export function listTimeMaps(opts: TodoStoreOptions = {}): TimeMap[] {
  const { db, clock } = todoContext(opts);
  let rows = db
    .select()
    .from(todoTimeMaps)
    .orderBy(asc(todoTimeMaps.createdAt))
    .all();
  if (!rows.length) {
    db.insert(todoTimeMaps)
      .values({
        id: newTodoId("tmp", clock.now),
        name: "Default hours",
        windows: JSON.stringify(DEFAULT_WINDOWS),
        isDefault: 1,
        createdAt: clock.now,
        updatedAt: clock.now,
      })
      .run();
    rows = db.select().from(todoTimeMaps).all();
  }
  return rows
    .map(toTimeMap)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export interface TimeMapInput {
  id?: string;
  name: string;
  windows: TimeWindow[];
  isDefault?: boolean;
}

/** Create or change a time map; `isDefault` moves the default to it. */
export function saveTimeMap(
  input: TimeMapInput,
  opts: TodoStoreOptions = {},
): TimeMap {
  const { db, clock } = todoContext(opts);
  const name = input.name.trim();
  if (!name) {
    throw new TodoInputError("Hours need a name.");
  }
  checkWindows(input.windows);
  listTimeMaps(opts); // the default exists before anything else
  return db.transaction((tx) => {
    let id = input.id;
    if (id) {
      const found = tx
        .select()
        .from(todoTimeMaps)
        .where(eq(todoTimeMaps.id, id))
        .get();
      if (!found) {
        throw new TodoNotFoundError(`No hours with id ${id}.`);
      }
      tx.update(todoTimeMaps)
        .set({
          name,
          windows: JSON.stringify(input.windows),
          updatedAt: clock.now,
        })
        .where(eq(todoTimeMaps.id, id))
        .run();
    } else {
      id = newTodoId("tmp", clock.now);
      tx.insert(todoTimeMaps)
        .values({
          id,
          name,
          windows: JSON.stringify(input.windows),
          isDefault: 0,
          createdAt: clock.now,
          updatedAt: clock.now,
        })
        .run();
    }
    if (input.isDefault) {
      tx.update(todoTimeMaps).set({ isDefault: 0 }).run();
      tx.update(todoTimeMaps)
        .set({ isDefault: 1 })
        .where(eq(todoTimeMaps.id, id))
        .run();
    }
    return toTimeMap(
      tx.select().from(todoTimeMaps).where(eq(todoTimeMaps.id, id)).get()!,
    );
  });
}

/** Remove a time map (not the default); projects and calendars using it fall back. */
export function deleteTimeMap(id: string, opts: TodoStoreOptions = {}): void {
  const { db } = todoContext(opts);
  db.transaction((tx) => {
    const row = tx
      .select()
      .from(todoTimeMaps)
      .where(eq(todoTimeMaps.id, id))
      .get();
    if (!row) {
      throw new TodoNotFoundError(`No hours with id ${id}.`);
    }
    if (row.isDefault) {
      throw new TodoInputError(
        "The default hours cannot be removed; make other hours the default first.",
      );
    }
    tx.update(todoProjects)
      .set({ timeMapId: null })
      .where(eq(todoProjects.timeMapId, id))
      .run();
    tx.update(todoCalendars)
      .set({ timeMapId: null })
      .where(eq(todoCalendars.timeMapId, id))
      .run();
    tx.delete(todoTimeMaps).where(eq(todoTimeMaps.id, id)).run();
  });
}

// ─── Linked calendars ─────────────────────────────────────────────────────

export interface LinkedCalendarInput {
  provider: CalendarProvider;
  account: string;
  externalId: string;
  name: string;
  color?: string | null;
  /** Shown in Today and counted as busy. */
  useForBusy: boolean;
  /** Time blocks may be written here (T4b). */
  useForBlocks: boolean;
  isDefaultTarget?: boolean;
  timeMapId?: string | null;
}

export function listLinkedCalendars(
  opts: TodoStoreOptions = {},
): CalendarRow[] {
  const { db } = todoContext(opts);
  return db
    .select()
    .from(todoCalendars)
    .orderBy(asc(todoCalendars.account), asc(todoCalendars.name))
    .all();
}

/** The guardian has saved a calendar choice at least once. */
export function calendarsConfigured(opts: TodoStoreOptions = {}): boolean {
  const { db } = todoContext(opts);
  return readSetting(db, "calendars_configured") === "1";
}

const refKey = (r: { provider: string; account: string; externalId: string }) =>
  `${r.provider}\u0000${r.account}\u0000${r.externalId}`;

/**
 * Replace the set of linked calendars with `entries` (the whole choice from
 * the settings page). A calendar keeps its id when it stays linked, so the
 * projects pointing at it keep their choice; projects pointing at a calendar
 * that is no longer linked fall back to the default.
 */
export function saveLinkedCalendars(
  entries: LinkedCalendarInput[],
  opts: TodoStoreOptions = {},
): CalendarRow[] {
  const { db, clock } = todoContext(opts);
  const maps = new Set(listTimeMaps(opts).map((m) => m.id));
  const kept = entries.filter((e) => e.useForBusy || e.useForBlocks);
  const defaults = kept.filter((e) => e.isDefaultTarget);
  if (defaults.length > 1) {
    throw new TodoInputError(
      "Only one calendar can be the default for blocks.",
    );
  }
  if (defaults[0] && !defaults[0].useForBlocks) {
    throw new TodoInputError(
      "The default calendar for blocks must allow time blocks.",
    );
  }
  for (const e of kept) {
    if (e.timeMapId && !maps.has(e.timeMapId)) {
      throw new TodoNotFoundError(`No hours with id ${e.timeMapId}.`);
    }
  }
  db.transaction((tx) => {
    const existing = new Map(
      tx
        .select()
        .from(todoCalendars)
        .all()
        .map((row) => [refKey(row), row]),
    );
    const keepIds = new Set<string>();
    for (const e of kept) {
      const values = {
        provider: e.provider,
        account: e.account,
        externalId: e.externalId,
        name: e.name,
        color: e.color ?? null,
        useForBusy: e.useForBusy ? 1 : 0,
        useForBlocks: e.useForBlocks ? 1 : 0,
        isDefaultTarget: e.isDefaultTarget ? 1 : 0,
        timeMapId: e.timeMapId ?? null,
        updatedAt: clock.now,
      };
      const found = existing.get(refKey(e));
      if (found) {
        keepIds.add(found.id);
        tx.update(todoCalendars)
          .set(values)
          .where(eq(todoCalendars.id, found.id))
          .run();
      } else {
        const id = newTodoId("cal", clock.now);
        keepIds.add(id);
        tx.insert(todoCalendars)
          .values({ ...values, id, createdAt: clock.now })
          .run();
      }
    }
    for (const row of existing.values()) {
      if (keepIds.has(row.id)) {
        continue;
      }
      tx.update(todoProjects)
        .set({ targetCalendarId: null })
        .where(eq(todoProjects.targetCalendarId, row.id))
        .run();
      tx.delete(todoCalendars).where(eq(todoCalendars.id, row.id)).run();
    }
    // A project whose calendar no longer takes blocks falls back too.
    for (const row of tx.select().from(todoCalendars).all()) {
      if (!row.useForBlocks) {
        tx.update(todoProjects)
          .set({ targetCalendarId: null })
          .where(eq(todoProjects.targetCalendarId, row.id))
          .run();
      }
    }
    writeSetting(tx, "calendars_configured", "1");
  });
  return listLinkedCalendars(opts);
}

/**
 * The calendars Today reads: the chosen ones once the guardian saved a
 * choice, else undefined (every account's primary calendar).
 */
export function todayCalendarRefs(
  opts: TodoStoreOptions = {},
): CalendarRef[] | undefined {
  if (!calendarsConfigured(opts)) {
    return undefined;
  }
  return listLinkedCalendars(opts)
    .filter((c) => c.useForBusy)
    .map((c) => ({
      provider: c.provider,
      account: c.account,
      externalId: c.externalId,
    }));
}

// ─── Per project ──────────────────────────────────────────────────────────

export interface ProjectTimeboxInput {
  /** A linked calendar that allows blocks; null clears (use the default). */
  targetCalendarId?: string | null;
  /** Time map id; null clears (calendar's hours, then the default). */
  timeMapId?: string | null;
  blockShowAs?: "busy" | "free";
}

export function setProjectTimebox(
  projectId: string,
  input: ProjectTimeboxInput,
  opts: TodoStoreOptions = {},
): void {
  const { db, clock } = todoContext(opts);
  const project = db
    .select()
    .from(todoProjects)
    .where(eq(todoProjects.id, projectId))
    .get();
  if (!project) {
    throw new TodoNotFoundError(`No project with id ${projectId}.`);
  }
  if (input.targetCalendarId) {
    const cal = db
      .select()
      .from(todoCalendars)
      .where(eq(todoCalendars.id, input.targetCalendarId))
      .get();
    if (!cal?.useForBlocks) {
      throw new TodoInputError(
        "Time blocks can only go to a linked calendar that allows them.",
      );
    }
  }
  if (input.timeMapId) {
    const map = db
      .select()
      .from(todoTimeMaps)
      .where(eq(todoTimeMaps.id, input.timeMapId))
      .get();
    if (!map) {
      throw new TodoNotFoundError(`No hours with id ${input.timeMapId}.`);
    }
  }
  db.update(todoProjects)
    .set({
      ...(input.targetCalendarId !== undefined
        ? { targetCalendarId: input.targetCalendarId }
        : {}),
      ...(input.timeMapId !== undefined ? { timeMapId: input.timeMapId } : {}),
      ...(input.blockShowAs ? { blockShowAs: input.blockShowAs } : {}),
      updatedAt: clock.now,
    })
    .where(eq(todoProjects.id, projectId))
    .run();
}

// ─── Resolution (what the planner reads) ──────────────────────────────────

export interface ResolvedTimebox {
  project: { id: string; name: string; isInbox: boolean };
  /** Where blocks go, and why; null when nothing is chosen yet. */
  calendar:
    | (Pick<
        CalendarRow,
        "id" | "provider" | "account" | "externalId" | "name"
      > & {
        source: "project" | "default";
      })
    | null;
  hours: TimeMap & { source: "project" | "calendar" | "default" };
  showAs: "busy" | "free";
  /** Calendars whose events count as busy time. */
  busyCalendars: Pick<CalendarRow, "id" | "provider" | "account" | "name">[];
}

/**
 * The calendar, hours and busy calendars that apply to a project or to a
 * task's project: the project's calendar, else the default calendar for
 * blocks; the project's hours, else its calendar's hours, else the default.
 */
export function resolveTimebox(
  ref: { projectId?: string; taskId?: string },
  opts: TodoStoreOptions = {},
): ResolvedTimebox {
  const { db } = todoContext(opts);
  let projectId = ref.projectId;
  if (ref.taskId) {
    const task = db
      .select()
      .from(todoTasks)
      .where(eq(todoTasks.id, ref.taskId))
      .get();
    if (!task) {
      throw new TodoNotFoundError(`No task with id ${ref.taskId}.`);
    }
    projectId = task.projectId;
  }
  const project = projectId
    ? db.select().from(todoProjects).where(eq(todoProjects.id, projectId)).get()
    : undefined;
  if (!project) {
    throw new TodoNotFoundError(
      projectId
        ? `No project with id ${projectId}.`
        : "Give a project or task.",
    );
  }
  const calendars = listLinkedCalendars(opts);
  const maps = listTimeMaps(opts);
  const own = calendars.find(
    (c) => c.id === project.targetCalendarId && c.useForBlocks,
  );
  const fallback = calendars.find((c) => c.isDefaultTarget && c.useForBlocks);
  const target = own ?? fallback;
  const pick = (c: CalendarRow) => ({
    id: c.id,
    provider: c.provider,
    account: c.account,
    externalId: c.externalId,
    name: c.name,
  });
  const byId = (id: string | null | undefined) =>
    id ? maps.find((m) => m.id === id) : undefined;
  const projectHours = byId(project.timeMapId);
  const calendarHours = byId(target?.timeMapId);
  const defaultHours = maps.find((m) => m.isDefault) ?? maps[0]!;
  return {
    project: {
      id: project.id,
      name: project.isInbox ? "No project" : project.name,
      isInbox: project.isInbox === 1,
    },
    calendar: target
      ? { ...pick(target), source: own ? "project" : "default" }
      : null,
    hours: projectHours
      ? { ...projectHours, source: "project" }
      : calendarHours
        ? { ...calendarHours, source: "calendar" }
        : { ...defaultHours, source: "default" },
    showAs: project.blockShowAs === "free" ? "free" : "busy",
    busyCalendars: calendars
      .filter((c) => c.useForBusy)
      .map((c) => ({
        id: c.id,
        provider: c.provider,
        account: c.account,
        name: c.name,
      })),
  };
}
