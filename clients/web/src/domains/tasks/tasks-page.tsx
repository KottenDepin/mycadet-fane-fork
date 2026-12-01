import { ListChecks } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { useActiveAssistantId } from "@/assistant/use-active-assistant-id";
import { DetailDrawer, MobileDetailOverlay } from "@/components/detail-drawer";
import { PageEmptyState } from "@/components/page-empty-state";
import { BoardView } from "@/domains/tasks/components/board-view";
import { OutlineView } from "@/domains/tasks/components/outline-view";
import { TaskDetailPanel } from "@/domains/tasks/components/task-detail-panel";
import { TaskListView } from "@/domains/tasks/components/task-list-view";
import {
  TasksSidebar,
  type TasksLocation,
} from "@/domains/tasks/components/tasks-sidebar";
import {
  useBoard,
  usePriorityLevels,
  useProjects,
  useTaskDetail,
  useTaskMutations,
  useTasksSync,
  useTaskView,
} from "@/domains/tasks/hooks/use-tasks";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { useTranslation } from "@/i18n";
import { routes } from "@/utils/routes";
import { Input, SegmentControl } from "@mycadet/design-library";
import { Notice } from "@mycadet/design-library/components/notice";
import { Skeleton } from "@mycadet/design-library/components/skeleton";

import type { TaskSummary, ViewName } from "@/domains/tasks/types";

const LIST_VIEWS = [
  "today",
  "upcoming",
  "inbox",
  "waiting",
  "someday",
  "completed",
] as const;
type ListView = (typeof LIST_VIEWS)[number];

function isListView(value: string | undefined): value is ListView {
  return (LIST_VIEWS as readonly string[]).includes(value ?? "");
}

const VIEW_TITLE_KEYS = {
  today: "nav.today",
  upcoming: "nav.upcoming",
  inbox: "nav.inbox",
  waiting: "nav.waiting",
  someday: "nav.someday",
  completed: "nav.completed",
} as const;

/**
 * The Tasks view: the guardian's task list, shared with the assistant's
 * `todo_*` tools. URL-owned state: `/assistant/tasks/:view`,
 * `/assistant/tasks/project/:projectId` (`?mode=board` for the board),
 * `?q=` for search and `?task=` for the open task.
 */
