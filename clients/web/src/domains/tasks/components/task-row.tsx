import { ChevronRight, Layers, Mail, NotebookText, Repeat } from "lucide-react";
import type { HTMLAttributes, KeyboardEvent, ReactNode } from "react";

import {
  RELATIVE_DAY_KEYS,
  relativeDay,
  shortDate,
} from "@/domains/tasks/utils/dates";
import {
  PriorityLabel,
  SomedayLabel,
} from "@/domains/tasks/components/priority-label";
import {
  TaskRowMenu,
  type TaskRowMenuExtra,
} from "@/domains/tasks/components/task-actions";
import { useTranslation } from "@/i18n";
import { Button, Checkbox, cn } from "@mycadet/design-library";

import type { TaskSummary } from "@/domains/tasks/types";
import { formatDuration } from "@/domains/tasks/utils/duration";

export interface TaskRowProps {
  item: TaskSummary;
  today: string;
  selected?: boolean;
  focused?: boolean;
  showProject?: boolean;
  /** Outline mode: indent by depth and show a collapse chevron. */
  outline?: boolean;
  hasChildren?: boolean;
  onToggleDone?: (done: boolean) => void;
  onSelect?: () => void;
  onToggleCollapse?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** Replaces the title (inline title editing). */
  titleSlot?: ReactNode;
  /** Extra entries for the row's "…" menu. */
  menuExtra?: TaskRowMenuExtra[];
  /** Inbox: show which required fields are still empty. */
  showMissing?: boolean;
  /** Outline drag and drop handlers, spread on the row. */
  dragProps?: HTMLAttributes<HTMLDivElement> & { draggable?: boolean };
  /** Outline drop marker: a line above or below the row, or a frame for
   * "inside" (it becomes a subtask). */
  dropTarget?: "before" | "inside" | "after" | null;
}

/** Translation keys for missing fields (literal for the catalog check). */
export const MISSING_FIELD_KEYS = {
  title: "missing.title",
  project: "missing.project",
  duration: "missing.duration",
  deadline: "missing.deadline",
  priority: "missing.priority",
} as const;

/** A date chip: "Today", "Tomorrow" or "Tue 3 Dec". */
export function DateLabel({
  date,
  today,
  kind,
  overdue,
}: {
  date: string;
  today: string;
  kind: "do" | "due";
  overdue?: boolean;
}) {
  const { t, i18n } = useTranslation("tasks");
  const rel = relativeDay(date, today);
  const text = rel
    ? t(RELATIVE_DAY_KEYS[rel])
    : shortDate(date, today, i18n.language);
  return (
    <span
      className={cn(
        "whitespace-nowrap text-body-small-default",
        overdue
          ? "text-[var(--system-negative-strong)]"
          : "text-[var(--content-tertiary)]",
      )}
    >
      {kind === "due" ? t("row.due", { date: text }) : text}
    </span>
  );
}

/**
 * One task line: tick circle, title and the facts that matter at a glance
 * (dates, priority, repeat, subtask progress, email link, labels). A greyed
 * preview of a repeating task's next time has no tick circle.
 */
