import { Ban, MoreHorizontal, Trash2 } from "lucide-react";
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

/**
 * The "…" menu at the end of a task row: Cancel (open tasks only) and
 * Delete. Shown on hover or focus; nothing when no actions are provided.
 */
export function TaskRowMenu({ item }: { item: TaskSummary }) {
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
          className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
        />
      </ActionMenu.Trigger>
      <ActionMenu.Content
        title={task.title}
        closeLabel={t("detail.close")}
        align="end"
      >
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
