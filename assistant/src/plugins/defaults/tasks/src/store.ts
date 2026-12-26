/**
 * The guardian task store. Every read and write of the `todo_*` tables goes
 * through this module, shared by the `todo_*` chat tools and the Tasks REST
 * routes. Design: `docs/plans/task-plugin-design.md` §3–§4.
 *
 * Writers take a {@link TodoActor} (who and from where) and record a
 * `todo_events` row per change. They do not broadcast: callers publish
 * `tasks_changed` once per request (see `notify.ts`), so a batch is one
 * client refetch rather than one per row.
 */

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { resolveTodoClock } from "./clock.js";
import {
  addDays,
  daysBetween,
  isValidTime,
  localTimeAt,
  resolveDateInput,
  zonedToEpoch,
} from "./dates.js";
import { getTasksDb, type TasksDb } from "./db.js";
import { newTodoId } from "./ids.js";
import {
  bareMessageId,
  MAIL_LINK_KNOWN,
  MAIL_LINK_REFILED,
  mailLinkAs,
} from "./mail-links.js";
import {
  firstOccurrenceFrom,
  nextOccurrence,
  type ParsedRrule,
  parseRrule,
  RruleError,
  serializeRrule,
} from "./rrule.js";
import {
  todoBoardColumns,
  todoEvents,
  todoLabels,
  todoPriorityLevels,
  todoProjects,
  todoSeries,
  todoTaskLabels,
  todoTaskLinks,
  todoTasks,
  todoTimeBlocks,
} from "./schema.js";
import { readSetting, writeSetting } from "./settings.js";
import { keyBetween, keysAfter } from "./sort-key.js";
import {
  isOneOf,
  isOpenStatus,
  LINK_KINDS,
  type LinkRow,
  type PriorityLevelRow,
  type ProjectRow,
  type SeriesRow,
  TASK_STATUSES,
  type TaskRow,
  type TaskStatus,
  type TodoActor,
  type TodoClock,
  TodoInputError,
  TodoNotFoundError,
  type TodoStoreOptions,
} from "./types.js";

// ─── Context ──────────────────────────────────────────────────────────────

interface Ctx {
  db: TasksDb;
  clock: TodoClock;
}

function ctxOf(opts: TodoStoreOptions = {}): Ctx {
  const db = opts.db ?? getTasksDb();
  ensureSeeded(db, opts.clock?.now ?? Date.now());
  return { db, clock: resolveTodoClock({ ...opts, db }) };
}

export function todoContext(opts: TodoStoreOptions = {}): Ctx {
  return ctxOf(opts);
}

// ─── Seeding ──────────────────────────────────────────────────────────────

/**
 * The scale a new store starts with, highest first (SkedPal-style relative
 * priority). Only seeded once: an existing store keeps the scale it has, and
 * the guardian can change it with `todo_priority_scale`.
 */
export const DEFAULT_PRIORITY_LEVELS = [
  { key: "asap", name: "ASAP", color: "#E5484D" },
  { key: "next", name: "NEXT", color: "#F5A524" },
  { key: "norm", name: "NORM", color: "#8B8D98" },
] as const;

/**
 * Create the Inbox project and the default priority scale the first time the
 * store is used. Lazy so databases that never touch Tasks carry no rows.
 */
