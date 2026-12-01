/**
 * Outline keyboard operations, computed from the flat outline the
 * `project` / `inbox` views return (tree order, each row with its depth).
 * Each returns the move to send to `POST /todo/tasks/move`, or null when the
 * operation does not apply (nothing to indent under, already top level…).
 */
import type { MoveRequest, TaskSummary } from "@/domains/tasks/types";

function siblingsOf(items: TaskSummary[], index: number): TaskSummary[] {
  const row = items[index]!;
  return items.filter(
    (i) => i.task.parentId === row.task.parentId && i.depth === row.depth,
  );
}

/** Tab: become the last child of the sibling just above. */
export function indentMove(
  items: TaskSummary[],
  index: number,
): MoveRequest | null {
  const row = items[index];
  if (!row || row.isPreview) {
    return null;
  }
  const siblings = siblingsOf(items, index);
  const position = siblings.findIndex((s) => s.task.id === row.task.id);
  const above = position > 0 ? siblings[position - 1] : undefined;
  if (!above) {
    return null;
  }
  return { ids: [row.task.id], parent_id: above.task.id };
}

/** Shift-Tab: leave the parent and sit right after it. */
export function outdentMove(
  items: TaskSummary[],
  index: number,
): MoveRequest | null {
  const row = items[index];
  if (!row || !row.task.parentId) {
    return null;
  }
  const parent = items.find((i) => i.task.id === row.task.parentId);
  if (!parent) {
    return null;
  }
  return {
    ids: [row.task.id],
    parent_id: parent.task.parentId,
    after_id: parent.task.id,
  };
}

/** ⌘↑ / ⌘↓: swap with the sibling above or below. */
export function reorderMove(
  items: TaskSummary[],
  index: number,
  direction: "up" | "down",
): MoveRequest | null {
  const row = items[index];
  if (!row) {
    return null;
  }
  const siblings = siblingsOf(items, index);
  const position = siblings.findIndex((s) => s.task.id === row.task.id);
  if (direction === "up") {
    const above = siblings[position - 1];
    return above ? { ids: [row.task.id], before_id: above.task.id } : null;
  }
  const below = siblings[position + 1];
  return below ? { ids: [row.task.id], after_id: below.task.id } : null;
}

/** Ids hidden because an ancestor is collapsed. */
export function hiddenByCollapse(items: TaskSummary[]): Set<string> {
  const hidden = new Set<string>();
  const collapsedOrHidden = new Set<string>();
  for (const item of items) {
    const parent = item.task.parentId;
    if (parent && collapsedOrHidden.has(parent)) {
      hidden.add(item.task.id);
      collapsedOrHidden.add(item.task.id);
    } else if (item.task.collapsed) {
      collapsedOrHidden.add(item.task.id);
    }
  }
  return hidden;
}

/** Whether a row has children in the outline. */
export function hasChildren(items: TaskSummary[], id: string): boolean {
  return items.some((i) => i.task.parentId === id);
}
