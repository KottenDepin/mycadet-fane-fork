import { useState, type DragEvent } from "react";

import { DateLabel } from "@/domains/tasks/components/task-row";
import {
  PriorityLabel,
  SomedayLabel,
} from "@/domains/tasks/components/priority-label";
import { useTranslation } from "@/i18n";
import { Button, Checkbox, cn } from "@mycadet/design-library";

import type {
  BoardColumn,
  BoardResult,
  MoveRequest,
  TaskSummary,
} from "@/domains/tasks/types";

export interface BoardViewProps {
  board: BoardResult;
  today: string;
  selectedTaskId: string | null;
  onSelect: (taskId: string) => void;
  onToggleDone: (taskId: string, done: boolean) => void;
  onMove: (move: MoveRequest) => void;
  /** All-projects board: show each card's project. */
  showProject?: boolean;
}

const DRAG_TYPE = "application/x-cadet-task";

const STATUS_LABEL_KEYS = {
  todo: "status.todo",
  in_progress: "status.inProgress",
  waiting: "status.waiting",
  done: "status.done",
  cancelled: "status.cancelled",
} as const;

/**
 * A board: one column per status, or the project's custom columns. Only
 * the lowest level of tasks appears; each card names its parent task.
 * Drag a card onto a column to move it there (dropping on a card places it
 * before that card). Moving into a "done" column completes the task, which
 * also rolls a repeating task forward.
 */
export function BoardView({
  board,
  today,
  selectedTaskId,
  onSelect,
  onToggleDone,
  onMove,
  showProject,
}: BoardViewProps) {
  const { t } = useTranslation("tasks");
  const [overColumn, setOverColumn] = useState<string | null>(null);

  const dropOn = (event: DragEvent, column: BoardColumn, beforeId?: string) => {
    event.preventDefault();
    event.stopPropagation();
    setOverColumn(null);
    const id = event.dataTransfer.getData(DRAG_TYPE);
    if (id && id !== beforeId) {
      onMove({
        ids: [id],
        // A priority column sets the priority (and rank); a status column
        // moves the card's status.
        ...(column.priorityKey !== undefined
          ? { priority: column.priorityKey }
          : { column: column.key }),
        ...(beforeId ? { before_id: beforeId } : {}),
      });
    }
  };

  // Built-in status columns (key = status) are translated here; custom
  // columns and priority levels keep their own names.
  const columnLabel = (column: BoardColumn) =>
    column.priorityKey === null
      ? t("board.noPriority")
      : column.priorityKey === undefined && column.key === column.status
        ? t(STATUS_LABEL_KEYS[column.status])
        : column.name;

  const card = (item: TaskSummary, column: BoardColumn) => {
    const task = item.task;
    const done = task.status === "done";
    return (
      <div
        key={task.id}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(DRAG_TYPE, task.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => dropOn(event, column, task.id)}
        // A click anywhere on the card opens it (the title button is the
        // keyboard path); the tick box stops its click so it only ticks.
        onClick={() => onSelect(task.id)}
        className={cn(
          "flex cursor-pointer flex-col gap-1 rounded-[var(--app-radius-md,8px)] border border-[var(--border-default)] bg-[var(--surface-base,var(--background))] p-2 hover:border-[var(--border-active)] active:cursor-grabbing",
          selectedTaskId === task.id && "border-[var(--border-active)]",
        )}
      >
        <div className="flex items-start gap-2">
          <Checkbox
            checked={done}
            aria-label={done ? t("row.markOpen") : t("row.markDone")}
            onClick={(event) => event.stopPropagation()}
            onCheckedChange={(value) => onToggleDone(task.id, value === true)}
          />
          <Button
            variant="link"
            onClick={() => onSelect(task.id)}
            className={cn(
              "h-auto min-w-0 text-left text-body-medium-default whitespace-normal break-words text-[var(--content-default)] no-underline",
              done && "text-[var(--content-tertiary)] line-through",
            )}
          >
            {task.title}
          </Button>
        </div>
        {item.parentTitle || (showProject && !item.project.isInbox) ? (
          <span className="flex min-w-0 items-center gap-1.5 pl-6 text-body-small-default text-[var(--content-tertiary)]">
            {showProject && !item.project.isInbox && item.project.color ? (
              <span
                aria-hidden
                className="inline-block size-2 shrink-0 rounded-full"
                style={{ background: item.project.color }}
              />
            ) : null}
            <span className="truncate">
              {[
                showProject && !item.project.isInbox ? item.project.name : null,
                item.parentTitle,
              ]
                .filter(Boolean)
                .join(" › ")}
            </span>
          </span>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pl-6">
          {column.priorityKey === undefined ? (
            // On a priority board the column already says it.
            task.someday ? (
              <SomedayLabel />
            ) : (
              <PriorityLabel taskId={task.id} priority={item.priority} />
            )
          ) : null}
          {task.dueOn ? (
            <DateLabel
              date={task.dueOn}
              today={today}
              kind="due"
              overdue={item.isOverdue}
            />
          ) : null}
          {item.progress ? (
            <span className="text-body-small-default text-[var(--content-tertiary)]">
              {t("row.progress", {
                done: item.progress.done,
                total: item.progress.total,
              })}
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    // On a phone each column takes most of the screen and the board snaps
    // column by column; cards move between columns from the task card.
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2 max-md:snap-x max-md:snap-mandatory">
      {board.columns.map((column) => (
        <section
          key={column.key}
          aria-label={columnLabel(column)}
          onDragOver={(event) => {
            event.preventDefault();
            setOverColumn(column.key);
          }}
          onDragLeave={() =>
            setOverColumn((current) =>
              current === column.key ? null : current,
            )
          }
          onDrop={(event) => dropOn(event, column)}
          className={cn(
            "flex max-w-80 min-w-52 flex-1 flex-col gap-2 rounded-[var(--app-radius-md,8px)] bg-[var(--surface-hover)] p-3 max-md:max-w-none max-md:min-w-[85%] max-md:snap-start",
            overColumn === column.key && "ring-1 ring-[var(--border-active)]",
          )}
        >
          <h3 className="flex items-center gap-2 px-1 text-label-small-default text-[var(--content-secondary)]">
            {column.priorityKey !== undefined ? (
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-full"
                style={{
                  background: column.color ?? "var(--content-tertiary)",
                }}
              />
            ) : null}
            {columnLabel(column)}
            <span className="ml-2 text-[var(--content-tertiary)]">
              {column.items.length}
            </span>
          </h3>
          {column.items.map((item) => card(item, column))}
          {column.items.length === 0 ? (
            <p className="px-1 text-body-small-default text-[var(--content-tertiary)]">
              {t("board.empty")}
            </p>
          ) : null}
        </section>
      ))}
    </div>
  );
}