export function ensureSeeded(db: TasksDb, now: number): void {
  if (readSetting(db, "seeded") === "1") {
    return;
  }
  db.transaction((tx) => {
    const inbox = tx
      .select()
      .from(todoProjects)
      .where(eq(todoProjects.isInbox, 1))
      .get();
    if (!inbox) {
      tx.insert(todoProjects)
        .values({
          id: newTodoId("prj", now),
          name: "Inbox",
          boardMode: "status",
          sortKey: keyBetween(null, null),
          isInbox: 1,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }
    const levels = tx.select().from(todoPriorityLevels).all();
    if (levels.length === 0) {
      DEFAULT_PRIORITY_LEVELS.forEach((level, rank) => {
        tx.insert(todoPriorityLevels)
          .values({
            id: newTodoId("prl", now),
            key: level.key,
            name: level.name,
            rank,
            color: level.color,
            isDefault: 0,
            createdAt: now,
            updatedAt: now,
          })
          .run();
      });
    }
    writeSetting(tx, "seeded", "1");
  });
}

// ─── History ──────────────────────────────────────────────────────────────

function recordEvent(
  ctx: Ctx,
  actor: TodoActor,
  kind: string,
  ids: { taskId?: string | null; seriesId?: string | null },
  data?: Record<string, unknown>,
): void {
  ctx.db
    .insert(todoEvents)
    .values({
      id: newTodoId("tev", ctx.clock.now),
      taskId: ids.taskId ?? null,
      seriesId: ids.seriesId ?? null,
      kind,
      actor: actor.kind,
      conversationId: actor.conversationId ?? null,
      data: data
        ? JSON.stringify({ source: actor.source, ...data })
        : JSON.stringify({ source: actor.source }),
      createdAt: ctx.clock.now,
    })
    .run();
}

export function listTaskEvents(
  taskId: string,
  limit: number,
  opts: TodoStoreOptions = {},
) {
  const { db } = ctxOf(opts);
  return db
    .select()
    .from(todoEvents)
    .where(eq(todoEvents.taskId, taskId))
    .orderBy(sql`${todoEvents.createdAt} DESC`)
    .limit(limit)
    .all();
}

// ─── Projects ─────────────────────────────────────────────────────────────

export function listProjects(
  opts: TodoStoreOptions & { includeArchived?: boolean } = {},
): ProjectRow[] {
  const { db } = ctxOf(opts);
  const rows = db
    .select()
    .from(todoProjects)
    .orderBy(asc(todoProjects.sortKey))
    .all();
  return rows
    .filter((p) => opts.includeArchived || p.archivedAt === null)
    .sort((a, b) => b.isInbox - a.isInbox || (a.sortKey < b.sortKey ? -1 : 1));
}

function inboxOf(db: TasksDb): ProjectRow {
  const inbox = db
    .select()
    .from(todoProjects)
    .where(eq(todoProjects.isInbox, 1))
    .get();
  if (!inbox) {
    throw new Error("Tasks Inbox project is missing");
  }
  return inbox;
}

function findProject(db: TasksDb, ref: string): ProjectRow | undefined {
  const byId = db
    .select()
    .from(todoProjects)
    .where(eq(todoProjects.id, ref))
    .get();
  if (byId) {
    return byId;
  }
  const wanted = ref.trim().toLowerCase();
  return db
    .select()
    .from(todoProjects)
    .where(isNull(todoProjects.archivedAt))
    .all()
    .find((p) => p.name.toLowerCase() === wanted);
}

/** Words that mean "no project" (kept: "Inbox" was its old name). */
const NO_PROJECT_REFS = new Set(["inbox", "no project", "none"]);

function resolveProject(
  ctx: Ctx,
  ref: string | undefined | null,
  create: boolean,
): ProjectRow {
  if (!ref || NO_PROJECT_REFS.has(ref.trim().toLowerCase())) {
    return inboxOf(ctx.db);
  }
  const found = findProject(ctx.db, ref);
  if (found) {
    return found;
  }
  if (!create) {
    const names = listProjects({ db: ctx.db, clock: ctx.clock })
      .map((p) => p.name)
      .join(", ");
    throw new TodoNotFoundError(
      `No project named "${ref}". Existing projects: ${names}. Pass create_project: true to create it.`,
    );
  }
  return insertProject(ctx, { name: ref.trim() });
}

function insertProject(
  ctx: Ctx,
  input: { name: string; color?: string | null; icon?: string | null },
): ProjectRow {
  const last = ctx.db
    .select({ sortKey: todoProjects.sortKey })
    .from(todoProjects)
    .orderBy(sql`${todoProjects.sortKey} DESC`)
    .limit(1)
    .get();
  const row = {
    id: newTodoId("prj", ctx.clock.now),
    name: input.name,
    color: input.color ?? null,
    icon: input.icon ?? null,
    parentProjectId: null,
    boardMode: "status",
    sortKey: keyBetween(last?.sortKey ?? null, null),
    isInbox: 0,
    archivedAt: null,
    targetCalendarId: null,
    timeMapId: null,
    blockShowAs: "busy",
    createdAt: ctx.clock.now,
    updatedAt: ctx.clock.now,
  };
  ctx.db.insert(todoProjects).values(row).run();
  return row;
}

export interface ProjectUpsertInput {
  id?: string;
  name?: string;
  newName?: string;
  color?: string | null;
  icon?: string | null;
  archived?: boolean;
  boardMode?: "status" | "custom";
  columns?: { name: string; mapsToStatus: TaskStatus }[];
}

export function upsertProject(
  input: ProjectUpsertInput,
  opts: TodoStoreOptions = {},
): { project: ProjectRow; created: boolean } {
  const ctx = ctxOf(opts);
  return ctx.db.transaction(() => {
    const ref = input.id ?? input.name;
    if (!ref) {
      throw new TodoInputError("Give a project id or name.");
    }
    let project = findProject(ctx.db, ref);
    let created = false;
    if (!project) {
      if (input.id) {
        throw new TodoNotFoundError(`No project with id ${input.id}.`);
      }
      project = insertProject(ctx, {
        name: input.newName?.trim() || input.name!.trim(),
        color: input.color,
        icon: input.icon,
      });
      created = true;
    }
    const patch: Partial<ProjectRow> = { updatedAt: ctx.clock.now };
    if (!created && input.newName !== undefined) {
      const name = input.newName.trim();
      if (!name) {
        throw new TodoInputError("A project name cannot be empty.");
      }
      patch.name = name;
    }
    if (input.color !== undefined) {
      patch.color = input.color;
    }
    if (input.icon !== undefined) {
      patch.icon = input.icon;
    }
    if (input.archived !== undefined) {
      if (project.isInbox && input.archived) {
        throw new TodoInputError("The Inbox cannot be archived.");
      }
      patch.archivedAt = input.archived ? ctx.clock.now : null;
    }
    if (input.boardMode !== undefined) {
      patch.boardMode = input.boardMode;
    }
    ctx.db
      .update(todoProjects)
      .set(patch)
      .where(eq(todoProjects.id, project.id))
      .run();
    if (input.columns) {
      ctx.db
        .delete(todoBoardColumns)
        .where(eq(todoBoardColumns.projectId, project.id))
        .run();
      let prev: string | null = null;
      for (const col of input.columns) {
        if (!isOneOf(TASK_STATUSES, col.mapsToStatus)) {
          throw new TodoInputError(
            `Column "${col.name}" must map to one of: ${TASK_STATUSES.join(", ")}.`,
          );
        }
        prev = keyBetween(prev, null);
        ctx.db
          .insert(todoBoardColumns)
          .values({
            id: newTodoId("col", ctx.clock.now),
            projectId: project.id,
            name: col.name,
            sortKey: prev,
            mapsToStatus: col.mapsToStatus,
            createdAt: ctx.clock.now,
          })
          .run();
      }
      // Tasks pointing at a removed column fall back to their status column.
      ctx.db
        .update(todoTasks)
        .set({ boardColumnId: null })
        .where(eq(todoTasks.projectId, project.id))
        .run();
    }
    const fresh = ctx.db
      .select()
      .from(todoProjects)
      .where(eq(todoProjects.id, project.id))
      .get()!;
    return { project: fresh, created };
  });
}

export function listBoardColumns(
  projectId: string,
  opts: TodoStoreOptions = {},
) {
  const { db } = ctxOf(opts);
  return db
    .select()
    .from(todoBoardColumns)
    .where(eq(todoBoardColumns.projectId, projectId))
    .orderBy(asc(todoBoardColumns.sortKey))
    .all();
}

// ─── Priority scale ───────────────────────────────────────────────────────

export function listPriorityLevels(
  opts: TodoStoreOptions & { includeArchived?: boolean } = {},
): PriorityLevelRow[] {
  const { db } = ctxOf(opts);
  return db
    .select()
    .from(todoPriorityLevels)
    .orderBy(asc(todoPriorityLevels.rank))
    .all()
    .filter((l) => opts.includeArchived || l.archivedAt === null);
}

function resolvePriority(ctx: Ctx, ref: string): PriorityLevelRow {
  const wanted = ref.trim().toLowerCase();
  const levels = listPriorityLevels({ db: ctx.db, clock: ctx.clock });
  const found = levels.find(
    (l) => l.key === wanted || l.name.toLowerCase() === wanted || l.id === ref,
  );
  if (!found) {
    throw new TodoInputError(
      `Unknown priority "${ref}". The guardian's scale is: ${levels.map((l) => `${l.name} (${l.key})`).join(", ")}.`,
    );
  }
  return found;
}

function defaultPriorityId(ctx: Ctx): string | null {
  return (
    listPriorityLevels({ db: ctx.db, clock: ctx.clock }).find(
      (l) => l.isDefault,
    )?.id ?? null
  );
}

export interface PriorityScaleInput {
  levels?: {
    key: string;
    name: string;
    rank?: number;
    color?: string | null;
    isDefault?: boolean;
  }[];
  remove?: { key: string; moveTo?: string | null };
}

const PRIORITY_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export function setPriorityScale(
  input: PriorityScaleInput,
  actor: TodoActor,
  opts: TodoStoreOptions = {},
): { levels: PriorityLevelRow[]; moved: number } {
  const ctx = ctxOf(opts);
  return ctx.db.transaction(() => {
    let moved = 0;
    if (input.levels) {
      const defaults = input.levels.filter((l) => l.isDefault);
      if (defaults.length > 1) {
        throw new TodoInputError("Only one priority level can be the default.");
      }
      if (defaults.length === 1) {
        ctx.db.update(todoPriorityLevels).set({ isDefault: 0 }).run();
      }
      input.levels.forEach((level, index) => {
        const key = level.key.trim().toLowerCase();
        if (!PRIORITY_KEY_RE.test(key)) {
          throw new TodoInputError(
            `Priority key "${level.key}" must be a short slug (letters, digits, - or _).`,
          );
        }
        if (!level.name.trim()) {
          throw new TodoInputError(`Priority "${key}" needs a name.`);
        }
        const existing = ctx.db
          .select()
          .from(todoPriorityLevels)
          .where(eq(todoPriorityLevels.key, key))
          .get();
        const values = {
          name: level.name.trim(),
          rank: level.rank ?? index,
          color: level.color ?? existing?.color ?? null,
          isDefault: level.isDefault
            ? 1
            : existing && defaults.length === 0
              ? existing.isDefault
              : 0,
          archivedAt: null,
          updatedAt: ctx.clock.now,
        };
        if (existing) {
          ctx.db
            .update(todoPriorityLevels)
            .set(values)
            .where(eq(todoPriorityLevels.id, existing.id))
            .run();
        } else {
          ctx.db
            .insert(todoPriorityLevels)
            .values({
              id: newTodoId("prl", ctx.clock.now),
              key,
              createdAt: ctx.clock.now,
              ...values,
            })
            .run();
        }
      });
    }
    if (input.remove) {
      const level = resolvePriority(ctx, input.remove.key);
      const target = input.remove.moveTo
        ? resolvePriority(ctx, input.remove.moveTo)
        : null;
      if (target?.id === level.id) {
        throw new TodoInputError(
          "Cannot move tasks to the level being removed.",
        );
      }
      moved = ctx.db
        .select({ id: todoTasks.id })
        .from(todoTasks)
        .where(eq(todoTasks.priorityLevelId, level.id))
        .all().length;
      ctx.db
        .update(todoTasks)
        .set({ priorityLevelId: target?.id ?? null, updatedAt: ctx.clock.now })
        .where(eq(todoTasks.priorityLevelId, level.id))
        .run();
      ctx.db
        .update(todoPriorityLevels)
        .set({
          archivedAt: ctx.clock.now,
          isDefault: 0,
          updatedAt: ctx.clock.now,
        })
        .where(eq(todoPriorityLevels.id, level.id))
        .run();
    }
    recordEvent(
      ctx,
      actor,
      "priority_scale_changed",
      {},
      {
        levels: input.levels?.map((l) => l.key),
        removed: input.remove?.key,
      },
    );
    return {
      levels: listPriorityLevels({ db: ctx.db, clock: ctx.clock }),
      moved,
    };
  });
}

// ─── Labels ───────────────────────────────────────────────────────────────

function labelIdsFor(ctx: Ctx, names: string[], create: boolean): string[] {
  const all = ctx.db.select().from(todoLabels).all();
  const ids: string[] = [];
  for (const raw of names) {
    const name = raw.trim().replace(/^@/, "");
    if (!name) {
      continue;
    }
    const found = all.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (found) {
      ids.push(found.id);
    } else if (create) {
      const row = {
        id: newTodoId("lbl", ctx.clock.now),
        name,
        color: null,
        createdAt: ctx.clock.now,
      };
      ctx.db.insert(todoLabels).values(row).run();
      all.push(row);
      ids.push(row.id);
    }
  }
  return ids;
}

/**
 * Labels are part of how the guardian organizes their list, so the assistant
 * may use existing labels but never invent one: a new label needs the
 * guardian's approval (`todo_label_create`, risk medium).
 */
function assertLabelsExist(ctx: Ctx, names: string[]): void {
  const all = ctx.db.select().from(todoLabels).all();
  const known = new Set(all.map((l) => l.name.toLowerCase()));
  const missing = [
    ...new Set(
      names
        .map((n) => n.trim().replace(/^@/, ""))
        .filter((n) => n && !known.has(n.toLowerCase())),
    ),
  ];
  if (missing.length === 0) {
    return;
  }
  const existing = all.length
    ? all.map((l) => `@${l.name}`).join(", ")
    : "none yet";
  throw new TodoInputError(
    `No label named ${missing.map((n) => `"${n}"`).join(", ")} (existing labels: ${existing}). New labels need the guardian's approval: ask them first; if they agree, create it with todo_label_create, or use an existing label or none. Nothing was changed.`,
  );
}

/** Create labels (the guardian, or the assistant once they approved). */
export function createLabels(
  names: string[],
  opts: TodoStoreOptions = {},
): { created: string[]; existing: string[] } {
  const ctx = ctxOf(opts);
  return ctx.db.transaction(() => {
    const before = new Set(
      ctx.db
        .select()
        .from(todoLabels)
        .all()
        .map((l) => l.name.toLowerCase()),
    );
    const created: string[] = [];
    const existing: string[] = [];
    for (const raw of names) {
      const name = raw.trim().replace(/^@/, "");
      if (!name) {
        continue;
      }
      if (before.has(name.toLowerCase())) {
        existing.push(name);
        continue;
      }
      labelIdsFor(ctx, [name], true);
      before.add(name.toLowerCase());
      created.push(name);
    }
    return { created, existing };
  });
}

function addLabels(
  ctx: Ctx,
  taskId: string,
  names: string[],
  actor?: TodoActor,
): void {
  if (actor?.kind === "assistant") {
    assertLabelsExist(ctx, names);
  }
  for (const labelId of labelIdsFor(ctx, names, true)) {
    ctx.db
      .insert(todoTaskLabels)
      .values({ taskId, labelId })
      .onConflictDoNothing()
      .run();
  }
}

function removeLabels(ctx: Ctx, taskId: string, names: string[]): void {
  const ids = labelIdsFor(ctx, names, false);
  if (ids.length) {
    ctx.db
      .delete(todoTaskLabels)
      .where(
        and(
          eq(todoTaskLabels.taskId, taskId),
          inArray(todoTaskLabels.labelId, ids),
        ),
      )
      .run();
  }
}

export function labelsByTask(
  opts: TodoStoreOptions = {},
): Map<string, string[]> {
  const { db } = ctxOf(opts);
  const rows = db
    .select({ taskId: todoTaskLabels.taskId, name: todoLabels.name })
    .from(todoTaskLabels)
    .innerJoin(todoLabels, eq(todoLabels.id, todoTaskLabels.labelId))
    .all();
  const map = new Map<string, string[]>();
  for (const r of rows) {
    const list = map.get(r.taskId) ?? [];
    list.push(r.name);
    map.set(r.taskId, list);
  }
  return map;
}

function labelNamesOf(ctx: Ctx, taskId: string): string[] {
  return ctx.db
    .select({ name: todoLabels.name })
    .from(todoTaskLabels)
    .innerJoin(todoLabels, eq(todoLabels.id, todoTaskLabels.labelId))
    .where(eq(todoTaskLabels.taskId, taskId))
    .all()
    .map((r) => r.name);
}

// ─── Tasks: reads ─────────────────────────────────────────────────────────

/** Every task that is not soft-deleted. Views filter this in memory. */
export function loadLiveTasks(opts: TodoStoreOptions = {}): TaskRow[] {
  const { db } = ctxOf(opts);
  return db.select().from(todoTasks).where(isNull(todoTasks.deletedAt)).all();
}

export function loadSeries(
  opts: TodoStoreOptions = {},
): Map<string, SeriesRow> {
  const { db } = ctxOf(opts);
  return new Map(
    db
      .select()
      .from(todoSeries)
      .all()
      .map((s) => [s.id, s]),
  );
}

function taskRow(ctx: Ctx, id: string): TaskRow {
  const row = ctx.db.select().from(todoTasks).where(eq(todoTasks.id, id)).get();
  if (!row || row.deletedAt !== null) {
    throw new TodoNotFoundError(`No task with id ${id}.`);
  }
  return row;
}

export function getTask(id: string, opts: TodoStoreOptions = {}): TaskRow {
  return taskRow(ctxOf(opts), id);
}

/** "#142" or "142": a card number, as the guardian says or types it. */
const CARD_NUMBER = /^#?(\d{1,9})$/;

/**
 * The task id behind a reference: a card number ("#142", "142") becomes
 * its task's id; anything else is taken as an id and returned unchanged.
 */
export function resolveTaskRef(
  ref: string,
  opts: TodoStoreOptions = {},
): string {
  const match = CARD_NUMBER.exec(ref.trim());
  if (!match) {
    return ref;
  }
  const number = Number(match[1]);
  const row = ctxOf(opts)
    .db.select({ id: todoTasks.id })
    .from(todoTasks)
    .where(and(eq(todoTasks.number, number), isNull(todoTasks.deletedAt)))
    .get();
  if (!row) {
    throw new TodoNotFoundError(`No card with number #${number}.`);
  }
  return row.id;
}

function childrenOf(ctx: Ctx, parentId: string): TaskRow[] {
  return ctx.db
    .select()
    .from(todoTasks)
    .where(and(eq(todoTasks.parentId, parentId), isNull(todoTasks.deletedAt)))
    .orderBy(asc(todoTasks.sortKey))
    .all();
}

/** The task's descendants in outline order, with depth (children = 1). */
function subtreeOf(ctx: Ctx, id: string): { task: TaskRow; depth: number }[] {
  const out: { task: TaskRow; depth: number }[] = [];
  const walk = (parentId: string, depth: number) => {
    for (const child of childrenOf(ctx, parentId)) {
      out.push({ task: child, depth });
      walk(child.id, depth + 1);
    }
  };
  walk(id, 1);
  return out;
}

function seriesRow(ctx: Ctx, id: string | null): SeriesRow | null {
  if (!id) {
    return null;
  }
  return (
    ctx.db.select().from(todoSeries).where(eq(todoSeries.id, id)).get() ?? null
  );
}

/** A series still produces instances: neither ended nor paused. */
export function isSeriesActive(series: SeriesRow | null | undefined): boolean {
  return !!series && series.endedAt === null && series.pausedAt === null;
}

function linksOfTask(ctx: Ctx, taskId: string): LinkRow[] {
  return ctx.db
    .select()
    .from(todoTaskLinks)
    .where(eq(todoTaskLinks.taskId, taskId))
    .all();
}

function linksOfSeries(ctx: Ctx, seriesId: string): LinkRow[] {
  return ctx.db
    .select()
    .from(todoTaskLinks)
    .where(eq(todoTaskLinks.seriesId, seriesId))
    .all();
}

export interface TaskDetail {
  task: TaskRow;
  project: ProjectRow;
  /** The task's own priority. */
  priority: PriorityLevelRow | null;
  /** Without its own: the nearest parent's priority, which it uses. */
  inheritedPriority: PriorityLevelRow | null;
  labels: string[];
  parentChain: TaskRow[];
  subtree: { task: TaskRow; depth: number }[];
  links: LinkRow[];
  series: { row: SeriesRow; rule: ParsedRrule; links: LinkRow[] } | null;
  previousSessions: { task: TaskRow; links: LinkRow[] }[];
  timeBlocks: (typeof todoTimeBlocks.$inferSelect)[];
}

export function getTaskDetail(
  id: string,
  opts: TodoStoreOptions & { previousSessions?: number } = {},
): TaskDetail {
  const ctx = ctxOf(opts);
  const task = taskRow(ctx, id);
  const project = ctx.db
    .select()
    .from(todoProjects)
    .where(eq(todoProjects.id, task.projectId))
    .get()!;
  const priority = task.priorityLevelId
    ? (ctx.db
        .select()
        .from(todoPriorityLevels)
        .where(eq(todoPriorityLevels.id, task.priorityLevelId))
        .get() ?? null)
    : null;
  const parentChain: TaskRow[] = [];
  let parentId = task.parentId;
  while (parentId) {
    const parent = ctx.db
      .select()
      .from(todoTasks)
      .where(eq(todoTasks.id, parentId))
      .get();
    if (!parent) {
      break;
    }
    parentChain.unshift(parent);
    parentId = parent.parentId;
  }
  const inheritedFrom = priority
    ? undefined
    : [...parentChain].reverse().find((p) => p.priorityLevelId);
  const inheritedPriority = inheritedFrom?.priorityLevelId
    ? (ctx.db
        .select()
        .from(todoPriorityLevels)
        .where(eq(todoPriorityLevels.id, inheritedFrom.priorityLevelId))
        .get() ?? null)
    : null;
  const s = seriesRow(ctx, task.seriesId);
  let previousSessions: TaskDetail["previousSessions"] = [];
  if (s) {
    previousSessions = ctx.db
      .select()
      .from(todoTasks)
      .where(and(eq(todoTasks.seriesId, s.id), isNull(todoTasks.deletedAt)))
      .all()
      .filter((t) => t.id !== task.id && !isOpenStatus(t.status))
      .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
      .slice(0, opts.previousSessions ?? 5)
      .map((t) => ({ task: t, links: linksOfTask(ctx, t.id) }));
  }
  return {
    task,
    project,
    priority,
    inheritedPriority,
    labels: labelNamesOf(ctx, task.id),
    parentChain,
    subtree: subtreeOf(ctx, task.id),
    links: linksOfTask(ctx, task.id),
    series: s
      ? { row: s, rule: parseRrule(s.rule), links: linksOfSeries(ctx, s.id) }
      : null,
    previousSessions,
    timeBlocks: ctx.db
      .select()
      .from(todoTimeBlocks)
      .where(eq(todoTimeBlocks.taskId, task.id))
      .all(),
  };
}

// ─── Tasks: input helpers ─────────────────────────────────────────────────

function resolveDate(ctx: Ctx, value: string, field: string): string {
  const resolved = resolveDateInput(value, ctx.clock.today);
  if (!resolved) {
    throw new TodoInputError(
      `${field} "${value}" is not a date. Use YYYY-MM-DD, today, tomorrow, a weekday, or +Nd/+Nw.`,
    );
  }
  return resolved;
}

function parseRule(value: string): ParsedRrule {
  try {
    return parseRrule(value);
  } catch (err) {
    if (err instanceof RruleError) {
      throw new TodoInputError(
        `Invalid recurrence "${value}": ${err.message}. Use an RRULE such as FREQ=WEEKLY;BYDAY=MO.`,
      );
    }
    throw err;
  }
}

function lastSiblingKey(
  ctx: Ctx,
  projectId: string,
  parentId: string | null,
): string | null {
  const row = ctx.db
    .select({ sortKey: todoTasks.sortKey })
    .from(todoTasks)
    .where(
      and(
        eq(todoTasks.projectId, projectId),
        parentId === null
          ? isNull(todoTasks.parentId)
          : eq(todoTasks.parentId, parentId),
        isNull(todoTasks.deletedAt),
      ),
    )
    .orderBy(sql`${todoTasks.sortKey} DESC`)
    .limit(1)
    .get();
  return row?.sortKey ?? null;
}

export interface LinkInput {
  /** Checked against LINK_KINDS when the link is stored. */
  kind: string;
  provider?: string;
  externalId?: string;
  threadId?: string;
  account?: string;
  url?: string;
  title?: string;
  meta?: Record<string, unknown>;
  attachmentId?: string;
}

/**
 * The Tasks view opens a link's url on click, and link data can come from
 * mail. Only addresses that open a page, a mail or Cadet itself are stored:
 * never `javascript:`, `data:`, `file:` or an app's own scheme.
 */
export function isSafeLinkUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:|cadet:)/i.test(url.trim());
}

