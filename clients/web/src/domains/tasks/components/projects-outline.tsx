import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

import {
  OUTLINE_DRAG_TYPE,
  OutlineView,
} from "@/domains/tasks/components/outline-view";
import { useTranslation } from "@/i18n";
import { ProjectColorPicker } from "@/domains/tasks/components/project-color-picker";
import { getLocalSetting, setLocalSetting } from "@/utils/local-settings";
import { Button, Input, cn } from "@mycadet/design-library";

import type {
  MoveRequest,
  TaskSummary,
  ViewResult,
} from "@/domains/tasks/types";

const COLLAPSED_KEY = "cadet:tasksOutlineCollapsedProjects";

function readCollapsed(): Set<string> {
  try {
    const saved: unknown = JSON.parse(getLocalSetting(COLLAPSED_KEY, "[]"));
    return new Set(
      Array.isArray(saved)
        ? saved.filter((id): id is string => typeof id === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

export interface ProjectsOutlineProps {
  result: ViewResult;
  /** Project the outline is zoomed into, or null for every project. */
  focusProjectId: string | null;
  selectedTaskId: string | null;
  onFocus: (projectId: string | null) => void;
  onSelect: (taskId: string) => void;
  onToggleDone: (taskId: string, done: boolean) => void;
  onToggleCollapse: (taskId: string, collapsed: boolean) => void;
  onMove: (move: MoveRequest) => void;
  onRename: (taskId: string, title: string) => void;
  onCreateAfter: (
    projectId: string,
    title: string,
    after: TaskSummary | null,
  ) => void;
  onCreateProject: (name: string) => void;
  /** Turn a project into a summary task (offered when zoomed in). */
  onProjectToTask: (projectId: string) => void;
  /** The Inbox project, which cannot be converted. */
  inboxProjectId?: string;
  /** Each project's color (by id), and how to change it. */
  projectColors: Record<string, string | null>;
  onSetProjectColor: (projectId: string, color: string | null) => void;
}

/**
 * The Outline: every project is a top-level node holding its task tree
 * (SkedPal style), the Inbox project first. A project collapses with its
 * chevron; its name zooms in, and a back button returns to every project.
 */
export function ProjectsOutline({
  result,
  focusProjectId,
  selectedTaskId,
  onFocus,
  onSelect,
  onToggleDone,
  onToggleCollapse,
  onMove,
  onRename,
  onCreateAfter,
  onCreateProject,
  onProjectToTask,
  inboxProjectId,
  projectColors,
  onSetProjectColor,
}: ProjectsOutlineProps) {
  const { t } = useTranslation("tasks");
  const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsed);
  const [newProject, setNewProject] = useState("");
  const [dropProject, setDropProject] = useState<string | null>(null);

  const toggleProject = (id: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      setLocalSetting(COLLAPSED_KEY, JSON.stringify([...next]));
      return next;
    });
  };

  // The container for unfiled tasks is titled "Inbox" in the Outline
  // (user, 2026-12-06); rows and the card still say "No project".
  const titleOf = (group: { key: string; title: string }) =>
    group.key === inboxProjectId ? t("nav.inbox") : group.title;
  const groups = focusProjectId
    ? result.groups.filter((g) => g.key === focusProjectId)
    : result.groups;
  const focused = focusProjectId ? groups[0] : undefined;

  return (
    <div className="flex flex-col gap-2">
      {focused ? (
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="compact"
            leftIcon={<ChevronLeft size={14} />}
            onClick={() => onFocus(null)}
          >
            {t("outline.allProjects")}
          </Button>
          {focused.key !== inboxProjectId ? (
            <Button
              variant="outlined"
              size="compact"
              className="ml-auto"
              onClick={() => onProjectToTask(focused.key)}
            >
              {t("outline.projectToTask")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {groups.map((group) => {
        const isCollapsed = !focusProjectId && collapsed.has(group.key);
        return (
          <section
            key={group.key}
            aria-label={titleOf(group)}
            // The whole project block takes a dropped task; a drop on a task
            // row is handled (and stopped) by the row.
            className={cn(
              "flex flex-col rounded-[var(--app-radius-md,8px)] pb-2",
              dropProject === group.key &&
                "bg-[var(--surface-hover)] ring-1 ring-[var(--border-active)]",
            )}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(OUTLINE_DRAG_TYPE)) {
                event.preventDefault();
                setDropProject(group.key);
              }
            }}
            onDragLeave={(event) => {
              // Only when the pointer leaves the whole project block, not
              // when it moves from one of its rows to another.
              if (!(
                event.relatedTarget instanceof Node &&
                event.currentTarget.contains(event.relatedTarget)
              )) {
                setDropProject(null);
              }
            }}
            // A row's drop stops before reaching here: clear the highlight
            // on the way down instead.
            onDropCapture={() => setDropProject(null)}
            onDrop={(event) => {
              event.preventDefault();
              const dragged = event.dataTransfer.getData(OUTLINE_DRAG_TYPE);
              if (dragged) {
                // Dropped anywhere in a project but on a task row (its title,
                // empty space, the Add a task bar): move to the end of its
                // top level.
                onMove({
                  ids: [dragged],
                  parent_id: null,
                  project: group.key,
                });
              }
            }}
          >
            <div className="flex items-center gap-2 rounded-[var(--app-radius-sm,6px)] py-1">
              {focusProjectId ? null : (
                <Button
                  variant="ghost"
                  size="compact"
                  iconOnly={
                    <ChevronRight
                      className={cn(
                        "transition-transform",
                        !isCollapsed && "rotate-90",
                      )}
                    />
                  }
                  aria-label={isCollapsed ? t("row.expand") : t("row.collapse")}
                  onClick={() => toggleProject(group.key)}
                />
              )}
              {group.key === inboxProjectId ? null : (
                <ProjectColorPicker
                  projectName={group.title}
                  color={projectColors[group.key] ?? null}
                  onChange={(color) => onSetProjectColor(group.key, color)}
                />
              )}
              <Button
                variant="link"
                onClick={() => onFocus(group.key)}
                className="text-left text-title-small text-[var(--content-default)] no-underline"
              >
                {titleOf(group)}
              </Button>
              <span className="text-body-small-default text-[var(--content-tertiary)]">
                {group.items.filter((i) => i.task.status !== "done").length}
              </span>
            </div>
            {isCollapsed ? null : (
              <OutlineView
                items={group.items}
                today={result.today}
                selectedTaskId={selectedTaskId}
                onSelect={onSelect}
                onToggleDone={onToggleDone}
                onToggleCollapse={onToggleCollapse}
                onMove={onMove}
                onRename={onRename}
                onCreateAfter={(title, after) =>
                  onCreateAfter(group.key, title, after)
                }
              />
            )}
          </section>
        );
      })}
      {focusProjectId ? null : (
        <div className="pl-9 pr-2 pt-2">
          <Input
            fullWidth
            value={newProject}
            placeholder={t("nav.newProject")}
            aria-label={t("nav.newProject")}
            onChange={(event) => setNewProject(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && newProject.trim()) {
                onCreateProject(newProject.trim());
                setNewProject("");
              }
            }}
          />
        </div>
      )}
      {/* Keyboard shortcuts mean nothing on a touch screen, where the
          row's "…" menu carries the moves. */}
      <p className="px-2 pt-2 text-body-small-default text-[var(--content-tertiary)] [@media(hover:none)]:hidden">
        {t("outline.shortcuts")}
      </p>
    </div>
  );
}
