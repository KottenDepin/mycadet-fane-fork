import {
  CalendarClock,
  CalendarDays,
  Download,
  Inbox,
  Kanban,
  Lightbulb,
  ListTree,
  Sun,
} from "lucide-react";

import { useTranslation } from "@/i18n";
import { Button, PanelItem } from "@mycadet/design-library";

export const TASK_SECTIONS = [
  "today",
  "inbox",
  "next7",
  "outline",
  "boards",
  "someday",
  "calendars",
] as const;
export type TaskSection = (typeof TASK_SECTIONS)[number];

export function isTaskSection(value: string | undefined): value is TaskSection {
  return TASK_SECTIONS.some((section) => section === value);
}

export interface TasksSidebarProps {
  /** Current section, or null while a search is shown. */
  section: TaskSection | null;
  onNavigate: (section: TaskSection) => void;
  /** Download every task as a JSON file. */
  onExport?: () => void;
  exporting?: boolean;
}

/**
 * The Tasks view's left rail. Today and Next 7 days are lists of next
 * steps; Inbox holds tasks still missing a required field; Outline is
 * every project as a tree; Boards show the lowest-level tasks by status;
 * Someday holds parked long-term ideas.
 */
export function TasksSidebar({
  section,
  onNavigate,
  onExport,
  exporting = false,
}: TasksSidebarProps) {
  const { t } = useTranslation("tasks");
  const entries = [
    { key: "today", label: t("nav.today"), icon: Sun },
    { key: "inbox", label: t("nav.inbox"), icon: Inbox },
    { key: "next7", label: t("nav.next7"), icon: CalendarDays },
    { key: "outline", label: t("nav.outline"), icon: ListTree },
    { key: "boards", label: t("nav.boards"), icon: Kanban },
    { key: "someday", label: t("nav.someday"), icon: Lightbulb },
  ] as const;
  const settingsEntry = {
    key: "calendars",
    label: t("nav.calendars"),
    icon: CalendarClock,
  } as const;

  return (
    <nav aria-label={t("nav.label")} className="flex flex-col gap-1">
      {entries.map((entry) => (
        <PanelItem
          key={entry.key}
          shape="pill"
          icon={entry.icon}
          label={entry.label}
          active={section === entry.key}
          onSelect={() => onNavigate(entry.key)}
        />
      ))}
      <div className="mt-4">
        <PanelItem
          shape="pill"
          icon={settingsEntry.icon}
          label={settingsEntry.label}
          active={section === settingsEntry.key}
          onSelect={() => onNavigate(settingsEntry.key)}
        />
      </div>
      {onExport ? (
        <div className="mt-2">
          <Button
            variant="ghost"
            size="compact"
            leftIcon={<Download size={14} />}
            disabled={exporting}
            onClick={onExport}
          >
            {t("export.button")}
          </Button>
        </div>
      ) : null}
    </nav>
  );
}
