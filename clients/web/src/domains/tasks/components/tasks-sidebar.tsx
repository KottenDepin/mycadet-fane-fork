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

import { useEffect, useRef } from "react";

import { useTranslation } from "@/i18n";
import { Button, cn, PanelItem } from "@mycadet/design-library";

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
function useSectionEntries() {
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
  return { entries, settingsEntry };
}

export function TasksSidebar({
  section,
  onNavigate,
  onExport,
  exporting = false,
}: TasksSidebarProps) {
  const { t } = useTranslation("tasks");
  const { entries, settingsEntry } = useSectionEntries();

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

/**
 * The same sections on a phone, where the rail does not fit: one row of
 * pills that scrolls sideways, the current one scrolled into view. Calendars
 * & hours sits at the end, as it does below the rail. Export stays on the
 * desktop rail: a JSON download is not something to do from a phone.
 */
export function TasksMobileNav({
  section,
  onNavigate,
}: Pick<TasksSidebarProps, "section" | "onNavigate">) {
  const { t } = useTranslation("tasks");
  const { entries, settingsEntry } = useSectionEntries();
  const navRef = useRef<HTMLElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);
  // Centre the current pill by scrolling the row itself: scrollIntoView
  // would also scroll the page's own containers sideways.
  useEffect(() => {
    const nav = navRef.current;
    const active = activeRef.current;
    if (nav && active) {
      const row = nav.getBoundingClientRect();
      const pill = active.getBoundingClientRect();
      nav.scrollLeft += pill.left - row.left - (row.width - pill.width) / 2;
    }
  }, [section]);

  return (
    <nav
      ref={navRef}
      aria-label={t("nav.label")}
      className="flex shrink-0 gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]"
    >
      {[...entries, settingsEntry].map((entry) => {
        const active = section === entry.key;
        const Icon = entry.icon;
        return (
          <button
            key={entry.key}
            ref={active ? activeRef : undefined}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => onNavigate(entry.key)}
            className={cn(
              "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-body-small-default whitespace-nowrap",
              active
                ? "border-[var(--border-active)] bg-[var(--surface-hover)] text-[var(--content-default)]"
                : "border-[var(--border-default)] text-[var(--content-secondary)]",
            )}
          >
            <Icon size={15} aria-hidden />
            {entry.label}
          </button>
        );
      })}
    </nav>
  );
}
