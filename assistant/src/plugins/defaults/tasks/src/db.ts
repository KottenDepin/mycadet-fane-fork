/**
 * The plugin-owned task database: `tasks.sqlite` in the plugin's storage
 * directory (`<workspace>/plugins-data/default-tasks/`). Plugins own their
 * state (see `plugins/__tests__/plugin-state-boundary-guard.test.ts`), so the
 * schema lives here and is applied with `PRAGMA user_version` steps rather
 * than through the assistant's global migration chain.
 *
 * The `init` hook opens the file with the storage dir bootstrap hands it;
 * anything that needs the store earlier (a tool call racing startup, a CLI
 * process) opens the same default path lazily.
 */

import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { Database } from "bun:sqlite";

import { type BunSQLiteDatabase, drizzle } from "drizzle-orm/bun-sqlite";

import { getWorkspaceDir } from "../../../../util/layout.js";
import { tasksSchema } from "./schema.js";

export type TasksDb = BunSQLiteDatabase<typeof tasksSchema>;

export const TASKS_DB_FILENAME = "tasks.sqlite";

/** Ordered schema steps; index + 1 is the `user_version` after the step. */
const MIGRATIONS: string[] = [
  /* v1: initial task store */ /*sql*/ `
  CREATE TABLE IF NOT EXISTS todo_projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT,
    icon TEXT,
    parent_project_id TEXT,
    board_mode TEXT NOT NULL DEFAULT 'status',
    sort_key TEXT NOT NULL,
    is_inbox INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_todo_projects_sort ON todo_projects (sort_key);

  CREATE TABLE IF NOT EXISTS todo_board_columns (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES todo_projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sort_key TEXT NOT NULL,
    maps_to_status TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_todo_board_columns_project ON todo_board_columns (project_id);

  CREATE TABLE IF NOT EXISTS todo_priority_levels (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    rank INTEGER NOT NULL,
    color TEXT,
    is_default INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS todo_series (
    id TEXT PRIMARY KEY,
    rule TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'schedule',
    notes TEXT,
    paused_at INTEGER,
    ended_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS todo_tasks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES todo_projects(id),
    parent_id TEXT,
    title TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'todo',
    board_column_id TEXT,
    priority_level_id TEXT,
    someday INTEGER NOT NULL DEFAULT 0,
    do_on TEXT,
    due_on TEXT,
    due_at INTEGER,
    estimate_minutes INTEGER,
    series_id TEXT,
    occurrence_on TEXT,
    sort_key TEXT NOT NULL,
    board_sort_key TEXT,
    collapsed INTEGER NOT NULL DEFAULT 0,
    completed_at INTEGER,
    source TEXT NOT NULL DEFAULT 'chat',
    created_by TEXT NOT NULL DEFAULT 'guardian',
    origin_conversation_id TEXT,
    on_complete TEXT,
    deleted_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_todo_tasks_tree ON todo_tasks (project_id, parent_id, sort_key);
  CREATE INDEX IF NOT EXISTS idx_todo_tasks_do_on ON todo_tasks (do_on);
  CREATE INDEX IF NOT EXISTS idx_todo_tasks_due_on ON todo_tasks (due_on);
  CREATE INDEX IF NOT EXISTS idx_todo_tasks_series ON todo_tasks (series_id, occurrence_on);
  CREATE INDEX IF NOT EXISTS idx_todo_tasks_origin_conversation ON todo_tasks (origin_conversation_id);

  CREATE TABLE IF NOT EXISTS todo_task_links (
    id TEXT PRIMARY KEY,
    task_id TEXT,
    series_id TEXT,
    kind TEXT NOT NULL,
    provider TEXT,
    external_id TEXT,
    thread_id TEXT,
    account TEXT,
    url TEXT,
    title TEXT,
    meta TEXT,
    attachment_id TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_todo_task_links_task ON todo_task_links (task_id);
  CREATE INDEX IF NOT EXISTS idx_todo_task_links_series ON todo_task_links (series_id);

  CREATE TABLE IF NOT EXISTS todo_time_blocks (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES todo_tasks(id) ON DELETE CASCADE,
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    calendar_provider TEXT,
    calendar_id TEXT,
    calendar_event_id TEXT,
    state TEXT NOT NULL DEFAULT 'planned',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_todo_time_blocks_task ON todo_time_blocks (task_id);

  CREATE TABLE IF NOT EXISTS todo_labels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS todo_task_labels (
    task_id TEXT NOT NULL REFERENCES todo_tasks(id) ON DELETE CASCADE,
    label_id TEXT NOT NULL REFERENCES todo_labels(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, label_id)
  );

  CREATE TABLE IF NOT EXISTS todo_events (
    id TEXT PRIMARY KEY,
    task_id TEXT,
    series_id TEXT,
    kind TEXT NOT NULL,
    actor TEXT NOT NULL,
    conversation_id TEXT,
    data TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_todo_events_task ON todo_events (task_id);
  CREATE INDEX IF NOT EXISTS idx_todo_events_created ON todo_events (created_at);

  CREATE TABLE IF NOT EXISTS todo_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  /* v2: calendars and hours (T4a) */ /*sql*/ `
  CREATE TABLE IF NOT EXISTS todo_calendars (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    account TEXT NOT NULL,
    external_id TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT,
    use_for_busy INTEGER NOT NULL DEFAULT 1,
    use_for_blocks INTEGER NOT NULL DEFAULT 0,
    is_default_target INTEGER NOT NULL DEFAULT 0,
    time_map_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_todo_calendars_ref
    ON todo_calendars (provider, account, external_id);

  CREATE TABLE IF NOT EXISTS todo_time_maps (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    windows TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  ALTER TABLE todo_projects ADD COLUMN target_calendar_id TEXT;
  ALTER TABLE todo_projects ADD COLUMN time_map_id TEXT;
  ALTER TABLE todo_projects ADD COLUMN block_show_as TEXT NOT NULL DEFAULT 'busy';
  `,
  /* v3: card numbers (#142), short enough to say or type */ /*sql*/ `
  ALTER TABLE todo_tasks ADD COLUMN number INTEGER;
  UPDATE todo_tasks SET number = (
    SELECT count(*) FROM todo_tasks older
    WHERE older.created_at < todo_tasks.created_at
       OR (older.created_at = todo_tasks.created_at AND older.id <= todo_tasks.id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_todo_tasks_number ON todo_tasks (number);
  INSERT OR REPLACE INTO todo_settings (key, value)
    VALUES ('next_task_number', (SELECT coalesce(max(number), 0) + 1 FROM todo_tasks));
  -- Every new task takes the next number; a number is never given twice,
  -- even after its task is deleted for good.
  CREATE TRIGGER IF NOT EXISTS trg_todo_tasks_number
  AFTER INSERT ON todo_tasks WHEN NEW.number IS NULL
  BEGIN
    UPDATE todo_tasks
      SET number = (SELECT CAST(value AS INTEGER) FROM todo_settings WHERE key = 'next_task_number')
      WHERE id = NEW.id;
    UPDATE todo_settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'next_task_number';
  END;
  `,
];

export const TASKS_SCHEMA_VERSION = MIGRATIONS.length;

/** Thrown when the file was written by a newer Tasks schema than this code. */
export class TasksSchemaTooNewError extends Error {
  constructor(readonly found: number) {
    super(
      `The Tasks data was written by a newer version of Cadet (schema v${found}, this version knows v${MIGRATIONS.length}). Update Cadet to open it; the data is left untouched.`,
    );
    this.name = "TasksSchemaTooNewError";
  }
}

function userVersion(sqlite: Database): number {
  return (
    sqlite.query<{ user_version: number }, []>("PRAGMA user_version").get()
      ?.user_version ?? 0
  );
}

/** SQL string literal for a file path. */
function sqlPath(path: string): string {
  return `'${path.replaceAll("'", "''")}'`;
}

function migrate(sqlite: Database, path: string): void {
  let version = userVersion(sqlite);
  if (version > MIGRATIONS.length) {
    // Opened by an older Cadet after a newer one upgraded the file (e.g. a
    // rollback). Writing with the old code could damage the newer data.
    throw new TasksSchemaTooNewError(version);
  }
  if (version > 0 && version < MIGRATIONS.length && path !== ":memory:") {
    // Keep a copy of the data as it was before the schema upgrade.
    const backup = `${path}.before-v${MIGRATIONS.length}.bak`;
    if (!existsSync(backup)) {
      sqlite.exec(`VACUUM INTO ${sqlPath(backup)}`);
    }
  }
  while (version < MIGRATIONS.length) {
    const step = MIGRATIONS[version]!;
    sqlite.transaction(() => {
      sqlite.exec(step);
      sqlite.exec(`PRAGMA user_version = ${version + 1}`);
    })();
    version += 1;
  }
}

/** Open (creating if needed) a task database at `path` (or `:memory:`). */
export function createTasksDb(path: string): { db: TasksDb; sqlite: Database } {
  const sqlite = new Database(path, { create: true });
  try {
    // Check before any write (even the journal mode) so a newer store is
    // left byte-for-byte untouched.
    const found = userVersion(sqlite);
    if (found > MIGRATIONS.length) {
      throw new TasksSchemaTooNewError(found);
    }
    if (path !== ":memory:") {
      sqlite.exec("PRAGMA journal_mode=WAL");
    }
    sqlite.exec("PRAGMA foreign_keys = ON");
    sqlite.exec("PRAGMA busy_timeout = 5000");
    migrate(sqlite, path);
  } catch (err) {
    sqlite.close();
    throw err;
  }
  return { db: drizzle(sqlite, { schema: tasksSchema }), sqlite };
}

let current: { db: TasksDb; sqlite: Database; path: string } | null = null;

/** Open the store in `storageDir`. Called by the plugin's `init` hook. */
export function openTasksStore(storageDir: string): TasksDb {
  const path = join(storageDir, TASKS_DB_FILENAME);
  if (current?.path === path) {
    return current.db;
  }
  closeTasksStore();
  mkdirSync(storageDir, { recursive: true });
  const opened = createTasksDb(path);
  current = { ...opened, path };
  return opened.db;
}

/** Close the store. Called by the plugin's `shutdown` hook. */
export function closeTasksStore(): void {
  if (current) {
    try {
      current.sqlite.close();
    } catch {
      // Already closed.
    }
    current = null;
  }
}

/** The default storage dir bootstrap gives first-party default plugins. */
export function defaultTasksStorageDir(): string {
  return join(getWorkspaceDir(), "plugins-data", "default-tasks");
}

/** The open store, opening the default location on first use. */
export function getTasksDb(): TasksDb {
  return current?.db ?? openTasksStore(defaultTasksStorageDir());
}

export const BACKUP_DIR_NAME = "backups";
export const BACKUPS_KEPT = 7;

/**
 * Write a daily copy of the open store to `backups/tasks-YYYY-MM-DD.sqlite`
 * next to it, once per day, keeping the last {@link BACKUPS_KEPT}. Returns
 * the file written, or null when today's copy already exists.
 */
export function backupTasksStore(now = Date.now()): string | null {
  if (!current || current.path === ":memory:") {
    return null;
  }
  const dir = join(dirname(current.path), BACKUP_DIR_NAME);
  mkdirSync(dir, { recursive: true });
  const day = new Date(now).toISOString().slice(0, 10);
  const file = join(dir, `tasks-${day}.sqlite`);
  if (existsSync(file)) {
    return null;
  }
  current.sqlite.exec(`VACUUM INTO ${sqlPath(file)}`);
  const copies = readdirSync(dir)
    .filter((name) => /^tasks-\d{4}-\d{2}-\d{2}\.sqlite$/.test(name))
    .sort();
  for (const old of copies.slice(
    0,
    Math.max(0, copies.length - BACKUPS_KEPT),
  )) {
    rmSync(join(dir, old), { force: true });
  }
  return file;
}
