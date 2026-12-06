import type { ReactNode } from "react";

import {
  RELATIVE_DAY_KEYS,
  relativeDay,
  shortDate,
} from "@/domains/tasks/utils/dates";
import { TaskRow } from "@/domains/tasks/components/task-row";
import { useTranslation } from "@/i18n";

import type { TaskSummary, ViewResult } from "@/domains/tasks/types";

export interface TaskListViewProps {
  result: ViewResult;
  selectedTaskId: string | null;
  showProject: boolean;
  onSelect: (taskId: string) => void;
  onToggleDone: (taskId: string, done: boolean) => void;
  /** Next 7 days: drawn under each day heading (its load and events). */
  dayHeader?: (date: string, items: TaskSummary[]) => ReactNode;
  /** Keep days without tasks (they still have meetings and free time). */
  showEmptyDays?: boolean;
}

const GROUP_TITLE_KEYS: Record<
  string,
  | "groups.overdue"
  | "groups.today"
  | "groups.rolledOver"
  | "groups.someday"
  | "groups.waiting"
> = {
  overdue: "groups.overdue",
  today: "groups.today",
  rolled_over: "groups.rolledOver",
  someday: "groups.someday",
  waiting: "groups.waiting",
};

/**
 * Grouped task list for Today, Upcoming (one group per day, with a greyed
 * preview of each repeating task's next time), Someday, Waiting, Completed
 * and search results. Empty groups are skipped, except on Today.
 */
export function TaskListView({
  result,
  selectedTaskId,
  showProject,
  onSelect,
  onToggleDone,
  dayHeader,
  showEmptyDays = false,
}: TaskListViewProps) {
  const { t, i18n } = useTranslation("tasks");

  const groupTitle = (key: string, title: string, date?: string) => {
    if (date) {
      const rel = relativeDay(date, result.today);
      return rel
        ? t(RELATIVE_DAY_KEYS[rel])
        : shortDate(date, result.today, i18n.language);
    }
    const titleKey = GROUP_TITLE_KEYS[key];
    return titleKey ? t(titleKey) : title;
  };

  const visibleGroups = result.groups.filter(
    (g) =>
      g.items.length > 0 ||
      (result.view === "today" && g.key === "today") ||
      (showEmptyDays && !!g.date),
  );

  return (
    <div className="flex flex-col gap-4">
      {visibleGroups.map((group) => (
        <section
          key={group.key}
          aria-label={groupTitle(group.key, group.title, group.date)}
        >
          <h3 className="px-2 pb-1 text-label-small-default text-[var(--content-tertiary)]">
            {groupTitle(group.key, group.title, group.date)}
            {group.items.length ? (
              <span className="ml-2">{group.items.length}</span>
            ) : null}
          </h3>
          {dayHeader && group.date ? dayHeader(group.date, group.items) : null}
          {group.items.length === 0 ? (
            <p className="px-2 text-body-small-default text-[var(--content-tertiary)]">
              {group.date ? t("week.nothingPlanned") : t("list.nothingToday")}
            </p>
          ) : (
            group.items.map((item) => (
              <TaskRow
                key={
                  item.isPreview
                    ? `${item.task.id}@${item.previewOn}`
                    : item.task.id
                }
                item={item}
                today={result.today}
                selected={!item.isPreview && item.task.id === selectedTaskId}
                showProject={showProject}
                onSelect={() => onSelect(item.task.id)}
                onToggleDone={(done) => onToggleDone(item.task.id, done)}
                showMissing={result.view === "inbox"}
              />
            ))
          )}
        </section>
      ))}
      {result.truncated > 0 ? (
        <p className="px-2 text-body-small-default text-[var(--content-tertiary)]">
          {t("list.truncated", { count: result.truncated })}
        </p>
      ) : null}
    </div>
  );
}