/**
 * Stores one link. A mail is linked in one of two ways: by its Gmail message
 * id (provider `gmail`) or by its Message-ID (provider `apple_mail`). A
 * `gmail` link whose id is a Message-ID is filed as `apple_mail`, with the
 * bare Message-ID and no thread id, rather than refused: a refusal would
 * lose the other changes of the same call, and Gmail answers an error to
 * such an id. A Message-ID the card already has is not stored twice.
 * Returns a few words when the link was not stored as given.
 */
function insertLink(
  ctx: Ctx,
  link: LinkInput,
  owner: { taskId?: string; seriesId?: string },
  actor: TodoActor,
): string | undefined {
  const kind = link.kind;
  if (!isOneOf(LINK_KINDS, kind)) {
    throw new TodoInputError(
      `Link kind must be one of: ${LINK_KINDS.join(", ")}.`,
    );
  }
  if (link.url != null && !isSafeLinkUrl(link.url)) {
    throw new TodoInputError(
      "A link url must start with https://, http://, mailto: or cadet:.",
    );
  }
  let externalId = link.externalId ?? null;
  if (kind === "conversation" && !externalId) {
    externalId = actor.conversationId ?? null;
  }
  let provider = link.provider ?? null;
  let threadId = link.threadId ?? null;
  let said: string | undefined;
  if (kind === "email" && externalId) {
    const mail = mailLinkAs({ provider, externalId, threadId });
    ({ provider, externalId, threadId } = mail);
    if (mail.refiled) {
      said = MAIL_LINK_REFILED;
    }
    if (provider === "apple_mail") {
      const known = ctx.db
        .select({ externalId: todoTaskLinks.externalId })
        .from(todoTaskLinks)
        .where(
          and(
            owner.seriesId
              ? eq(todoTaskLinks.seriesId, owner.seriesId)
              : eq(todoTaskLinks.taskId, owner.taskId ?? ""),
            eq(todoTaskLinks.kind, "email"),
            eq(todoTaskLinks.provider, "apple_mail"),
          ),
        )
        .all()
        .some((l) => bareMessageId(l.externalId ?? "") === externalId);
      if (known) {
        return said ?? MAIL_LINK_KNOWN;
      }
    }
  }
  ctx.db
    .insert(todoTaskLinks)
    .values({
      id: newTodoId("tln", ctx.clock.now),
      taskId: owner.seriesId ? null : (owner.taskId ?? null),
      seriesId: owner.seriesId ?? null,
      kind,
      provider,
      externalId,
      threadId,
      account: link.account ?? null,
      url: link.url ?? null,
      title: link.title ?? null,
      meta: link.meta ? JSON.stringify(link.meta) : null,
      attachmentId: link.attachmentId ?? null,
      createdAt: ctx.clock.now,
    })
    .run();
  return said;
}