export function TaskRow({
  item,
  today,
  selected,
  focused,
  showProject,
  outline,
  hasChildren,
  onToggleDone,
  onSelect,
  onToggleCollapse,
  onKeyDown,
  titleSlot,
  menuExtra,
  showMissing,
  dragProps,
  dropTarget,
}: TaskRowProps) {
  const { t } = useTranslation("tasks");
  const task = item.task;
  const done = task.status === "done" || task.status === "cancelled";
  const preview = item.isPreview;

  return (
    <div
      data-task-id={task.id}
      data-focused={focused ? "true" : undefined}
      tabIndex={outline ? 0 : -1}
      onKeyDown={onKeyDown}
      {...dragProps}
      className={cn(
        dropTarget === "before" &&
          "shadow-[inset_0_2px_0_var(--border-active)]",
        dropTarget === "after" &&
          "shadow-[inset_0_-2px_0_var(--border-active)]",
        dropTarget === "inside" &&
          "bg-[var(--surface-hover)] shadow-[inset_0_0_0_1px_var(--border-active)]",
        // Top-aligned so the tick box and the right-hand details line up
        // with the title's first line, whatever wraps underneath it. In a
        // narrow list the details wrap to their own line instead of
        // squeezing the title out.
        "group flex min-h-9 flex-wrap items-start gap-x-3 gap-y-0.5 rounded-[var(--app-radius-sm,6px)] px-2 py-1.5 outline-none",
        selected && "bg-[var(--surface-selected,var(--surface-hover))]",
        focused && "ring-1 ring-[var(--border-active)]",
        !selected && "hover:bg-[var(--surface-hover)]",
        preview && "opacity-50",
      )}
      // The step per level is --tasks-indent: 20px, narrower on a phone.
      style={
        outline
          ? {
              paddingLeft: `calc(8px + ${item.depth} * var(--tasks-indent, 20px))`,
            }
          : undefined
      }
    >
      {outline ? (
        <span className="flex h-6 w-4 shrink-0 items-center justify-center">
          {hasChildren ? (
            <Button
              variant="ghost"
              size="compact"
              iconOnly={
                <ChevronRight
                  className={cn(
                    "transition-transform",
                    !task.collapsed && "rotate-90",
                  )}
                />
              }
              aria-label={task.collapsed ? t("row.expand") : t("row.collapse")}
              onClick={onToggleCollapse}
            />
          ) : null}
        </span>
      ) : null}
      <span className="flex h-6 shrink-0 items-center">
        {preview ? (
          <Repeat
            size={14}
            aria-hidden
            className="shrink-0 text-[var(--content-tertiary)]"
          />
        ) : item.hasChildren && !done ? (
          /* A summary task has no tick box: it is closed from its details,
           with a confirmation, once its subtasks are handled. */
          <Layers
            size={18}
            aria-label={t("row.summary")}
            className="shrink-0 text-[var(--content-tertiary)]"
          />
        ) : (
          <Checkbox
            checked={done}
            aria-label={done ? t("row.markOpen") : t("row.markDone")}
            onCheckedChange={(value) => onToggleDone?.(value === true)}
          />
        )}
      </span>
      <div className="flex min-w-40 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
        {titleSlot ?? (
          <Button
            variant="link"
            onClick={onSelect}
            className={cn(
              "h-6 min-w-0 truncate px-0 text-left text-body-medium-default text-[var(--content-default)] no-underline",
              done && "text-[var(--content-tertiary)] line-through",
            )}
          >
            {task.title}
          </Button>
        )}
        {task.status === "cancelled" ? (
          <span className="rounded-full border border-[var(--border-subtle)] px-2 text-body-small-default text-[var(--content-tertiary)]">
            {t("status.cancelled")}
          </span>
        ) : null}
        {outline && task.estimateMinutes ? (
          <span className="rounded-full bg-[var(--tag-bg-neutral)] px-2 text-body-small-default text-[var(--content-secondary)]">
            {formatDuration(task.estimateMinutes)}
          </span>
        ) : null}
        {outline && task.notes ? (
          <span className="w-full truncate text-body-small-default text-[var(--content-tertiary)]">
            {task.notes.split("\n")[0]}
          </span>
        ) : null}
        {item.parentTitle && !outline ? (
          <span className="truncate text-body-small-default text-[var(--content-tertiary)]">
            {t("row.inParent", { parent: item.parentTitle })}
          </span>
        ) : null}
        {showProject && !item.project.isInbox ? (
          <span className="flex items-center gap-1 text-body-small-default text-[var(--content-tertiary)]">
            <span
              aria-hidden
              className="inline-block size-2 rounded-full"
              style={{
                background: item.project.color ?? "var(--content-tertiary)",
              }}
            />
            {item.project.name}
          </span>
        ) : null}
      </div>
      <div className="ml-auto flex min-h-6 max-w-full flex-wrap items-center justify-end gap-2">
        {task.someday && !preview ? (
          <SomedayLabel />
        ) : (
          <PriorityLabel
            taskId={task.id}
            priority={item.priority}
            readOnly={preview}
          />
        )}
        {preview && item.previewOn ? (
          <DateLabel date={item.previewOn} today={today} kind="do" />
        ) : null}
        {!preview && task.doOn ? (
          <DateLabel date={task.doOn} today={today} kind="do" />
        ) : null}
        {!preview && task.dueOn ? (
          <DateLabel
            date={task.dueOn}
            today={today}
            kind="due"
            overdue={item.isOverdue}
          />
        ) : null}
        {item.recurring && !preview ? (
          <Repeat
            size={14}
            aria-label={item.recurring}
            className="text-[var(--content-tertiary)]"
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
        {task.notes ? (
          <NotebookText
            size={14}
            aria-label={t("row.hasNotes")}
            className="text-[var(--content-tertiary)]"
          />
        ) : null}
        {showMissing && item.missing.length ? (
          <span className="text-body-small-default text-[var(--system-mid-strong,var(--content-secondary))]">
            {t("missing.label", {
              fields: item.missing
                .map((f) => t(MISSING_FIELD_KEYS[f]))
                .join(", "),
            })}
          </span>
        ) : null}
        {item.hasEmailLink ? (
          <Mail
            size={14}
            aria-label={t("row.emailLinked")}
            className="text-[var(--content-tertiary)]"
          />
        ) : null}
        {item.labels.map((label) => (
          <span
            key={label}
            className="text-body-small-default text-[var(--content-tertiary)]"
          >
            {t("row.label", { label })}
          </span>
        ))}
        <TaskRowMenu item={item} extra={menuExtra} />
      </div>
    </div>
  );
}
