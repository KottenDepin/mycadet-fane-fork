import { describe, expect, test } from "bun:test";

import { tasksRoutes } from "./routes";

describe("tasksRoutes", () => {
  // React Router mutates a route's `lazy` object after loading it, so a
  // shared object breaks navigation between Tasks sections.
  test("each route has its own lazy object", () => {
    const lazies = tasksRoutes.map((route) => route.lazy);
    expect(new Set(lazies).size).toBe(tasksRoutes.length);
  });
});