function computeDueAt(
  ctx: Ctx,
  dueOn: string | null,
  dueTime: string | null | undefined,
  previousDueAt: number | null,
): number | null {
  if (!dueOn) {
    return null;
  }
  if (dueTime === null) {
    return null;
  }
  if (dueTime === undefined) {
    return previousDueAt === null
      ? null
      : zonedToEpoch(
          dueOn,
          localTimeAt(previousDueAt, ctx.clock.timeZone),
          ctx.clock.timeZone,
        );
  }
  if (!isValidTime(dueTime)) {
    throw new TodoInputError(`due_time "${dueTime}" must be HH:MM.`);
  }
  return zonedToEpoch(dueOn, dueTime, ctx.clock.timeZone);
}

// ─── Tasks: create ────────────────────────────────────────────────────────

export interface NewTaskInput {
  title: string;
  notes?: string;
  doOn?: string;
  dueOn?: string;
  dueTime?: string;
  priority?: string;
  someday?: boolean;
  estimateMinutes?: number;
  status?: "todo" | "in_progress" | "waiting";
  labels?: string[];
  recurrence?: string;
  recurrenceMode?: "schedule" | "after_completion";
  links?: LinkInput[];
  subtasks?: NewTaskInput[];
}

export interface CreateTasksInput {
  tasks: NewTaskInput[];
  parentId?: string;
  project?: string;
  createProject?: boolean;
}

export function createTasks(
  input: CreateTasksInput,
  actor: TodoActor,
  opts: TodoStoreOptions = {},
): { created: TaskRow[]; allIds: string[]; messages: string[] } {
  const ctx = ctxOf(opts);
  return ctx.db.transaction(() => {
    const messages: string[] = [];
    let projectId: string;
    let parentId: string | null = null;
    if (input.parentId) {
      const parent = taskRow(ctx, input.parentId);
      projectId = parent.projectId;
      parentId = parent.id;
    } else {
      projectId = resolveProject(
        ctx,
        input.project,
        input.createProject ?? false,
      ).id;
    }
    const allIds: string[] = [];
    const created: TaskRow[] = [];
    const insertOne = (
      t: NewTaskInput,
      parent: string | null,
      inheritedSomeday: boolean,
    ): TaskRow => {
      const title = t.title?.trim();
      if (!title) {
        throw new TodoInputError("Every task needs a title.");
      }
      if (
        t.estimateMinutes !== undefined &&
        (!Number.isInteger(t.estimateMinutes) || t.estimateMinutes < 1)
      ) {
        throw new TodoInputError(
          "estimate_minutes must be a positive whole number.",
        );
      }
      let doOn = t.doOn ? resolveDate(ctx, t.doOn, "do_on") : null;
      const dueOn = t.dueOn ? resolveDate(ctx, t.dueOn, "due_on") : null;
      if (t.dueTime && !dueOn) {
        throw new TodoInputError("due_time needs a due_on date.");
      }
      const someday = inheritedSomeday || !!t.someday;
      let seriesId: string | null = null;
      let occurrenceOn: string | null = null;
      let notes = t.notes?.trim() || null;
      if (t.recurrence) {
        const rule = parseRule(t.recurrence);
        occurrenceOn =
          doOn ?? dueOn ?? firstOccurrenceFrom(rule, ctx.clock.today);
        if (!occurrenceOn) {
          throw new TodoInputError("That recurrence never occurs from today.");
        }
        if (!doOn && !dueOn) {
          doOn = occurrenceOn;
        }
        seriesId = newTodoId("srs", ctx.clock.now);
        ctx.db
          .insert(todoSeries)
          .values({
            id: seriesId,
            rule: serializeRrule(rule),
            mode: t.recurrenceMode ?? "schedule",
            // Notes written when a repeating task is created describe the
            // task itself, so they are kept for every instance.
            notes,
            pausedAt: someday ? ctx.clock.now : null,
            endedAt: null,
            createdAt: ctx.clock.now,
            updatedAt: ctx.clock.now,
          })
          .run();
        notes = null;
      }
      const row: TaskRow = {
        id: newTodoId("tsk", ctx.clock.now),
        number: null, // given by the store on insert
        projectId,
        parentId: parent,
        title,
        notes,
        status: t.status ?? "todo",
        boardColumnId: null,
        priorityLevelId: t.priority
          ? resolvePriority(ctx, t.priority).id
          : defaultPriorityId(ctx),
        someday: someday ? 1 : 0,
        doOn,
        dueOn,
        dueAt: computeDueAt(ctx, dueOn, t.dueTime, null),
        estimateMinutes: t.estimateMinutes ?? null,
        seriesId,
        occurrenceOn,
        sortKey: keyBetween(lastSiblingKey(ctx, projectId, parent), null),
        boardSortKey: null,
        collapsed: 0,
        completedAt: null,
        source: actor.source,
        createdBy: actor.kind,
        originConversationId: actor.conversationId ?? null,
        onComplete: null,
        deletedAt: null,
        createdAt: ctx.clock.now,
        updatedAt: ctx.clock.now,
      };
      ctx.db.insert(todoTasks).values(row).run();
      allIds.push(row.id);
      if (t.labels?.length) {
        addLabels(ctx, row.id, t.labels, actor);
      }
      for (const link of t.links ?? []) {
        const said = insertLink(
          ctx,
          link,
          seriesId ? { seriesId } : { taskId: row.id },
          actor,
        );
        if (said && !messages.includes(said)) {
          messages.push(said);
        }
      }
      recordEvent(
        ctx,
        actor,
        "created",
        { taskId: row.id, seriesId },
        { title },
      );
      for (const sub of t.subtasks ?? []) {
        insertOne(sub, row.id, someday);
      }
      return row;
    };
    for (const t of input.tasks) {
      created.push(insertOne(t, parentId, false));
    }
    return { created, allIds, messages };
  });
}

// ─── Tasks: update ────────────────────────────────────────────────────────

export interface TaskPatch {
  title?: string;
  notes?: string | null;
  doOn?: string | null;
  dueOn?: string | null;
  dueTime?: string | null;
  priority?: string | null;
  someday?: boolean;
  estimateMinutes?: number | null;
  status?: TaskStatus;
  recurrence?: string | null;
  recurrenceMode?: "schedule" | "after_completion";
  project?: string;
  collapsed?: boolean;
}

export interface UpdateTasksInput {
  ids: string[];
  set?: TaskPatch;
  addLabels?: string[];
  removeLabels?: string[];
  addLinks?: LinkInput[];
  appendNotes?: string;
  notesScope?: "instance" | "series";
  linksScope?: "instance" | "series";
}

