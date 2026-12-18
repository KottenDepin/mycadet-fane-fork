import { type ReactNode, useState } from "react";

import { Button, cn, Popover } from "@mycadet/design-library";

interface PropertyChipProps {
  /** Marks the chip for the "To leave the Inbox" links. */
  field?: string;
  icon: ReactNode;
  /** The value, or the property's name when it is empty. */
  text: ReactNode;
  /** Accessible name, e.g. "Due on: Thu 31 Dec". */
  label: string;
  empty?: boolean;
  /** Still needed to leave the Inbox: dashed amber outline. */
  missing?: boolean;
  /** Text and outline colour, e.g. the status colour. */
  color?: string | null;
  /** The editor shown in the popover; `close` hides it. */
  children: (close: () => void) => ReactNode;
  contentClassName?: string;
}

/**
 * One property of a task as a small label under its title. Clicking it
 * opens the editor; an empty property shows greyed.
 */
export function PropertyChip({
  field,
  icon,
  text,
  label,
  empty = false,
  missing = false,
  color,
  children,
  contentClassName,
}: PropertyChipProps) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          data-field={field}
          aria-label={label}
          title={label}
          className={cn(
            "h-7 gap-1.5 rounded-full border px-2.5 text-body-small-default font-normal",
            empty
              ? "border-dashed border-[var(--border-default)] text-[var(--content-tertiary)]"
              : "border-[var(--border-subtle)] bg-[var(--tag-bg-neutral)] text-[var(--content-secondary)]",
            missing && "border-dashed border-[#F5A524]",
          )}
          style={color ? { color, borderColor: color } : undefined}
        >
          <span aria-hidden className="inline-flex shrink-0">
            {icon}
          </span>
          {text}
        </Button>
      </Popover.Trigger>
      <Popover.Content
        align="start"
        className={cn("w-72 p-3", contentClassName)}
      >
        {children(() => setOpen(false))}
      </Popover.Content>
    </Popover.Root>
  );
}
