import {
  CalendarDays,
  CheckCheck,
  Hourglass,
  Inbox,
  Lightbulb,
  Plus,
  Sun,
} from "lucide-react";
import { useState } from "react";

import { useTranslation } from "@/i18n";
import { Button, Input, PanelItem } from "@mycadet/design-library";

import type { Project } from "@/domains/tasks/types";

export type TasksLocation =
  | {
      kind: "view";
      view:
        | "today"
        | "upcoming"
        | "inbox"
        | "someday"
        | "waiting"
        | "completed";
    }
  | { kind: "project"; projectId: string }
  | { kind: "search"; query: string };

export interface TasksSidebarProps {
  location: TasksLocation;
  projects: Project[];
  onNavigate: (location: TasksLocation) => void;
  onCreateProject: (name: string) => void;
}

/** The Tasks view's left rail: fixed views, then the guardian's projects. */
export function TasksSidebar({
  location,
  projects,
  onNavigate,
  onCreateProject,
}: TasksSidebarProps) {
  const { t } = useTranslation("tasks");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const views = [
    { view: "today", label: t("nav.today"), icon: Sun },
    { view: "upcoming", label: t("nav.upcoming"), icon: CalendarDays },
    { view: "inbox", label: t("nav.inbox"), icon: Inbox },
    { view: "waiting", label: t("nav.waiting"), icon: Hourglass },
    { view: "someday", label: t("nav.someday"), icon: Lightbulb },
    { view: "completed", label: t("nav.completed"), icon: CheckCheck },
  ] as const;

  const isActive = (candidate: TasksLocation) =>
    candidate.kind === location.kind &&
    (candidate.kind === "view"
      ? location.kind === "view" && candidate.view === location.view
      : candidate.kind === "project" &&
        location.kind === "project" &&
        candidate.projectId === location.projectId);

  return (
    <nav aria-label={t("nav.label")} className="flex flex-col gap-1">
      {views.map((entry) => (
        <PanelItem
          key={entry.view}
          shape="pill"
          icon={entry.icon}
          label={entry.label}
          active={isActive({ kind: "view", view: entry.view })}
          onSelect={() => onNavigate({ kind: "view", view: entry.view })}
        />
      ))}
      <h3 className="mt-4 px-3 pb-1 text-label-small-default text-[var(--content-tertiary)]">
        {t("nav.projects")}
      </h3>
      {projects
        .filter((p) => !p.isInbox)
        .map((project) => (
          <PanelItem
            key={project.id}
            shape="pill"
            label={
              project.icon ? `${project.icon} ${project.name}` : project.name
            }
            active={isActive({ kind: "project", projectId: project.id })}
            onSelect={() =>
              onNavigate({ kind: "project", projectId: project.id })
            }
          />
        ))}
      {adding ? (
        <Input
          fullWidth
          autoFocus
          value={name}
          placeholder={t("nav.projectName")}
          aria-label={t("nav.projectName")}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => {
            setAdding(false);
            setName("");
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && name.trim()) {
              onCreateProject(name.trim());
              setAdding(false);
              setName("");
            } else if (event.key === "Escape") {
              setAdding(false);
            }
          }}
        />
      ) : (
        <Button
          variant="ghost"
          size="compact"
          className="self-start"
          leftIcon={<Plus size={14} />}
          onClick={() => setAdding(true)}
        >
          {t("nav.newProject")}
        </Button>
      )}
    </nav>
  );
}
