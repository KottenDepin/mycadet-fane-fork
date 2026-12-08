import {
  ArrowDown,
  ArrowUp,
  IndentDecrease,
  IndentIncrease,
  ListPlus,
  Pencil,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
} from "react";

import type { TaskRowMenuExtra } from "@/domains/tasks/components/task-actions";
import { TaskRow } from "@/domains/tasks/components/task-row";
import {
  hasChildren,
  hiddenByCollapse,
  indentMove,
  outdentMove,
  reorderMove,
} from "@/domains/tasks/utils/outline-ops";
import { useTouchMobile } from "@/hooks/use-touch-mobile";
import { useTranslation } from "@/i18n";
import { Input } from "@mycadet/design-library";

import type { MoveRequest, TaskSummary } from "@/domains/tasks/types";

/** Drag payload type shared by outline rows and project headers. */
export const OUTLINE_DRAG_TYPE = "application/x-cadet-outline-task";

export interface OutlineViewProps {
  items: TaskSummary[];
  today: string;
  selectedTaskId: string | null;
  onSelect: (taskId: string) => void;
  onToggleDone: (taskId: string, done: boolean) => void;
  onToggleCollapse: (taskId: string, collapsed: boolean) => void;
  onMove: (move: MoveRequest) => void;
  onRename: (taskId: string, title: string) => void;
  /** Create a task after `afterId` (same parent), or at the end when null. */
  onCreateAfter: (title: string, after: TaskSummary | null) => void;
}

/**
 * Expandable outline of a project. Keyboard, on a focused row:
 * ↑/↓ move focus, Enter adds a task below, F2 renames, Space ticks,
 * Tab / Shift-Tab indent and outdent, ⌘↑ / ⌘↓ reorder, ⌘. collapses,
 * Enter (with ⌘) opens the details.
 */
