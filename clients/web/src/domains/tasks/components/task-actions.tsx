import { Ban, type LucideIcon, MoreHorizontal, Trash2 } from "lucide-react";
import { createContext, type ReactNode, useContext } from "react";

import { useTranslation } from "@/i18n";
import { ActionMenu, Button } from "@mycadet/design-library";

import type { TaskSummary } from "@/domains/tasks/types";

/** What a task row can do from its "…" menu. */
export interface TaskActions {
  /** Close the task as no longer applicable (not done). */
  cancel: (item: TaskSummary) => void;
  /** Delete it, with an Undo in the notice. */
  remove: (item: TaskSummary) => void;
}

const TaskActionsContext = createContext<TaskActions | null>(null);

export function TaskActionsProvider({
  actions,
  children,
}: {
  actions: TaskActions;
  children: ReactNode;
}) {
  return (
    <TaskActionsContext.Provider value={actions}>
      {children}
    </TaskActionsContext.Provider>
  );
}

/** A view-specific entry placed above Cancel and Delete in a row's menu. */
export interface TaskRowMenuExtra {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
}

/**
 * The "…" menu at the end of a task row: Cancel (open tasks only) and
 * Delete. Shown on hover or focus (always on a touch screen); nothing when
 * no actions are provided.
 */
export function TaskRowMenu({
  item,
  extra = [],
}: {
  item: TaskSummary;
  /** Entries a view adds, such as the outline's moves on a touch screen. */
  extra?: TaskRowMenuExtra[];
}) {
  const { t } = useTranslation("tasks");
  const actions = useContext(TaskActionsContext);
  if (!actions || item.isPreview) {
    return null;
  }
  const task = item.task;
  const open = task.status !== "done" && task.status !== "cancelled";
  return (
    <ActionMenu.Root>
      <ActionMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="compact"
          iconOnly={<MoreHorizontal />}
          aria-label={t("row.actions", { title: task.title })}
          // No hover on a touch screen: there the menu is always visible.
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
        />
      </ActionMenu.Trigger>
      <ActionMenu.Content
        title={task.title}
        closeLabel={t("detail.close")}
        align="end"
      >
        {extra.map((entry) => (
          <ActionMenu.Item
            key={entry.key}
            icon={entry.icon}
            label={entry.label}
            onSelect={entry.onSelect}
          />
        ))}
        {open ? (
          <ActionMenu.Item
            icon={Ban}
            label={t("actions.cancel")}
            onSelect={() => actions.cancel(item)}
          />
        ) : null}
        <ActionMenu.Item
          icon={Trash2}
          label={t("detail.delete")}
          tone="destructive"
          onSelect={() => actions.remove(item)}
        />
      </ActionMenu.Content>
    </ActionMenu.Root>
  );
}