export function TasksPage() {
  const { t } = useTranslation("tasks");
  const navigate = useNavigate();
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const assistantId = useActiveAssistantId();
  const isMobile = useIsMobile();
  useTasksSync(assistantId);

  const query = search.get("q") ?? "";
  const selectedTaskId = search.get("task");
  const mode = search.get("mode") === "board" ? "board" : "outline";
  const location: TasksLocation = query
    ? { kind: "search", query }
    : params.projectId
      ? { kind: "project", projectId: params.projectId }
      : { kind: "view", view: isListView(params.view) ? params.view : "today" };

  const projects = useProjects(assistantId);
  const priorities = usePriorityLevels(assistantId);
  const mutations = useTaskMutations(assistantId);
  const inbox = projects.data?.find((p) => p.isInbox);

  const viewName: ViewName =
    location.kind === "search"
      ? "search"
      : location.kind === "project"
        ? "project"
        : location.view;
  const outlineMode =
    location.kind === "project" ||
    (location.kind === "view" && location.view === "inbox");
  const view = useTaskView(
    assistantId,
    viewName,
    {
      project: location.kind === "project" ? location.projectId : undefined,
      query: location.kind === "search" ? location.query : undefined,
      days:
        location.kind === "view" && location.view === "upcoming"
          ? 14
          : undefined,
    },
    !(location.kind === "project" && mode === "board"),
  );
  const board = useBoard(
    assistantId,
    location.kind === "project" && mode === "board" ? location.projectId : null,
  );
  const detail = useTaskDetail(assistantId, selectedTaskId);

  const [searchDraft, setSearchDraft] = useState(query);

  const go = useCallback(
    (next: TasksLocation) => {
      if (next.kind === "project") {
        void navigate(routes.tasks.project(next.projectId));
      } else if (next.kind === "view") {
        void navigate(routes.tasks.view(next.view));
      }
    },
    [navigate],
  );

  const setParam = useCallback(
    (key: string, value: string | null) => {
      const next = new URLSearchParams(search);
      if (value) {
        next.set(key, value);
      } else {
        next.delete(key);
      }
      setSearch(next);
    },
    [search, setSearch],
  );

  const selectTask = useCallback(
    (id: string | null) => setParam("task", id),
    [setParam],
  );

  const toggleDone = useCallback(
    (id: string, done: boolean) =>
      mutations.complete.mutate({
        ids: [id],
        action: done ? "complete" : "reopen",
      }),
    [mutations.complete],
  );

  const project =
    location.kind === "project"
      ? projects.data?.find((p) => p.id === location.projectId)
      : undefined;
  const title =
    location.kind === "project"
      ? (project?.name ?? "")
      : location.kind === "search"
        ? t("search.title", { query: location.query })
        : t(VIEW_TITLE_KEYS[location.view]);

  /** Quick add: lands in the current project, or Today/Inbox. */
  const quickAdd = (taskTitle: string) => {
    if (location.kind === "project") {
      mutations.create.mutate({
        tasks: [{ title: taskTitle }],
        project: location.projectId,
      });
    } else if (
      location.kind === "view" &&
      (location.view === "today" || location.view === "upcoming")
    ) {
      mutations.create.mutate({
        tasks: [{ title: taskTitle, do_on: "today" }],
      });
    } else {
      mutations.create.mutate({ tasks: [{ title: taskTitle }] });
    }
  };

  const createAfter = (taskTitle: string, after: TaskSummary | null) => {
    const projectRef =
      location.kind === "project" ? location.projectId : inbox?.id;
    mutations.create.mutate(
      after?.task.parentId
        ? { tasks: [{ title: taskTitle }], parent_id: after.task.parentId }
        : { tasks: [{ title: taskTitle }], project: projectRef },
      {
        onSuccess: (result) => {
          if (after && result.ids[0]) {
            mutations.move.mutate({
              ids: [result.ids[0]],
              after_id: after.task.id,
            });
          }
        },
      },
    );
  };

  const outlineItems = useMemo(
    () =>
      view.data && outlineMode
        ? view.data.groups.flatMap((g) => (g.key === "open" ? g.items : []))
        : [],
    [view.data, outlineMode],
  );
  const somedayItems = useMemo(
    () =>
      view.data && outlineMode
        ? (view.data.groups.find((g) => g.key === "someday")?.items ?? [])
        : [],
    [view.data, outlineMode],
  );

  const renderBody = () => {
    if (location.kind === "project" && mode === "board") {
      if (board.isLoading) {
        return <Skeleton className="h-64 w-full" />;
      }
      if (board.isError || !board.data) {
        return <Notice tone="error">{t("errors.load")}</Notice>;
      }
      return (
        <BoardView
          board={board.data}
          today={view.data?.today ?? new Date().toISOString().slice(0, 10)}
          selectedTaskId={selectedTaskId}
          onSelect={selectTask}
          onToggleDone={toggleDone}
          onMove={(move) => mutations.move.mutate(move)}
        />
      );
    }
    if (view.isLoading) {
      return (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-2/3" />
        </div>
      );
    }
    if (view.isError || !view.data) {
      return <Notice tone="error">{t("errors.load")}</Notice>;
    }
    if (outlineMode) {
      return (
        <div className="flex flex-col gap-4">
          <OutlineView
            items={outlineItems}
            today={view.data.today}
            selectedTaskId={selectedTaskId}
            onSelect={selectTask}
            onToggleDone={toggleDone}
            onToggleCollapse={(id, collapsed) =>
              mutations.update.mutate({ id, set: { collapsed } })
            }
            onMove={(move) => mutations.move.mutate(move)}
            onRename={(id, newTitle) =>
              mutations.update.mutate({ id, set: { title: newTitle } })
            }
            onCreateAfter={createAfter}
          />
          {somedayItems.length ? (
            <TaskListView
              result={{
                ...view.data,
                groups: [{ key: "someday", title: "", items: somedayItems }],
              }}
              selectedTaskId={selectedTaskId}
              showProject={false}
              onSelect={selectTask}
              onToggleDone={toggleDone}
            />
          ) : null}
        </div>
      );
    }
    if (view.data.total === 0 && viewName !== "today") {
      return (
        <PageEmptyState
          icon={ListChecks}
          title={t("empty.title")}
          description={t("empty.description")}
        />
      );
    }
    return (
      <TaskListView
        result={view.data}
        selectedTaskId={selectedTaskId}
        showProject
        onSelect={selectTask}
        onToggleDone={toggleDone}
      />
    );
  };

  const section = (
    <div className="flex h-full min-h-0 gap-6 p-4">
      {!isMobile ? (
        <aside className="w-56 shrink-0 overflow-y-auto">
          <TasksSidebar
            location={location}
            projects={projects.data ?? []}
            onNavigate={go}
            onCreateProject={(name) =>
              mutations.saveProject.mutate(
                { name },
                {
                  onSuccess: (result) =>
                    go({ kind: "project", projectId: result.project.id }),
                },
              )
            }
          />
        </aside>
      ) : null}
      <main className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto">
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="text-title-small text-[var(--content-default)]">
            {title}
          </h1>
          {location.kind === "project" ? (
            <SegmentControl
              items={[
                { value: "outline", label: t("modes.outline") },
                { value: "board", label: t("modes.board") },
              ]}
              value={mode}
              onChange={(next) =>
                setParam("mode", next === "board" ? "board" : null)
              }
            />
          ) : null}
          <div className="ml-auto w-56">
            <Input
              fullWidth
              type="search"
              value={searchDraft}
              placeholder={t("search.placeholder")}
              aria-label={t("search.placeholder")}
              onChange={(event) => setSearchDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  setParam("q", searchDraft.trim() || null);
                }
              }}
            />
          </div>
        </header>
        {!outlineMode && location.kind !== "search" ? (
          <QuickAdd onAdd={quickAdd} placeholder={t("quickAdd.placeholder")} />
        ) : null}
        {renderBody()}
      </main>
    </div>
  );

  const detailPanel = selectedTaskId ? (
    <TaskDetailPanel
      detail={detail.data}
      isLoading={detail.isLoading}
      projects={projects.data ?? []}
      priorities={priorities.data ?? []}
      mutations={mutations}
      onClose={() => selectTask(null)}
      onSelectTask={selectTask}
      onOpenConversation={(id) => void navigate(routes.conversation(id))}
    />
  ) : null;

  if (detailPanel && isMobile) {
    return <MobileDetailOverlay>{detailPanel}</MobileDetailOverlay>;
  }
  return detailPanel ? (
    <DetailDrawer
      storageKey="tasksDetailDrawerWidth"
      detailKey={selectedTaskId ?? undefined}
      section={section}
      detail={detailPanel}
    />
  ) : (
    section
  );
}

function QuickAdd({
  onAdd,
  placeholder,
}: {
  onAdd: (title: string) => void;
  placeholder: string;
}) {
  const [value, setValue] = useState("");
  return (
    <Input
      fullWidth
      value={value}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && value.trim()) {
          onAdd(value.trim());
          setValue("");
        }
      }}
    />
  );
}
