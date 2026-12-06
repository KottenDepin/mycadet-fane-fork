import { Check, X } from "lucide-react";
import { createContext, useContext, useState } from "react";

import type { PriorityLevel } from "@/domains/tasks/types";
import { useTranslation } from "@/i18n";
import { Button, cn, Popover } from "@mycadet/design-library";

/** What a priority label needs to be editable: the scale and a setter. */
interface PriorityEdit {
  levels: PriorityLevel[];
  /** `null` clears the task's own priority (it inherits again). */
  setPriority: (taskId: string, key: string | null) => void;
}

/** Provided by the Tasks page; without it labels are read-only. */
export const PriorityEditContext = createContext<PriorityEdit | null>(null);

export interface ShownPriority {
  key: string;
  name: string;
  color: string | null;
  /** From the nearest parent, not set on the task itself. */
  inherited: boolean;
}

interface PriorityLabelProps {
  taskId: string;
  priority: ShownPriority | null;
  /** Show a greyed "Priority" label when there is none (the task card). */
  showEmpty?: boolean;
  /** A greyed preview (next repeat) shows the label without editing. */
  readOnly?: boolean;
  /** Keep the ✕ visible (the card); elsewhere it shows on hover/focus. */
  alwaysShowClear?: boolean;
}

/**
 * A task's priority as a label, the same on rows, board cards and the card:
 * colored by its level, greyed out when inherited. Clicking it lists the
 * levels; the ✕ on an own priority clears it so the task inherits again.
 */
export function PriorityLabel({
  taskId,
  priority,
  showEmpty = false,
  readOnly = false,
  alwaysShowClear = false,
}: PriorityLabelProps) {
  const { t } = useTranslation("tasks");
  const context = useContext(PriorityEditContext);
  const edit = readOnly ? null : context;
  const [open, setOpen] = useState(false);
  if (!priority && !(showEmpty && edit)) {
    return null;
  }
  const own = priority && !priority.inherited;
  const pill = cn(
    "inline-flex h-6 items-center gap-1 rounded-full px-2 text-body-small-default",
    priority?.inherited && "opacity-60",
    !priority &&
      "border border-dashed border-[var(--content-tertiary)] text-[var(--content-tertiary)]",
  );
  const pillStyle = priority
    ? {
        color: priority.color ?? "var(--content-secondary)",
        background: "var(--tag-bg-neutral)",
      }
    : undefined;
  const label = priority?.name ?? t("detail.priority");
  const title = priority?.inherited ? t("row.priorityInherited") : undefined;
  if (!edit) {
    return (
      <span className={pill} style={pillStyle} title={title}>
        {label}
      </span>
    );
  }
  const pick = (key: string | null) => {
    edit.setPriority(taskId, key);
    setOpen(false);
  };
  return (
    <span
      className={cn(pill, "group/pill hover:brightness-95", own && "pr-0.5")}
      style={pillStyle}
      // A row or board card opens the task on click; the label only edits.
      onClick={(event) => event.stopPropagation()}
    >
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <Button
            variant="ghost"
            className="h-auto min-w-0 bg-transparent p-0 text-body-small-default font-normal text-inherit hover:bg-transparent"
            title={title ?? t("priorityLabel.change")}
            aria-label={t("priorityLabel.changeNamed", { name: label })}
          >
            {label}
          </Button>
        </Popover.Trigger>
        <Popover.Content align="start" className="w-48 p-1">
          <div role="menu" className="flex flex-col">
            {edit.levels.map((level) => (
              <Button
                key={level.key}
                role="menuitemradio"
                aria-checked={own ? priority.key === level.key : false}
                variant="ghost"
                className="justify-start gap-2"
                onClick={() => pick(level.key)}
              >
                <span
                  aria-hidden
                  className="inline-block size-2.5 rounded-full"
                  style={{
                    background: level.color ?? "var(--content-tertiary)",
                  }}
                />
                <span className="flex-1 text-left">{level.name}</span>
                {own && priority.key === level.key ? (
                  <Check size={14} aria-hidden />
                ) : null}
              </Button>
            ))}
            {own ? (
              <Button
                role="menuitem"
                variant="ghost"
                className="justify-start text-[var(--content-secondary)]"
                onClick={() => pick(null)}
              >
                {t("priorityLabel.clear")}
              </Button>
            ) : null}
          </div>
        </Popover.Content>
      </Popover.Root>
      {own ? (
        <Button
          variant="ghost"
          size="compact"
          iconOnly={<X size={12} />}
          aria-label={t("priorityLabel.clear")}
          title={t("priorityLabel.clear")}
          className={cn(
            "size-4 min-w-0 rounded-full p-0 text-inherit",
            !alwaysShowClear &&
              "opacity-0 group-hover/pill:opacity-100 focus-visible:opacity-100",
          )}
          onClick={() => pick(null)}
        />
      ) : null}
    </span>
  );
}

/**
 * In place of the priority label on a Someday task (rows and board cards):
 * Someday is out of scheduling and priority, so its priority is not shown.
 * The priority stays saved and shows again when the task leaves Someday.
 */
export function SomedayLabel() {
  const { t } = useTranslation("tasks");
  return (
    <span
      className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--tag-bg-neutral)] px-2 text-body-small-default text-[var(--content-tertiary)]"
      title={t("detail.somedayHelp")}
    >
      {t("detail.someday")}
    </span>
  );
}
