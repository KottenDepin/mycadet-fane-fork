/**
 * The Tasks REST routes against the plugin-owned database file, opened the
 * way the plugin's `init` hook opens it, as the Tasks view and the widget
 * writers will call them.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

import {
  BadRequestError,
  NotFoundError,
} from "../../../../runtime/routes/errors.js";
import type { RouteHandlerArgs } from "../../../../runtime/routes/types.js";
import { openTasksStore } from "../src/db.js";
import { ROUTES } from "../src/routes.js";

openTasksStore(mkdtempSync(join(tmpdir(), "tasks-routes-")));

function call(operationId: string, args: RouteHandlerArgs = {}): unknown {
  const route = ROUTES.find((r) => r.operationId === operationId);
  if (!route) {
    throw new Error(`no route ${operationId}`);
  }
  return route.handler(args);
}

describe("tasks routes", () => {
  test("create, view, update, batch-complete and widget snapshot", () => {
    const created = call("createTodoTasks", {
      body: {
        project: "Routes test",
        create_project: true,
        tasks: [
          {
            title: "Write tests",
            do_on: "today",
            subtasks: [{ title: "Edge cases" }],
          },
        ],
      },
    }) as { ids: string[] };
    expect(created.ids).toHaveLength(2);
    const [parentId, childId] = created.ids as [string, string];

    const today = call("listTodoView", { pathParams: { view: "today" } }) as {
      groups: { key: string; items: { task: { id: string } }[] }[];
    };
    expect(
      today.groups.find((g) => g.key === "today")!.items.map((i) => i.task.id),
    ).toContain(parentId);

    call("updateTodoTask", {
      pathParams: { id: childId },
      body: { set: { status: "in_progress" } },
    });
    const detail = call("getTodoTask", { pathParams: { id: parentId } }) as {
      subtree: { task: { status: string } }[];
      history: unknown[];
    };
    expect(detail.subtree[0]!.task.status).toBe("in_progress");
    expect(detail.history.length).toBeGreaterThan(0);

    // A widget outbox drain: one real tick and one for a task that is gone.
    const batch = call("batchTodoTasks", {
      body: {
        source: "widget",
        skip_missing: true,
        ops: [
          { op: "complete", ids: [parentId], cascade: true },
          { op: "complete", ids: ["tsk_gone"] },
        ],
      },
    }) as { results: { ok: boolean; skipped?: boolean }[] };
    expect(batch.results.map((r) => r.ok)).toEqual([true, false]);
    expect(batch.results[1]!.skipped).toBe(true);

    const snapshot = call("getTodoWidgetSnapshot") as {
      schemaVersion: number;
      counts: { doneToday: number };
      tasks: Record<string, unknown>;
    };
    expect(snapshot.schemaVersion).toBe(1);
    expect(snapshot.counts.doneToday).toBeGreaterThanOrEqual(2);
    expect(snapshot.tasks[parentId]).toBeUndefined();
  });

  test("errors map to 400 and 404", () => {
    expect(() =>
      call("listTodoView", { pathParams: { view: "nope" } }),
    ).toThrow(BadRequestError);
    expect(() =>
      call("getTodoTask", { pathParams: { id: "tsk_missing" } }),
    ).toThrow(NotFoundError);
    expect(() =>
      call("createTodoTasks", {
        body: { tasks: [{ title: "x", due_on: "whenever" }] },
      }),
    ).toThrow(BadRequestError);
  });

  test("settings and priority scale", () => {
    call("updateTodoSettings", { body: { dayStartHour: 5 } });
    expect(
      (call("getTodoSettings") as { dayStartHour: number }).dayStartHour,
    ).toBe(5);
    const scale = call("setTodoPriorityScale", {
      body: { levels: [{ key: "asap", name: "ASAP" }] },
    }) as { levels: { key: string }[] };
    expect(scale.levels.map((l) => l.key)).toContain("asap");
  });
  test("export returns the whole store as versioned JSON", () => {
    call("createTodoTasks", { body: { tasks: [{ title: "Exported" }] } });
    const out = call("getTodoExport") as {
      format: string;
      schemaVersion: number;
      data: { tasks: { title: string }[]; projects: unknown[] };
    };
    expect(out.format).toBe("cadet-tasks");
    expect(out.schemaVersion).toBeGreaterThanOrEqual(1);
    expect(out.data.tasks.map((t) => t.title)).toContain("Exported");
    expect(out.data.projects.length).toBeGreaterThan(0);
  });
});