export function updateTasks(
  input: UpdateTasksInput,
  actor: TodoActor,
  opts: TodoStoreOptions = {},
): { updated: TaskRow[]; messages: string[] } {
  const ctx = ctxOf(opts);
  return ctx.db.transaction(() => {
    const messages: string[] = [];
    const set = input.set ?? {};
    for (const id of input.ids) {
      const task = taskRow(ctx, id);
      const patch: Partial<TaskRow> = {};
      const changed: string[] = [];
      let series = seriesRow(ctx, task.seriesId);

      if (set.title !== undefined) {
        const title = set.title.trim();
        if (!title) {
          throw new TodoInputError("A task title cannot be empty.");
        }
        patch.title = title;
        changed.push("title");
      }
      if (set.status !== undefined) {
        if (!isOpenStatus(set.status)) {
          throw new TodoInputError(
            `Use todo_complete to set a task to ${set.status}; todo_update only sets todo, in_progress or waiting.`,
          );
        }
        patch.status = set.status;
        patch.completedAt = null;
        changed.push("status");
      }
      let doOn = task.doOn;
      let dueOn = task.dueOn;
      if (set.doOn !== undefined) {
        doOn = set.doOn === null ? null : resolveDate(ctx, set.doOn, "do_on");
        patch.doOn = doOn;
        changed.push("do_on");
      }
      if (set.dueOn !== undefined || set.dueTime !== undefined) {
        if (set.dueOn !== undefined) {
          dueOn =
            set.dueOn === null ? null : resolveDate(ctx, set.dueOn, "due_on");
          patch.dueOn = dueOn;
          changed.push("due_on");
        }
        if (set.dueTime && !dueOn) {
          throw new TodoInputError("due_time needs a due_on date.");
        }
        patch.dueAt = computeDueAt(ctx, dueOn, set.dueTime, task.dueAt);
      }
      if (set.priority !== undefined) {
        patch.priorityLevelId =
          set.priority === null ? null : resolvePriority(ctx, set.priority).id;
        changed.push("priority");
      }
      if (set.estimateMinutes !== undefined) {
        if (
          set.estimateMinutes !== null &&
          (!Number.isInteger(set.estimateMinutes) || set.estimateMinutes < 1)
        ) {
          throw new TodoInputError(
            "estimate_minutes must be a positive whole number.",
          );
        }
        patch.estimateMinutes = set.estimateMinutes;
        changed.push("estimate_minutes");
      }
      if (set.collapsed !== undefined) {
        patch.collapsed = set.collapsed ? 1 : 0;
      }

      // Recurrence: create, change or stop the series.
      if (set.recurrence !== undefined) {
        if (set.recurrence === null) {
          if (series && series.endedAt === null) {
            ctx.db
              .update(todoSeries)
              .set({ endedAt: ctx.clock.now, updatedAt: ctx.clock.now })
              .where(eq(todoSeries.id, series.id))
              .run();
            messages.push(`"${task.title}" no longer repeats.`);
          }
        } else {
          const rule = parseRule(set.recurrence);
          if (series) {
            ctx.db
              .update(todoSeries)
              .set({
                rule: serializeRrule(rule),
                mode: set.recurrenceMode ?? series.mode,
                endedAt: null,
                updatedAt: ctx.clock.now,
              })
              .where(eq(todoSeries.id, series.id))
              .run();
          } else {
            const occurrence =
              doOn ?? dueOn ?? firstOccurrenceFrom(rule, ctx.clock.today);
            if (!occurrence) {
              throw new TodoInputError(
                "That recurrence never occurs from today.",
              );
            }
            const seriesId = newTodoId("srs", ctx.clock.now);
            // A one-off task that becomes repeating: its notes and links
            // become the series notes and links (kept for every instance).
            ctx.db
              .insert(todoSeries)
              .values({
                id: seriesId,
                rule: serializeRrule(rule),
                mode: set.recurrenceMode ?? "schedule",
                notes: patch.notes !== undefined ? patch.notes : task.notes,
                pausedAt: task.someday ? ctx.clock.now : null,
                endedAt: null,
                createdAt: ctx.clock.now,
                updatedAt: ctx.clock.now,
              })
              .run();
            ctx.db
              .update(todoTaskLinks)
              .set({ taskId: null, seriesId })
              .where(eq(todoTaskLinks.taskId, task.id))
              .run();
            patch.seriesId = seriesId;
            patch.notes = null;
            patch.occurrenceOn = occurrence;
            if (!doOn && !dueOn) {
              patch.doOn = occurrence;
            }
            series = seriesRow(ctx, seriesId);
          }
        }
        changed.push("recurrence");
      } else if (set.recurrenceMode !== undefined && series) {
        ctx.db
          .update(todoSeries)
          .set({ mode: set.recurrenceMode, updatedAt: ctx.clock.now })
          .where(eq(todoSeries.id, series.id))
          .run();
        changed.push("recurrence_mode");
      }

      // Notes go to this instance or to the series notes.
      const toSeries = input.notesScope === "series" && series;
      if (
        input.notesScope === "series" &&
        !series &&
        (set.notes !== undefined || input.appendNotes)
      ) {
        messages.push(
          `"${task.title}" does not repeat, so its notes were saved on the task.`,
        );
      }
      if (set.notes !== undefined || input.appendNotes) {
        const current = toSeries
          ? series!.notes
          : patch.notes !== undefined
            ? patch.notes
            : task.notes;
        let next =
          set.notes !== undefined ? set.notes?.trim() || null : current;
        if (input.appendNotes) {
          next = next
            ? `${next}\n\n${input.appendNotes.trim()}`
            : input.appendNotes.trim();
        }
        if (toSeries) {
          ctx.db
            .update(todoSeries)
            .set({ notes: next, updatedAt: ctx.clock.now })
            .where(eq(todoSeries.id, series!.id))
            .run();
          changed.push("series_notes");
        } else {
          patch.notes = next;
          changed.push("notes");
        }
      }

      if (Object.keys(patch).length) {
        patch.updatedAt = ctx.clock.now;
        ctx.db
          .update(todoTasks)
          .set(patch)
          .where(eq(todoTasks.id, task.id))
          .run();
      }

      if (set.project !== undefined) {
        const project = resolveProject(ctx, set.project, false);
        if (project.id !== task.projectId) {
          moveToProject(ctx, task, project.id);
          changed.push("project");
        }
      }
      if (set.someday !== undefined && set.someday !== !!task.someday) {
        messages.push(...setSomeday(ctx, task.id, set.someday));
        changed.push("someday");
      }
      if (input.addLabels?.length) {
        addLabels(ctx, task.id, input.addLabels, actor);
        changed.push("labels");
      }
      if (input.removeLabels?.length) {
        removeLabels(ctx, task.id, input.removeLabels);
        changed.push("labels");
      }
      if (input.addLinks?.length) {
        const fresh = taskRow(ctx, task.id);
        const s = seriesRow(ctx, fresh.seriesId);
        const linkToSeries =
          s &&
          s.endedAt === null &&
          (input.linksScope ?? "series") === "series";
        for (const link of input.addLinks) {
          const said = insertLink(
            ctx,
            link,
            linkToSeries ? { seriesId: s.id } : { taskId: task.id },
            actor,
          );
          if (said && !messages.includes(said)) {
            messages.push(said);
          }
        }
        changed.push(linkToSeries ? "series_links" : "links");
      }
      if (changed.length) {
        recordEvent(
          ctx,
          actor,
          "updated",
          { taskId: task.id, seriesId: task.seriesId },
          { fields: [...new Set(changed)] },
        );
      }
    }
    const updated = input.ids.map((id) => taskRow(ctx, id));
    return { updated, messages };
  });
}

/** Move a task and its subtree to another project, at the end of its top level. */
function moveToProject(ctx: Ctx, task: TaskRow, projectId: string): void {
  ctx.db
    .update(todoTasks)
    .set({
      projectId,
      parentId: null,
      boardColumnId: null,
      sortKey: keyBetween(lastSiblingKey(ctx, projectId, null), null),
      updatedAt: ctx.clock.now,
    })
    .where(eq(todoTasks.id, task.id))
    .run();
  const ids = subtreeOf(ctx, task.id).map((d) => d.task.id);
  if (ids.length) {
    ctx.db
      .update(todoTasks)
      .set({ projectId, boardColumnId: null, updatedAt: ctx.clock.now })
      .where(inArray(todoTasks.id, ids))
      .run();
  }
}

/**
 * Send a task and its subtree to Someday, or bring them back. Someday pauses
 * scheduling and priority without erasing them; coming back clears dates
 * that are now in the past so the task does not return already overdue.
 */
function setSomeday(ctx: Ctx, taskId: string, on: boolean): string[] {
  const messages: string[] = [];
  const root = taskRow(ctx, taskId);
  const all = [root, ...subtreeOf(ctx, taskId).map((d) => d.task)];
  for (const t of all) {
    const patch: Partial<TaskRow> = {
      someday: on ? 1 : 0,
      updatedAt: ctx.clock.now,
    };
    if (!on) {
      const cleared: string[] = [];
      if (t.doOn && t.doOn < ctx.clock.today) {
        patch.doOn = null;
        cleared.push(`do date ${t.doOn}`);
      }
      if (t.dueOn && t.dueOn < ctx.clock.today) {
        patch.dueOn = null;
        patch.dueAt = null;
        cleared.push(`due date ${t.dueOn}`);
      }
      if (cleared.length) {
        messages.push(
          `"${t.title}" is back from Someday; cleared past ${cleared.join(" and ")}.`,
        );
      }
    }
    ctx.db.update(todoTasks).set(patch).where(eq(todoTasks.id, t.id)).run();
    if (t.seriesId) {
      ctx.db
        .update(todoSeries)
        .set({ pausedAt: on ? ctx.clock.now : null, updatedAt: ctx.clock.now })
        .where(eq(todoSeries.id, t.seriesId))
        .run();
    }
    if (on) {
      ctx.db
        .delete(todoTimeBlocks)
        .where(eq(todoTimeBlocks.taskId, t.id))
        .run();
    }
  }
  return messages;
}

// ─── Tasks: complete / reopen / cancel / skip ─────────────────────────────

export type CompleteAction =
  | "complete"
  | "reopen"
  | "cancel"
  | "skip_occurrence";

/**
 * Why a card made from a mail is cancelled: "wont_do" (it will not be done,
 * but the mail mattered) or "not_important" (the mail did not matter after
 * all). Kept in the "cancelled" event; a mail plugin reads it there.
 */
export type CancelReason = "wont_do" | "not_important";

export interface CompleteTasksResult {
  changed: TaskRow[];
  createdInstances: TaskRow[];
  suggestions: string[];
  messages: string[];
}

function shiftedDates(
  ctx: Ctx,
  task: TaskRow,
  nextOccurrenceOn: string,
): Pick<TaskRow, "doOn" | "dueOn" | "dueAt" | "occurrenceOn"> {
  const from = task.occurrenceOn ?? task.doOn ?? task.dueOn ?? ctx.clock.today;
  const shift = daysBetween(from, nextOccurrenceOn);
  const doOn = task.doOn ? addDays(task.doOn, shift) : null;
  const dueOn = task.dueOn ? addDays(task.dueOn, shift) : null;
  const dueAt =
    dueOn && task.dueAt !== null
      ? zonedToEpoch(
          dueOn,
          localTimeAt(task.dueAt, ctx.clock.timeZone),
          ctx.clock.timeZone,
        )
      : null;
  return {
    doOn: doOn ?? (dueOn ? null : nextOccurrenceOn),
    dueOn,
    dueAt,
    occurrenceOn: nextOccurrenceOn,
  };
}

/**
 * The occurrence after `task`'s. `schedule` series keep their calendar and
 * catch up to today (a daily task left five days skips the missed days);
 * `after_completion` series count from the completion day.
 */
function nextOccurrenceFor(
  ctx: Ctx,
  series: SeriesRow,
  task: TaskRow,
): string | null {
  const rule = parseRrule(series.rule);
  if (series.mode === "after_completion") {
    return nextOccurrence(rule, ctx.clock.today, ctx.clock.today);
  }
  let current = task.occurrenceOn ?? task.doOn ?? task.dueOn ?? ctx.clock.today;
  for (let guard = 0; guard < 5000; guard++) {
    const next = nextOccurrence(rule, current, current);
    if (!next || next >= ctx.clock.today) {
      return next;
    }
    current = next;
  }
  return null;
}

