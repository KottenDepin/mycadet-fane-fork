import { describe, expect, test } from "bun:test";

import {
  hiddenByCollapse,
  indentMove,
  outdentMove,
  reorderMove,
} from "@/domains/tasks/utils/outline-ops";

import { makeSummary } from "@/domains/tasks/tasks-test-fixtures";

// A
//   A1
//   A2
// B
function outline() {
  const a = makeSummary({ id: "a" });
  const a1 = makeSummary({ id: "a1", parentId: "a" }, { depth: 1 });
  const a2 = makeSummary({ id: "a2", parentId: "a" }, { depth: 1 });
  const b = makeSummary({ id: "b" });
  return [a, a1, a2, b];
}

describe("outline keyboard moves", () => {
  test("Tab nests under the sibling above, and not on the first sibling", () => {
    const items = outline();
    expect(indentMove(items, 3)).toEqual({ ids: ["b"], parent_id: "a" });
    expect(indentMove(items, 2)).toEqual({ ids: ["a2"], parent_id: "a1" });
    expect(indentMove(items, 1)).toBeNull();
    expect(indentMove(items, 0)).toBeNull();
  });

  test("Shift-Tab moves right after the parent; top level is a no-op", () => {
    const items = outline();
    expect(outdentMove(items, 1)).toEqual({
      ids: ["a1"],
      parent_id: null,
      after_id: "a",
    });
    expect(outdentMove(items, 0)).toBeNull();
  });

  test("Cmd-Up / Cmd-Down swap with the neighbouring sibling", () => {
    const items = outline();
    expect(reorderMove(items, 2, "up")).toEqual({
      ids: ["a2"],
      before_id: "a1",
    });
    expect(reorderMove(items, 1, "down")).toEqual({
      ids: ["a1"],
      after_id: "a2",
    });
    expect(reorderMove(items, 1, "up")).toBeNull();
    expect(reorderMove(items, 3, "up")).toEqual({ ids: ["b"], before_id: "a" });
  });

  test("collapsed rows hide their whole subtree", () => {
    const items = outline();
    items[0]!.task.collapsed = 1;
    expect([...hiddenByCollapse(items)]).toEqual(["a1", "a2"]);
  });
});