export function OutlineView({
  items,
  today,
  selectedTaskId,
  onSelect,
  onToggleDone,
  onToggleCollapse,
  onMove,
  onRename,
  onCreateAfter,
}: OutlineViewProps) {
  const { t } = useTranslation("tasks");
  const hidden = useMemo(() => hiddenByCollapse(items), [items]);
  const visible = useMemo(
    () => items.filter((i) => !hidden.has(i.task.id)),
    [items, hidden],
  );
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftAfter, setDraftAfter] = useState<TaskSummary | null | undefined>(
    undefined,
  );
  const [draft, setDraft] = useState("");
  // Where a dragged task would land: above or below the row under it.
  const [dropOn, setDropOn] = useState<{
    id: string;
    place: "before" | "inside" | "after";
  } | null>(null);
  const containerId = useId();
  const touch = useTouchMobile();

  // Keep keyboard focus on the focused row across refetches.
  useEffect(() => {
    if (!focusedId || editingId || draftAfter !== undefined) {
      return;
    }
    const container = document.getElementById(containerId);
    const el = container?.querySelector<HTMLElement>(
      `[data-task-id="${focusedId}"]`,
    );
    if (
      el &&
      document.activeElement !== el &&
      container?.contains(document.activeElement)
    ) {
      el.focus();
    }
  }, [containerId, focusedId, editingId, draftAfter, visible]);

  const focusRow = useCallback(
    (id: string) => {
      setFocusedId(id);
      document
        .getElementById(containerId)
        ?.querySelector<HTMLElement>(`[data-task-id="${id}"]`)
        ?.focus();
    },
    [containerId],
  );

  const handleKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
    index: number,
  ) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    const item = visible[index]!;
    const fullIndex = items.findIndex((i) => i.task.id === item.task.id);
    const mod = event.metaKey || event.ctrlKey;
    const run = (move: MoveRequest | null) => {
      event.preventDefault();
      if (move) {
        onMove(move);
      }
    };
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (mod) {
          run(reorderMove(items, fullIndex, "down"));
        } else if (visible[index + 1]) {
          focusRow(visible[index + 1]!.task.id);
        }
        return;
      case "ArrowUp":
        event.preventDefault();
        if (mod) {
          run(reorderMove(items, fullIndex, "up"));
        } else if (visible[index - 1]) {
          focusRow(visible[index - 1]!.task.id);
        }
        return;
      case "Tab":
        run(
          event.shiftKey
            ? outdentMove(items, fullIndex)
            : indentMove(items, fullIndex),
        );
        return;
      case "Enter":
        event.preventDefault();
        if (mod) {
          onSelect(item.task.id);
        } else {
          setDraft("");
          setDraftAfter(item);
        }
        return;
      case "F2":
        event.preventDefault();
        setDraft(item.task.title);
        setEditingId(item.task.id);
        return;
      case " ":
        event.preventDefault();
        onToggleDone(item.task.id, item.task.status !== "done");
        return;
      case ".":
        if (mod && hasChildren(items, item.task.id)) {
          event.preventDefault();
          onToggleCollapse(item.task.id, !item.task.collapsed);
        }
        return;
      default:
        return;
    }
  };

  /**
   * A touch screen has no Tab or ⌘↑: the row's "…" menu carries the same
   * moves instead. Rename and Add below open an input, so they wait for the
   * menu's sheet to finish closing, which hands focus back to its trigger
   * and would otherwise blur (and cancel) the new input at once.
   */
  const touchMenu = (item: TaskSummary): TaskRowMenuExtra[] | undefined => {
    if (!touch || item.isPreview) {
      return undefined;
    }
    const fullIndex = items.findIndex((i) => i.task.id === item.task.id);
    const moves: [string, string, typeof ArrowUp, MoveRequest | null][] = [
      [
        "moveUp",
        t("outline.moveUp"),
        ArrowUp,
        reorderMove(items, fullIndex, "up"),
      ],
      [
        "moveDown",
        t("outline.moveDown"),
        ArrowDown,
        reorderMove(items, fullIndex, "down"),
      ],
      [
        "indent",
        t("outline.indent"),
        IndentIncrease,
        indentMove(items, fullIndex),
      ],
      [
        "outdent",
        t("outline.outdent"),
        IndentDecrease,
        outdentMove(items, fullIndex),
      ],
    ];
    const afterMenuCloses = (run: () => void) => {
      window.setTimeout(run, MENU_CLOSE_MS);
    };
    return [
      ...moves.flatMap(([key, label, icon, move]) =>
        move ? [{ key, label, icon, onSelect: () => onMove(move) }] : [],
      ),
      {
        key: "rename",
        label: t("outline.renameAction"),
        icon: Pencil,
        onSelect: () =>
          afterMenuCloses(() => {
            setDraft(item.task.title);
            setEditingId(item.task.id);
          }),
      },
      {
        key: "addBelow",
        label: t("outline.addBelow"),
        icon: ListPlus,
        onSelect: () =>
          afterMenuCloses(() => {
            setDraft("");
            setDraftAfter(item);
          }),
      },
    ];
  };

  const draftInput = (
    placeholder: string,
    onSubmit: (title: string) => void,
    onCancel: () => void,
  ) => (
    <Input
      fullWidth
      autoFocus
      value={draft}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={onCancel}
      onKeyDown={(event) => {
        if (event.key === "Enter" && draft.trim()) {
          event.preventDefault();
          onSubmit(draft.trim());
        } else if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
    />
  );

  const closeDraft = () => {
    setDraftAfter(undefined);
    setDraft("");
  };

  return (
    <div
      id={containerId}
      role="tree"
      aria-label={t("outline.label")}
      className="flex flex-col"
    >
      {visible.map((item, index) => (
        <div
          key={item.task.id}
          role="treeitem"
          aria-expanded={
            hasChildren(items, item.task.id) ? !item.task.collapsed : undefined
          }
        >
          <TaskRow
            item={item}
            today={today}
            outline
            focused={focusedId === item.task.id}
            selected={selectedTaskId === item.task.id}
            hasChildren={hasChildren(items, item.task.id)}
            onSelect={() => {
              setFocusedId(item.task.id);
              onSelect(item.task.id);
            }}
            onToggleDone={(done) => onToggleDone(item.task.id, done)}
            onToggleCollapse={() =>
              onToggleCollapse(item.task.id, !item.task.collapsed)
            }
            onKeyDown={(event) => handleKeyDown(event, index)}
            menuExtra={touchMenu(item)}
            dropTarget={dropOn?.id === item.task.id ? dropOn.place : null}
            dragProps={{
              draggable: editingId !== item.task.id,
              onDragStart: (event) => {
                event.dataTransfer.setData(OUTLINE_DRAG_TYPE, item.task.id);
                event.dataTransfer.effectAllowed = "move";
              },
              onDragOver: (event) => {
                if (event.dataTransfer.types.includes(OUTLINE_DRAG_TYPE)) {
                  event.preventDefault();
                  // Top third of the row: above it; middle: inside it (as
                  // its last subtask); bottom third: below it.
                  const box = event.currentTarget.getBoundingClientRect();
                  const y = (event.clientY - box.top) / box.height;
                  const place =
                    y < 1 / 3 ? "before" : y > 2 / 3 ? "after" : "inside";
                  setDropOn((current) =>
                    current?.id === item.task.id && current.place === place
                      ? current
                      : { id: item.task.id, place },
                  );
                }
              },
              onDragLeave: () =>
                setDropOn((current) =>
                  current?.id === item.task.id ? null : current,
                ),
              onDrop: (event) => {
                event.preventDefault();
                // The project block around the row would move it to the end.
                event.stopPropagation();
                const place =
                  dropOn?.id === item.task.id ? dropOn.place : "after";
                setDropOn(null);
                const dragged = event.dataTransfer.getData(OUTLINE_DRAG_TYPE);
                if (dragged && dragged !== item.task.id) {
                  // Inside: becomes its last subtask. Above or below: sits
                  // next to it, at its level, in its project.
                  onMove(
                    place === "inside"
                      ? { ids: [dragged], parent_id: item.task.id }
                      : {
                          ids: [dragged],
                          parent_id: item.task.parentId,
                          ...(item.task.parentId
                            ? {}
                            : { project: item.task.projectId }),
                          ...(place === "before"
                            ? { before_id: item.task.id }
                            : { after_id: item.task.id }),
                        },
                  );
                }
              },
            }}
            titleSlot={
              editingId === item.task.id
                ? draftInput(
                    t("outline.rename"),
                    (title) => {
                      onRename(item.task.id, title);
                      setEditingId(null);
                      focusRow(item.task.id);
                    },
                    () => setEditingId(null),
                  )
                : undefined
            }
          />
          {draftAfter?.task.id === item.task.id ? (
            <div
              style={{
                paddingLeft: `calc(36px + ${item.depth} * var(--tasks-indent, 20px))`,
              }}
              className="py-1 pr-2"
            >
              {draftInput(
                t("outline.newTask"),
                (title) => {
                  onCreateAfter(title, item);
                  setDraft("");
                },
                closeDraft,
              )}
            </div>
          ) : null}
        </div>
      ))}
      <div className="py-1 pl-9 pr-2">
        {draftAfter === null ? (
          draftInput(
            t("outline.newTask"),
            (title) => {
              onCreateAfter(title, null);
              setDraft("");
            },
            closeDraft,
          )
        ) : (
          <Input
            fullWidth
            value=""
            readOnly
            placeholder={t("outline.addTask")}
            aria-label={t("outline.addTask")}
            onFocus={() => {
              setDraft("");
              setDraftAfter(null);
            }}
          />
        )}
      </div>
    </div>
  );
}

/** Long enough for the action sheet's close animation to hand focus back. */
const MENU_CLOSE_MS = 350;