function rollSeries(
  ctx: Ctx,
  task: TaskRow,
  actor: TodoActor,
  /**
   * Subtasks the guardian had dropped before this close (cancelled earlier):
   * the next occurrence does not get them back. Subtasks cancelled by the
   * close itself (a cascade) are not in it, so they come back.
   */
  droppedSubtaskIds: ReadonlySet<string> = new Set(),
): TaskRow | null {
  const series = seriesRow(ctx, task.seriesId);
  if (!isSeriesActive(series)) {
    return null;
  }
  // Only the open instance rolls the series forward.
  const otherOpen = ctx.db
    .select()
    .from(todoTasks)
    .where(and(eq(todoTasks.seriesId, series!.id), isNull(todoTasks.deletedAt)))
    .all()
    .some((t) => t.id !== task.id && isOpenStatus(t.status));
  if (otherOpen) {
    return null;
  }
  const rule = parseRrule(series!.rule);
  const instances = ctx.db
    .select({ id: todoTasks.id })
    .from(todoTasks)
    .where(eq(todoTasks.seriesId, series!.id))
    .all().length;
  const next = nextOccurrenceFor(ctx, series!, task);
  if (!next || (rule.count !== undefined && instances >= rule.count)) {
    ctx.db
      .update(todoSeries)
      .set({ endedAt: ctx.clock.now, updatedAt: ctx.clock.now })
      .where(eq(todoSeries.id, series!.id))
      .run();
    return null;
  }
  const row: TaskRow = {
    ...task,
    id: newTodoId("tsk", ctx.clock.now),
    number: null, // a new card: its own number
    notes: null,
    status: "todo",
    boardColumnId: null,
    boardSortKey: null,
    collapsed: 0,
    completedAt: null,
    ...shiftedDates(ctx, task, next),
    sortKey: keyBetween(task.sortKey, nextSiblingKey(ctx, task)),
    source: "automation",
    createdBy: actor.kind,
    deletedAt: null,
    createdAt: ctx.clock.now,
    updatedAt: ctx.clock.now,
  };
  ctx.db.insert(todoTasks).values(row).run();
  for (const name of labelNamesOf(ctx, task.id)) {
    addLabels(ctx, row.id, [name]);
  }
  // Fresh copies of the subtasks, reset to todo.
  const copyChildren = (fromParent: string, toParent: string) => {
    let prev: string | null = null;
    for (const child of childrenOf(ctx, fromParent)) {
      if (droppedSubtaskIds.has(child.id)) {
        continue;
      }
      prev = keyBetween(prev, null);
      const copy: TaskRow = {
        ...child,
        id: newTodoId("tsk", ctx.clock.now),
        number: null,
        parentId: toParent,
        notes: null,
        status: "todo",
        completedAt: null,
        doOn: null,
        dueOn: null,
        dueAt: null,
        boardColumnId: null,
        boardSortKey: null,
        sortKey: prev,
        source: "automation",
        createdAt: ctx.clock.now,
        updatedAt: ctx.clock.now,
      };
      ctx.db.insert(todoTasks).values(copy).run();
      copyChildren(child.id, copy.id);
    }
  };
  copyChildren(task.id, row.id);
  recordEvent(
    ctx,
    actor,
    "instance_created",
    { taskId: row.id, seriesId: series!.id },
    { from: task.id, occurrenceOn: next },
  );
  return row;
}

function nextSiblingKey(ctx: Ctx, task: TaskRow): string | null {
  const row = ctx.db
    .select({ sortKey: todoTasks.sortKey })
    .from(todoTasks)
    .where(
      and(
        eq(todoTasks.projectId, task.projectId),
        task.parentId === null
          ? isNull(todoTasks.parentId)
          : eq(todoTasks.parentId, task.parentId),
        isNull(todoTasks.deletedAt),
        sql`${todoTasks.sortKey} > ${task.sortKey}`,
      ),
    )
    .orderBy(asc(todoTasks.sortKey))
    .limit(1)
    .get();
  return row?.sortKey ?? null;
}

export function completeTasks(
  input: {
    ids: string[];
    action?: CompleteAction;
    cascade?: boolean;
    reason?: CancelReason;
  },
  actor: TodoActor,
  opts: TodoStoreOptions = {},
): CompleteTasksResult {
  const ctx = ctxOf(opts);
  const action = input.action ?? "complete";
  // Closing a summary task is deliberately hard: with open subtasks it
  // needs an explicit `cascade: true` (the guardian confirmed closing them).
  const cascade = input.cascade === true;
  return ctx.db.transaction(() => {
    const result: CompleteTasksResult = {
      changed: [],
      createdInstances: [],
      suggestions: [],
      messages: [],
    };
    const touchedParents = new Set<string>();
    for (const id of input.ids) {
      const task = taskRow(ctx, id);
      if (action === "skip_occurrence") {
        const series = seriesRow(ctx, task.seriesId);
        if (!isSeriesActive(series) || !isOpenStatus(task.status)) {
          throw new TodoInputError(
            `"${task.title}" is not an open repeating task, so there is no occurrence to skip.`,
          );
        }
        const next = nextOccurrenceFor(
          ctx,
          { ...series!, mode: "schedule" },
          task,
        );
        if (!next) {
          throw new TodoInputError(`"${task.title}" has no later occurrence.`);
        }
        ctx.db
          .update(todoTasks)
          .set({ ...shiftedDates(ctx, task, next), updatedAt: ctx.clock.now })
          .where(eq(todoTasks.id, task.id))
          .run();
        recordEvent(
          ctx,
          actor,
          "skipped",
          { taskId: task.id, seriesId: task.seriesId },
          { from: task.occurrenceOn, to: next },
        );
        result.messages.push(`Skipped "${task.title}" to ${next}.`);
        result.changed.push(taskRow(ctx, task.id));
        continue;
      }
      if (action === "reopen") {
        if (isOpenStatus(task.status)) {
          result.changed.push(task);
          continue;
        }
        ctx.db
          .update(todoTasks)
          .set({ status: "todo", completedAt: null, updatedAt: ctx.clock.now })
          .where(eq(todoTasks.id, task.id))
          .run();
        recordEvent(ctx, actor, "reopened", {
          taskId: task.id,
          seriesId: task.seriesId,
        });
        result.changed.push(taskRow(ctx, task.id));
        continue;
      }
      const status: TaskStatus = action === "cancel" ? "cancelled" : "done";
      if (!isOpenStatus(task.status)) {
        result.changed.push(task);
        continue;
      }
      const below = subtreeOf(ctx, task.id);
      const openBelow = below.filter((d) => isOpenStatus(d.task.status)).length;
      // Read before the cascade below marks more of them cancelled.
      const droppedBefore = new Set(
        below
          .filter((d) => d.task.status === "cancelled")
          .map((d) => d.task.id),
      );
      if (openBelow > 0 && !cascade) {
        throw new TodoInputError(
          `"${task.title}" has ${openBelow} open subtask(s). Close them first, or confirm with the guardian and call again with cascade: true to close them all.`,
        );
      }
      ctx.db
        .update(todoTasks)
        .set({ status, completedAt: ctx.clock.now, updatedAt: ctx.clock.now })
        .where(eq(todoTasks.id, task.id))
        .run();
      recordEvent(
        ctx,
        actor,
        status === "done" ? "completed" : "cancelled",
        { taskId: task.id, seriesId: task.seriesId },
        status === "cancelled" && input.reason
          ? { reason: input.reason }
          : undefined,
      );
      if (cascade) {
        const open = subtreeOf(ctx, task.id)
          .map((d) => d.task)
          .filter((t) => isOpenStatus(t.status));
        if (open.length) {
          ctx.db
            .update(todoTasks)
            .set({
              status,
              completedAt: ctx.clock.now,
              updatedAt: ctx.clock.now,
            })
            .where(
              inArray(
                todoTasks.id,
                open.map((t) => t.id),
              ),
            )
            .run();
        }
      } else if (childrenOf(ctx, task.id).some((c) => isOpenStatus(c.status))) {
        result.messages.push(`"${task.title}" still has open subtasks.`);
      }
      const done = taskRow(ctx, task.id);
      result.changed.push(done);
      const instance = rollSeries(ctx, done, actor, droppedBefore);
      if (instance) {
        result.createdInstances.push(instance);
      }
      if (task.parentId) {
        touchedParents.add(task.parentId);
      }
    }
    for (const parentId of touchedParents) {
      const parent = ctx.db
        .select()
        .from(todoTasks)
        .where(eq(todoTasks.id, parentId))
        .get();
      if (
        !parent ||
        parent.deletedAt !== null ||
        !isOpenStatus(parent.status)
      ) {
        continue;
      }
      const children = childrenOf(ctx, parentId);
      if (children.length && children.every((c) => !isOpenStatus(c.status))) {
        result.suggestions.push(
          `All subtasks of "${parent.title}" (${parent.id}) are closed; complete it too?`,
        );
      }
    }
    return result;
  });
}

// ─── Tasks: move ──────────────────────────────────────────────────────────

export interface MoveTasksInput {
  ids: string[];
  parentId?: string | null;
  project?: string;
  column?: string;
  /**
   * Priority-grouped board: the level key (or null for "No priority") of
   * the column the card was dropped on. Sets the priority and the board
   * order only; status is left alone.
   */
  priority?: string | null;
  beforeId?: string;
  afterId?: string;
}

