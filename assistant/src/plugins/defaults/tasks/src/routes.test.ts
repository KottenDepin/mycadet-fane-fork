/**
 * The Tasks REST routes against the plugin-owned database file, opened the
 * way the plugin's `init` hook opens it, as the Tasks view and the widget
 * writers will call them.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

import { z } from "zod";

import {
  BadRequestError,
  NotFoundError,
} from "../../../../runtime/routes/errors.js";
import type { RouteHandlerArgs } from "../../../../runtime/routes/types.js";
import { openTasksStore } from "./db.js";
import { ROUTES } from "./routes.js";

openTasksStore(mkdtempSync(join(tmpdir(), "tasks-routes-")));

/** Calls a route and checks its reply against `shape`. */
function callAs<T>(
  shape: z.ZodType<T>,
  operationId: string,
  args: RouteHandlerArgs = {},
): T {
  return shape.parse(call(operationId, args));
}

function call(operationId: string, args: RouteHandlerArgs = {}): unknown {
  const route = ROUTES.find((r) => r.operationId === operationId);
  if (!route) {
    throw new Error(`no route ${operationId}`);
  }
  return route.handler(args);
}

describe("tasks routes", () => {
  test("a cancel may carry a reason; an unknown reason is refused", () => {
    const { ids } = callAs(
      z.object({ ids: z.array(z.string()) }),
      "createTodoTasks",
      { body: { source: "ui", tasks: [{ title: "A" }, { title: "B" }] } },
    );
    const done = callAs(
      z.object({ changed: z.array(z.object({ status: z.string() })) }),
      "completeTodoTasks",
      {
        body: {
          source: "ui",
          ids: [ids[0]],
          action: "cancel",
          reason: "not_important",
        },
      },
    );
    expect(done.changed[0]!.status).toBe("cancelled");
    const batch = callAs(
      z.object({ results: z.array(z.record(z.string(), z.unknown())) }),
      "batchTodoTasks",
      {
        body: {
          source: "ui",
          ops: [{ op: "cancel", ids: [ids[1]], reason: "wont_do" }],
        },
      },
    );
    expect(batch.results.length).toBe(1);
    expect(() =>
      call("completeTodoTasks", {
        body: { source: "ui", ids: [ids[1]], action: "cancel", reason: "x" },
      }),
    ).toThrow();
  });
  test("create, view, update, batch-complete and widget snapshot", () => {
    const created = callAs(
      z.object({ ids: z.array(z.string()) }),
      "createTodoTasks",
      {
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
      },
    );
    expect(created.ids).toHaveLength(2);
    const [parentId, childId] = z
      .tuple([z.string(), z.string()])
      .parse(created.ids);

    const today = callAs(
      z.object({
        groups: z.array(
          z.object({
            key: z.string(),
            items: z.array(z.object({ task: z.object({ id: z.string() }) })),
          }),
        ),
      }),
      "listTodoView",
      { pathParams: { view: "today" } },
    );
    expect(
      today.groups.find((g) => g.key === "today")!.items.map((i) => i.task.id),
    ).toContain(parentId);

    call("updateTodoTask", {
      pathParams: { id: childId },
      body: { set: { status: "in_progress" } },
    });
    const detail = callAs(
      z.object({
        subtree: z.array(z.object({ task: z.object({ status: z.string() }) })),
        history: z.array(z.unknown()),
      }),
      "getTodoTask",
      { pathParams: { id: parentId } },
    );
    expect(detail.subtree[0]!.task.status).toBe("in_progress");
    expect(detail.history.length).toBeGreaterThan(0);

    // A widget outbox drain: one real tick and one for a task that is gone.
    const batch = callAs(
      z.object({
        results: z.array(
          z.object({ ok: z.boolean(), skipped: z.boolean().optional() }),
        ),
      }),
      "batchTodoTasks",
      {
        body: {
          source: "widget",
          skip_missing: true,
          ops: [
            { op: "complete", ids: [parentId], cascade: true },
            { op: "complete", ids: ["tsk_gone"] },
          ],
        },
      },
    );
    expect(batch.results.map((r) => r.ok)).toEqual([true, false]);
    expect(batch.results[1]!.skipped).toBe(true);

    const snapshot = callAs(
      z.object({
        schemaVersion: z.number(),
        counts: z.object({ doneToday: z.number() }),
        tasks: z.record(z.string(), z.unknown()),
      }),
      "getTodoWidgetSnapshot",
    );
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
      callAs(z.object({ dayStartHour: z.number() }), "getTodoSettings")
        .dayStartHour,
    ).toBe(5);
    const scale = callAs(
      z.object({ levels: z.array(z.object({ key: z.string() })) }),
      "setTodoPriorityScale",
      { body: { levels: [{ key: "asap", name: "ASAP" }] } },
    );
    expect(scale.levels.map((l) => l.key)).toContain("asap");
  });
  test("export returns the whole store as versioned JSON", () => {
    call("createTodoTasks", { body: { tasks: [{ title: "Exported" }] } });
    const out = callAs(
      z.object({
        format: z.string(),
        schemaVersion: z.number(),
        data: z.object({
          tasks: z.array(z.object({ title: z.string() })),
          projects: z.array(z.unknown()),
        }),
      }),
      "getTodoExport",
    );
    expect(out.format).toBe("cadet-tasks");
    expect(out.schemaVersion).toBeGreaterThanOrEqual(1);
    expect(out.data.tasks.map((t) => t.title)).toContain("Exported");
    expect(out.data.projects.length).toBeGreaterThan(0);
  });
});
