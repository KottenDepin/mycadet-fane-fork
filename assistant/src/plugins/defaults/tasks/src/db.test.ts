/**
 * Upgrade safety for the plugin-owned task store. `fixtures/tasks-v1.sql`
 * is a real store written by the first released schema (v1); it must never
 * be edited. Every later schema step has to open it without losing data.
 */
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";

import {
  BACKUPS_KEPT,
  backupTasksStore,
  closeTasksStore,
  openTasksStore,
  TASKS_DB_FILENAME,
  TASKS_SCHEMA_VERSION,
  TasksSchemaTooNewError,
} from "./db.js";
import { exportTasksData } from "./export.js";
import { getTaskDetail } from "./store.js";
import type { TodoStoreOptions } from "./types.js";
import { listView } from "./views.js";

const FIXTURE_V1 = join(import.meta.dir, "fixtures", "tasks-v1.sql");
const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "tasks-upgrade-"));
  dirs.push(dir);
  return dir;
}

/** A storage dir holding the frozen v1 store. */
function v1Store(): string {
  const dir = tempDir();
  const sqlite = new Database(join(dir, TASKS_DB_FILENAME), { create: true });
  sqlite.exec(readFileSync(FIXTURE_V1, "utf8"));
  sqlite.close();
  return dir;
}

afterEach(() => {
  closeTasksStore();
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("task store upgrades", () => {
  test("the frozen v1 store opens with the current code and keeps its data", () => {
    const dir = v1Store();
    const db = openTasksStore(dir);
    const opts: TodoStoreOptions = {
      db,
      clock: {
        now: Date.parse("2026-12-01T10:00:00Z"),
        timeZone: "Europe/Paris",
        dayStartHour: 5,
        today: "2026-12-01",
      },
    };

    const exported = exportTasksData(db);
    expect(exported.schemaVersion).toBe(TASKS_SCHEMA_VERSION);
    expect(exported.counts.tasks).toBe(7);
    expect(exported.counts.projects).toBe(2);
    expect(exported.counts.series).toBe(1);
    expect(exported.counts.taskLinks).toBe(1);

    const outline = listView({ view: "outline" }, opts);
    const titles = outline.groups.flatMap((g) =>
      g.items.map((t) => t.task.title),
    );
    expect(titles).toEqual(
      expect.arrayContaining([
        "Launch site",
        "Write copy",
        "Client review",
        "Buy milk",
      ]),
    );

    const launch = outline.groups
      .flatMap((g) => g.items)
      .find((t) => t.task.title === "Launch site")!;
    const detail = getTaskDetail(launch.task.id, opts);
    expect(detail.project.name).toBe("Website");
    expect(detail.task.notes).toBe("Keep it simple");
    expect(detail.task.estimateMinutes).toBe(120);
    expect(detail.subtree.map((d) => d.task.title)).toEqual([
      "Write copy",
      "Client review",
    ]);

    const someday = listView({ view: "someday" }, opts);
    expect(
      someday.groups.flatMap((g) => g.items).map((t) => t.task.title),
    ).toContain("Idea: newsletter");
  });

  test("an older store gets card numbers in creation order, then counts on", () => {
    const dir = v1Store();
    openTasksStore(dir);
    closeTasksStore();
    const sqlite = new Database(join(dir, TASKS_DB_FILENAME));
    const rows = sqlite
      .query<
        { number: number },
        []
      >("SELECT number FROM todo_tasks ORDER BY created_at, id")
      .all();
    expect(rows.map((r) => r.number)).toEqual(rows.map((_, i) => i + 1));
    sqlite.exec(
      `INSERT INTO todo_tasks (id, project_id, title, sort_key, created_at, updated_at)
       SELECT 'tsk_new', project_id, 'New', 'zz', 1, 1 FROM todo_tasks LIMIT 1`,
    );
    const added = sqlite
      .query<
        { number: number },
        []
      >("SELECT number FROM todo_tasks WHERE id = 'tsk_new'")
      .get()!;
    sqlite.close();
    expect(added.number).toBe(rows.length + 1);
  });

  test("reopening a current store changes nothing and makes no pre-upgrade copy", () => {
    const dir = v1Store();
    openTasksStore(dir);
    closeTasksStore();
    openTasksStore(dir);
    const copies = readdirSync(dir).filter((f) => f.endsWith(".bak"));
    // A copy exists only if the fixture was older than the current schema.
    expect(copies.length).toBe(TASKS_SCHEMA_VERSION > 1 ? 1 : 0);
  });

  test("a store written by a newer schema is refused and left untouched", () => {
    const dir = v1Store();
    const path = join(dir, TASKS_DB_FILENAME);
    const sqlite = new Database(path);
    sqlite.exec(`PRAGMA user_version = ${TASKS_SCHEMA_VERSION + 1}`);
    sqlite.close();
    const before = readFileSync(path);

    expect(() => openTasksStore(dir)).toThrow(TasksSchemaTooNewError);
    expect(readFileSync(path).equals(before)).toBe(true);
  });
});

describe("daily backups", () => {
  test("one copy per day, keeping the last few", () => {
    const dir = v1Store();
    openTasksStore(dir);
    const day = (d: number) =>
      Date.parse(`2026-12-${String(d).padStart(2, "0")}T12:00:00Z`);

    const first = backupTasksStore(day(1));
    expect(first && existsSync(first)).toBe(true);
    expect(backupTasksStore(day(1))).toBeNull();

    for (let d = 2; d <= BACKUPS_KEPT + 3; d++) {
      backupTasksStore(day(d));
    }
    const copies = readdirSync(join(dir, "backups")).sort();
    expect(copies).toHaveLength(BACKUPS_KEPT);
    expect(copies.at(-1)).toBe(
      `tasks-2026-12-${String(BACKUPS_KEPT + 3).padStart(2, "0")}.sqlite`,
    );

    // A backup is a complete store that opens on its own.
    const copy = new Database(join(dir, "backups", copies.at(-1)!));
    expect(
      copy
        .query<{ n: number }, []>("SELECT count(*) AS n FROM todo_tasks")
        .get()!.n,
    ).toBe(7);
    copy.close();
  });
});
