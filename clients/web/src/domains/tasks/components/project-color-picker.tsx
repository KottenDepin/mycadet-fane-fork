import { Check } from "lucide-react";
import { useState } from "react";

import { useTranslation } from "@/i18n";
import { Button, cn, Popover } from "@mycadet/design-library";

/** The palette offered for projects (pink, yellow and red first). */
export const PROJECT_COLORS = [
  { value: "#E93D82", key: "pink" },
  { value: "#FFC53D", key: "yellow" },
  { value: "#E5484D", key: "red" },
  { value: "#F76B15", key: "orange" },
  { value: "#30A46C", key: "green" },
  { value: "#12A594", key: "teal" },
  { value: "#3E63DD", key: "blue" },
  { value: "#8E4EC6", key: "violet" },
  { value: "#AD7F58", key: "brown" },
  { value: "#8B8D98", key: "grey" },
] as const;

interface ProjectColorPickerProps {
  projectName: string;
  color: string | null;
  onChange: (color: string | null) => void;
}

/** A project's color dot; clicking it opens the palette. */
export function ProjectColorPicker({
  projectName,
  color,
  onChange,
}: ProjectColorPickerProps) {
  const { t } = useTranslation("tasks");
  const [open, setOpen] = useState(false);
  const pick = (next: string | null) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="compact"
          aria-label={t("projectColor.change", { name: projectName })}
          title={t("projectColor.change", { name: projectName })}
          className="shrink-0 px-1"
        >
          <span
            aria-hidden
            className={cn(
              "inline-block size-3 rounded-full",
              !color && "border border-dashed border-[var(--content-tertiary)]",
            )}
            style={color ? { background: color } : undefined}
          />
        </Button>
      </Popover.Trigger>
      <Popover.Content align="start" className="w-56 p-3">
        <div
          role="group"
          aria-label={t("projectColor.palette")}
          className="grid grid-cols-5 gap-2"
        >
          {PROJECT_COLORS.map((c) => (
            <Button
              key={c.value}
              variant="ghost"
              aria-label={t(`projectColor.${c.key}`)}
              aria-pressed={color?.toUpperCase() === c.value}
              title={t(`projectColor.${c.key}`)}
              onClick={() => pick(c.value)}
              className="size-8 min-w-0 rounded-full p-0"
              style={{ background: c.value }}
            >
              {color?.toUpperCase() === c.value ? (
                <Check size={14} aria-hidden className="text-white" />
              ) : null}
            </Button>
          ))}
        </div>
        {color ? (
          <Button
            variant="ghost"
            className="mt-3 w-full"
            onClick={() => pick(null)}
          >
            {t("projectColor.none")}
          </Button>
        ) : null}
      </Popover.Content>
    </Popover.Root>
  );
}