export function moveTasks(
  input: MoveTasksInput,
  actor: TodoActor,
  opts: TodoStoreOptions = {},
): { moved: TaskRow[]; completed: CompleteTasksResult | null } {
  const ctx = ctxOf(opts);
  let toComplete: string[] = [];
  const moved = ctx.db.transaction(() => {
    const moved: TaskRow[] = [];
    let previousKey: string | null = null;
    let previousBoardKey: string | null = null;
    for (const id of input.ids) {
      const task = taskRow(ctx, id);
      let parentId = task.parentId;
      let projectId = task.projectId;
      if (input.parentId !== undefined) {
        if (input.parentId === null) {
          parentId = null;
          if (input.project) {
            projectId = resolveProject(ctx, input.project, false).id;
          }
        } else {
          const parent = taskRow(ctx, input.parentId);
          const descendants = new Set(
            subtreeOf(ctx, task.id).map((d) => d.task.id),
          );
          if (parent.id === task.id || descendants.has(parent.id)) {
            throw new TodoInputError(
              `Cannot move "${task.title}" under itself or one of its subtasks.`,
            );
          }
          parentId = parent.id;
          projectId = parent.projectId;
        }
      } else if (input.project) {
        const project = resolveProject(ctx, input.project, false);
        if (project.id !== task.projectId) {
          parentId = null;
          projectId = project.id;
        }
      }
      const patch: Partial<TaskRow> = {
        parentId,
        projectId,
        updatedAt: ctx.clock.now,
      };
      const neighbour = (ref: string | undefined) => {
        if (!ref) {
          return null;
        }
        const n = taskRow(ctx, ref);
        if (n.parentId !== parentId || n.projectId !== projectId) {
          throw new TodoInputError(
            `${ref} is not a sibling at the target position.`,
          );
        }
        return n;
      };
      const positionChanged =
        parentId !== task.parentId ||
        projectId !== task.projectId ||
        input.beforeId ||
        input.afterId ||
        previousKey;
      const boardDrop = !!input.column || input.priority !== undefined;
      if (!boardDrop && positionChanged) {
        if (previousKey) {
          patch.sortKey = keyBetween(
            previousKey,
            nextKeyAfter(ctx, projectId, parentId, previousKey, task.id),
          );
        } else if (input.beforeId) {
          const before = neighbour(input.beforeId)!;
          patch.sortKey = keyBetween(
            prevKeyBefore(ctx, projectId, parentId, before.sortKey, task.id),
            before.sortKey,
          );
        } else if (input.afterId) {
          const after = neighbour(input.afterId)!;
          patch.sortKey = keyBetween(
            after.sortKey,
            nextKeyAfter(ctx, projectId, parentId, after.sortKey, task.id),
          );
        } else {
          patch.sortKey = keyBetween(
            lastSiblingKey(ctx, projectId, parentId),
            null,
          );
        }
        previousKey = patch.sortKey;
      } else if (parentId !== task.parentId || projectId !== task.projectId) {
        patch.sortKey = keyBetween(
          lastSiblingKey(ctx, projectId, parentId),
          null,
        );
      }
      if (boardDrop) {
        const target = input.column
          ? resolveColumn(ctx, projectId, input.column)
          : null;
        if (target) {
          patch.boardColumnId = target.columnId;
        }
        if (input.priority !== undefined) {
          patch.priorityLevelId =
            input.priority === null
              ? null
              : resolvePriority(ctx, input.priority).id;
        }
        if (input.beforeId || input.afterId) {
          ensureBoardKeys(ctx);
        }
        // One order for every project: a card's place among the cards of
        // its priority level is its relative priority, whatever its project.
        const boardKeys = ctx.db
          .select({ k: todoTasks.boardSortKey })
          .from(todoTasks)
          .where(isNull(todoTasks.deletedAt))
          .all()
          .map((r) => r.k)
          .filter((k): k is string => !!k)
          .sort();
        if (input.beforeId || input.afterId) {
          const ref = taskRow(ctx, (input.beforeId ?? input.afterId)!);
          const refKey =
            ref.boardSortKey ??
            keyBetween(boardKeys[boardKeys.length - 1] ?? null, null);
          const idx = boardKeys.indexOf(refKey);
          patch.boardSortKey = input.beforeId
            ? keyBetween(idx > 0 ? boardKeys[idx - 1] : null, refKey)
            : keyBetween(
                refKey,
                idx >= 0 && idx < boardKeys.length - 1
                  ? boardKeys[idx + 1]
                  : null,
              );
        } else {
          patch.boardSortKey = keyBetween(
            previousBoardKey ?? boardKeys[boardKeys.length - 1] ?? null,
            null,
          );
        }
        previousBoardKey = patch.boardSortKey;
        if (target && isOpenStatus(target.status)) {
          patch.status = target.status;
          patch.completedAt = null;
        } else if (target && isOpenStatus(task.status)) {
          toComplete.push(task.id);
        }
      }
      ctx.db
        .update(todoTasks)
        .set(patch)
        .where(eq(todoTasks.id, task.id))
        .run();
      if (projectId !== task.projectId) {
        const ids = subtreeOf(ctx, task.id).map((d) => d.task.id);
        if (ids.length) {
          ctx.db
            .update(todoTasks)
            .set({ projectId, boardColumnId: null, updatedAt: ctx.clock.now })
            .where(inArray(todoTasks.id, ids))
            .run();
        }
      }
      recordEvent(
        ctx,
        actor,
        "moved",
        { taskId: task.id, seriesId: task.seriesId },
        { parentId, projectId, column: input.column, priority: input.priority },
      );
      moved.push(taskRow(ctx, task.id));
    }
    return moved;
  });
  let completed: CompleteTasksResult | null = null;
  if (toComplete.length) {
    const target = resolveColumn(ctx, moved[0]!.projectId, input.column!);
    completed = completeTasks(
      {
        ids: toComplete,
        action: target.status === "cancelled" ? "cancel" : "complete",
      },
      actor,
      opts,
    );
    toComplete = [];
  }
  return { moved: input.ids.map((id) => taskRow(ctx, id)), completed };
}

/**
 * Gives every card a board key of its own, in the order the boards show them
 * (board key, else outline key), across all projects. Cards never dropped on
 * a board have none, and a drop placed before or after one of them could not
 * find its neighbour: the card landed at the wrong place. Keys used to be
 * handed out per project, so two projects could hold the same key; those are
 * handed out again here, once, keeping each project's own order.
 */
function ensureBoardKeys(ctx: Ctx): void {
  const rows = ctx.db
    .select({
      id: todoTasks.id,
      projectId: todoTasks.projectId,
      board: todoTasks.boardSortKey,
      outline: todoTasks.sortKey,
    })
    .from(todoTasks)
    .where(isNull(todoTasks.deletedAt))
    .all();
  const distinct = new Set(rows.map((r) => r.board));
  if (rows.every((r) => r.board) && distinct.size === rows.length) {
    return;
  }
  const order = (r: (typeof rows)[number]) =>
    [r.board ?? r.outline, r.projectId, r.id] as const;
  rows.sort((a, b) => {
    const [x, y] = [order(a), order(b)];
    for (let i = 0; i < x.length; i++) {
      if (x[i] !== y[i]) {
        return x[i]! < y[i]! ? -1 : 1;
      }
    }
    return 0;
  });
  const keys = keysAfter(null, rows.length);
  rows.forEach((r, i) => {
    if (r.board === keys[i]) {
      return;
    }
    ctx.db
      .update(todoTasks)
      .set({ boardSortKey: keys[i] })
      .where(eq(todoTasks.id, r.id))
      .run();
  });
}

function prevKeyBefore(
  ctx: Ctx,
  projectId: string,
  parentId: string | null,
  key: string,
  excludeId: string,
): string | null {
  const row = ctx.db
    .select({ sortKey: todoTasks.sortKey })
    .from(todoTasks)
    .where(
      and(
        eq(todoTasks.projectId, projectId),
        parentId === null
          ? isNull(todoTasks.parentId)
          : eq(todoTasks.parentId, parentId),
        isNull(todoTasks.deletedAt),
        sql`${todoTasks.sortKey} < ${key}`,
        sql`${todoTasks.id} != ${excludeId}`,
      ),
    )
    .orderBy(sql`${todoTasks.sortKey} DESC`)
    .limit(1)
    .get();
  return row?.sortKey ?? null;
}

function nextKeyAfter(
  ctx: Ctx,
  projectId: string,
  parentId: string | null,
  key: string,
  excludeId: string,
): string | null {
  const row = ctx.db
    .select({ sortKey: todoTasks.sortKey })
    .from(todoTasks)
    .where(
      and(
        eq(todoTasks.projectId, projectId),
        parentId === null
          ? isNull(todoTasks.parentId)
          : eq(todoTasks.parentId, parentId),
        isNull(todoTasks.deletedAt),
        sql`${todoTasks.sortKey} > ${key}`,
        sql`${todoTasks.id} != ${excludeId}`,
      ),
    )
    .orderBy(asc(todoTasks.sortKey))
    .limit(1)
    .get();
  return row?.sortKey ?? null;
}

function resolveColumn(
  ctx: Ctx,
  projectId: string,
  ref: string,
): { columnId: string | null; status: TaskStatus } {
  const project = ctx.db
    .select()
    .from(todoProjects)
    .where(eq(todoProjects.id, projectId))
    .get()!;
  if (project.boardMode === "custom") {
    const columns = ctx.db
      .select()
      .from(todoBoardColumns)
      .where(eq(todoBoardColumns.projectId, projectId))
      .all();
    const col = columns.find(
      (c) => c.id === ref || c.name.toLowerCase() === ref.trim().toLowerCase(),
    );
    if (!col) {
      throw new TodoInputError(
        `Project "${project.name}" has no column "${ref}". Columns: ${columns.map((c) => c.name).join(", ")}.`,
      );
    }
    return { columnId: col.id, status: col.mapsToStatus };
  }
  const status = ref
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (!isOneOf(TASK_STATUSES, status)) {
    throw new TodoInputError(
      `Column must be a status: ${TASK_STATUSES.join(", ")}.`,
    );
  }
  return { columnId: null, status };
}

// ─── Tasks: delete / restore ──────────────────────────────────────────────

export function deleteTasks(
  input: { ids: string[]; cascade?: boolean },
  actor: TodoActor,
  opts: TodoStoreOptions = {},
): { deleted: number } {
  const ctx = ctxOf(opts);
  return ctx.db.transaction(() => {
    let deleted = 0;
    for (const id of input.ids) {
      const task = taskRow(ctx, id);
      const subtree = subtreeOf(ctx, task.id);
      if (input.cascade === false) {
        // Children move up to the deleted task's place.
        let prev = task.sortKey;
        const next = nextSiblingKey(ctx, task);
        for (const child of childrenOf(ctx, task.id)) {
          prev = keyBetween(prev, next);
          ctx.db
            .update(todoTasks)
            .set({
              parentId: task.parentId,
              sortKey: prev,
              updatedAt: ctx.clock.now,
            })
            .where(eq(todoTasks.id, child.id))
            .run();
        }
        ctx.db
          .update(todoTasks)
          .set({ deletedAt: ctx.clock.now, updatedAt: ctx.clock.now })
          .where(eq(todoTasks.id, task.id))
          .run();
        deleted += 1;
      } else {
        const ids = [task.id, ...subtree.map((d) => d.task.id)];
        ctx.db
          .update(todoTasks)
          .set({ deletedAt: ctx.clock.now, updatedAt: ctx.clock.now })
          .where(inArray(todoTasks.id, ids))
          .run();
        deleted += ids.length;
      }
      recordEvent(
        ctx,
        actor,
        "deleted",
        { taskId: task.id, seriesId: task.seriesId },
        { cascade: input.cascade !== false },
      );
    }
    return { deleted };
  });
}

export function restoreTask(
  id: string,
  actor: TodoActor,
  opts: TodoStoreOptions = {},
): { restored: number } {
  const ctx = ctxOf(opts);
  return ctx.db.transaction(() => {
    const task = ctx.db
      .select()
      .from(todoTasks)
      .where(eq(todoTasks.id, id))
      .get();
    if (!task || task.deletedAt === null) {
      throw new TodoNotFoundError(`No deleted task with id ${id}.`);
    }
    // Restore everything deleted in the same operation (same timestamp).
    const sameBatch = ctx.db
      .select()
      .from(todoTasks)
      .where(eq(todoTasks.deletedAt, task.deletedAt))
      .all();
    const byParent = new Map<string, TaskRow[]>();
    for (const t of sameBatch) {
      if (t.parentId) {
        byParent.set(t.parentId, [...(byParent.get(t.parentId) ?? []), t]);
      }
    }
    const ids: string[] = [];
    const walk = (t: TaskRow) => {
      ids.push(t.id);
      for (const c of byParent.get(t.id) ?? []) {
        walk(c);
      }
    };
    walk(task);
    ctx.db
      .update(todoTasks)
      .set({ deletedAt: null, updatedAt: ctx.clock.now })
      .where(inArray(todoTasks.id, ids))
      .run();
    // A task whose parent is still deleted (or was purged) would be live but
    // unreachable in the outline: it comes back at the top of its project.
    if (task.parentId) {
      const parent = ctx.db
        .select({ deletedAt: todoTasks.deletedAt })
        .from(todoTasks)
        .where(eq(todoTasks.id, task.parentId))
        .get();
      if (!parent || parent.deletedAt !== null) {
        ctx.db
          .update(todoTasks)
          .set({
            parentId: null,
            sortKey: keyBetween(
              lastSiblingKey(ctx, task.projectId, null),
              null,
            ),
          })
          .where(eq(todoTasks.id, task.id))
          .run();
      }
    }
    // New keys ignore deleted tasks, so a sibling created meanwhile can hold
    // a restored task's key: move the restored one just after it.
    for (const restoredId of ids) {
      const row = taskRow(ctx, restoredId);
      const twin = ctx.db
        .select({ id: todoTasks.id })
        .from(todoTasks)
        .where(
          and(
            eq(todoTasks.projectId, row.projectId),
            row.parentId === null
              ? isNull(todoTasks.parentId)
              : eq(todoTasks.parentId, row.parentId),
            isNull(todoTasks.deletedAt),
            eq(todoTasks.sortKey, row.sortKey),
            sql`${todoTasks.id} != ${row.id}`,
          ),
        )
        .get();
      if (twin) {
        ctx.db
          .update(todoTasks)
          .set({
            sortKey: keyBetween(
              row.sortKey,
              nextKeyAfter(
                ctx,
                row.projectId,
                row.parentId,
                row.sortKey,
                row.id,
              ),
            ),
          })
          .where(eq(todoTasks.id, row.id))
          .run();
      }
    }
    recordEvent(ctx, actor, "restored", {
      taskId: task.id,
      seriesId: task.seriesId,
    });
    return { restored: ids.length };
  });
}

/** Permanently remove tasks soft-deleted more than `olderThanMs` ago. */
export function purgeDeletedTasks(
  olderThanMs: number,
  opts: TodoStoreOptions = {},
): number {
  const ctx = ctxOf(opts);
  const cutoff = ctx.clock.now - olderThanMs;
  return ctx.db.transaction(() => {
    const ids = ctx.db
      .select({ id: todoTasks.id })
      .from(todoTasks)
      .where(
        sql`${todoTasks.deletedAt} IS NOT NULL AND ${todoTasks.deletedAt} < ${cutoff}`,
      )
      .all()
      .map((r) => r.id);
    if (!ids.length) {
      return 0;
    }
    ctx.db
      .delete(todoTaskLinks)
      .where(inArray(todoTaskLinks.taskId, ids))
      .run();
    ctx.db.delete(todoTasks).where(inArray(todoTasks.id, ids)).run();
    return ids.length;
  });
}

/** Q12: a deleted conversation leaves no dangling origin link. */
export function clearOriginConversation(
  conversationId: string,
  opts: TodoStoreOptions = {},
): number {
  const db = opts.db ?? getTasksDb();
  const count = db
    .select({ id: todoTasks.id })
    .from(todoTasks)
    .where(eq(todoTasks.originConversationId, conversationId))
    .all().length;
  if (count) {
    db.update(todoTasks)
      .set({ originConversationId: null })
      .where(eq(todoTasks.originConversationId, conversationId))
      .run();
  }
  return count;
}

export function setDayStartHour(
  hour: number,
  opts: TodoStoreOptions = {},
): void {
  if (!Number.isInteger(hour) || hour < 0 || hour > 12) {
    throw new TodoInputError("The day can start between 00:00 and 12:00.");
  }
  writeSetting(opts.db ?? getTasksDb(), "day_start_hour", String(hour));
}

// ─── Converting between tasks and projects ────────────────────────────────

/**
 * Turn a top-level task into a project: a project named after it is created
 * and the task's subtasks become the project's top-level tasks. A task with
 * notes or a repeat rule is refused, so nothing is silently lost.
 */
export function convertTaskToProject(
  taskId: string,
  actor: TodoActor,
  opts: TodoStoreOptions = {},
): { project: ProjectRow; moved: number } {
  const ctx = ctxOf(opts);
  return ctx.db.transaction(() => {
    const task = taskRow(ctx, taskId);
    if (task.parentId) {
      throw new TodoInputError(
        `"${task.title}" is a subtask; move it to the top level first.`,
      );
    }
    if (task.seriesId) {
      throw new TodoInputError(
        `"${task.title}" repeats; a repeating task cannot become a project.`,
      );
    }
    if (task.notes?.trim()) {
      throw new TodoInputError(
        `"${task.title}" has notes; move them to a subtask first so they are not lost.`,
      );
    }
    const project = insertProject(ctx, { name: task.title });
    const children = childrenOf(ctx, task.id);
    for (const child of children) {
      ctx.db
        .update(todoTasks)
        .set({ parentId: null, updatedAt: ctx.clock.now })
        .where(eq(todoTasks.id, child.id))
        .run();
    }
    const subtree = [
      ...children.map((c) => c.id),
      ...children.flatMap((c) => subtreeOf(ctx, c.id).map((d) => d.task.id)),
    ];
    if (subtree.length) {
      ctx.db
        .update(todoTasks)
        .set({
          projectId: project.id,
          boardColumnId: null,
          updatedAt: ctx.clock.now,
        })
        .where(inArray(todoTasks.id, subtree))
        .run();
    }
    ctx.db
      .update(todoTasks)
      .set({ deletedAt: ctx.clock.now, updatedAt: ctx.clock.now })
      .where(eq(todoTasks.id, task.id))
      .run();
    recordEvent(
      ctx,
      actor,
      "converted_to_project",
      { taskId: task.id },
      { projectId: project.id },
    );
    return { project, moved: subtree.length };
  });
}

/**
 * Turn a project into a summary task: a top-level task named after it is
 * created in `targetProject` (the Inbox by default), the project's tasks are
 * nested under it, and the project is archived.
 */
export function convertProjectToTask(
  projectRef: string,
  targetProject: string | undefined,
  actor: TodoActor,
  opts: TodoStoreOptions = {},
): { task: TaskRow; moved: number } {
  const ctx = ctxOf(opts);
  return ctx.db.transaction(() => {
    const project = findProject(ctx.db, projectRef);
    if (!project) {
      throw new TodoNotFoundError(`No project "${projectRef}".`);
    }
    if (project.isInbox) {
      throw new TodoInputError("The Inbox cannot become a task.");
    }
    const target = resolveProject(ctx, targetProject, false);
    if (target.id === project.id) {
      throw new TodoInputError("Choose another project to hold the new task.");
    }
    const parent: TaskRow = {
      id: newTodoId("tsk", ctx.clock.now),
      number: null,
      projectId: target.id,
      parentId: null,
      title: project.name,
      notes: null,
      status: "todo",
      boardColumnId: null,
      priorityLevelId: null,
      someday: 0,
      doOn: null,
      dueOn: null,
      dueAt: null,
      estimateMinutes: null,
      seriesId: null,
      occurrenceOn: null,
      sortKey: keyBetween(lastSiblingKey(ctx, target.id, null), null),
      boardSortKey: null,
      collapsed: 0,
      completedAt: null,
      source: actor.source,
      createdBy: actor.kind,
      originConversationId: actor.conversationId ?? null,
      onComplete: null,
      deletedAt: null,
      createdAt: ctx.clock.now,
      updatedAt: ctx.clock.now,
    };
    ctx.db.insert(todoTasks).values(parent).run();
    const tasks = ctx.db
      .select()
      .from(todoTasks)
      .where(
        and(eq(todoTasks.projectId, project.id), isNull(todoTasks.deletedAt)),
      )
      .all();
    for (const t of tasks) {
      ctx.db
        .update(todoTasks)
        .set({
          projectId: target.id,
          parentId: t.parentId ?? parent.id,
          boardColumnId: null,
          updatedAt: ctx.clock.now,
        })
        .where(eq(todoTasks.id, t.id))
        .run();
    }
    ctx.db
      .update(todoProjects)
      .set({ archivedAt: ctx.clock.now, updatedAt: ctx.clock.now })
      .where(eq(todoProjects.id, project.id))
      .run();
    recordEvent(
      ctx,
      actor,
      "converted_to_task",
      { taskId: parent.id },
      { projectId: project.id },
    );
    return { task: parent, moved: tasks.length };
  });
}
