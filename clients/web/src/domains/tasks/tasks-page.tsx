import { CheckCheck, ListChecks } from "lucide-react";
import { useCallback, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { useActiveAssistantId } from "@/assistant/use-active-assistant-id";
import { fetchTasksExport } from "@/domains/tasks/api/tasks-api";
import { saveFile } from "@/runtime/native-file";
import { DetailDrawer, MobileDetailOverlay } from "@/components/detail-drawer";
import { PageEmptyState } from "@/components/page-empty-state";
import { BoardView } from "@/domains/tasks/components/board-view";
import { CalendarDayView } from "@/domains/tasks/components/calendar-day-view";
import { CalendarSettingsView } from "@/domains/tasks/components/calendar-settings";
import { DayLoad, WeekView } from "@/domains/tasks/components/week-view";
import { PriorityEditContext } from "@/domains/tasks/components/priority-label";
import {
  type TaskActions,
  TaskActionsProvider,
} from "@/domains/tasks/components/task-actions";
import { ProjectsOutline } from "@/domains/tasks/components/projects-outline";
import { TaskDetailPanel } from "@/domains/tasks/components/task-detail-panel";
import { TaskListView } from "@/domains/tasks/components/task-list-view";
import {
  isTaskSection,
  type TaskSection,
  TasksMobileNav,
  TasksSidebar,
} from "@/domains/tasks/components/tasks-sidebar";
import {
  useBoard,
  useCalendarSettings,
  useCalendarSettingsMutations,
  useCalendarToday,
  useCalendarWeek,
  usePriorityLevels,
  useProjects,
  useTaskDetail,
  useTaskMutations,
  useTasksSync,
  useTaskView,
} from "@/domains/tasks/hooks/use-tasks";
import { useElementSize } from "@/hooks/use-element-size";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { isOneOf } from "@/domains/tasks/utils/is-one-of";
import { useTranslation } from "@/i18n";
import { routes } from "@/utils/routes";
import {
  ConfirmDialog,
  FilterChip,
  Input,
  SegmentControl,
  Select,
} from "@mycadet/design-library";
import { Notice } from "@mycadet/design-library/components/notice";
import { Skeleton } from "@mycadet/design-library/components/skeleton";
import { toast } from "@mycadet/design-library/components/toast";

import {
  BOARD_GROUPS,
  BOARD_WINDOWS,
  type BoardGroup,
  type BoardWindow,
  type TaskSummary,
  type ViewName,
} from "@/domains/tasks/types";

/** Labels of the board quick filters. */
const BOARD_WINDOW_KEYS = {
  next7: "boards.next7",
  week: "boards.thisWeek",
  unplanned: "boards.unplanned",
} as const;

const SECTION_TITLE_KEYS = {
  today: "nav.today",
  inbox: "nav.inbox",
  next7: "nav.next7",
  outline: "nav.outline",
  boards: "nav.boards",
  someday: "nav.someday",
  calendars: "nav.calendars",
} as const;

const NEXT7_LAYOUTS = ["days", "week", "projects"] as const;
type Next7Layout = (typeof NEXT7_LAYOUTS)[number];

const SECTION_VIEW: Record<
  Exclude<TaskSection, "boards" | "calendars">,
  ViewName
> = {
  today: "today",
  inbox: "inbox",
  next7: "upcoming",
  outline: "outline",
  someday: "someday",
};

/**
 * The Tasks view: the guardian's task list, shared with the assistant's
 * `todo_*` tools. URL-owned state: `/assistant/tasks/:section`, `?q=` for
 * search, `?task=` for the open task, `?focus=` for the project the
 * outline is zoomed into, `?board=` for the board tab.
 */
export function TasksPage() {
  const { t } = useTranslation("tasks");
  const navigate = useNavigate();
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const assistantId = useActiveAssistantId();
  const isMobile = useIsMobile();
  // The page's own width, which a half-screen window or the app's side
  // panels shrink well below the viewport.
  const { ref: pageRef, size: pageSize } = useElementSize();
  const roomForSplit = pageSize.w >= SPLIT_MIN_WIDTH;
  useTasksSync(assistantId);

  const query = search.get("q") ?? "";
  const selectedTaskId = search.get("task");
  // The old per-project route opens the outline zoomed into that project.
  const legacyProject = params.projectId ?? null;
  const section: TaskSection = legacyProject
    ? "outline"
    : isTaskSection(params.view)
      ? params.view
      : "today";
  const focusProjectId = search.get("focus") ?? legacyProject;
  const boardTab = search.get("board") ?? "all";
  // Board view settings ride in the URL like the board itself.
  const groupParam = search.get("group") ?? "";
  const boardGroup: BoardGroup = isOneOf(BOARD_GROUPS, groupParam)
    ? groupParam
    : "priority";
  const windowParam = search.get("window") ?? "";
  const boardWindow: BoardWindow | null = isOneOf(BOARD_WINDOWS, windowParam)
    ? windowParam
    : null;

  const projects = useProjects(assistantId);
  const priorities = usePriorityLevels(assistantId);
  const mutations = useTaskMutations(assistantId);

  const viewName: ViewName | null = query
    ? "search"
    : section === "boards" || section === "calendars"
      ? null
      : SECTION_VIEW[section];
  const view = useTaskView(
    assistantId,
    viewName ?? "today",
    {
      query: query || undefined,
      days: viewName === "upcoming" ? 7 : undefined,
    },
    viewName !== null,
  );
  const board = useBoard(
    assistantId,
    viewName === null && section === "boards" ? boardTab : null,
    boardGroup,
    boardWindow,
  );
  const detail = useTaskDetail(assistantId, selectedTaskId);
  // Today shows the day's meetings beside the tasks (events, never tasks).
  const showCalendar = section === "today" && !query;
  const calendar = useCalendarToday(assistantId, showCalendar);
  const calendarSettings = useCalendarSettings(
    assistantId,
    section === "calendars" && !query,
  );
  const calendarMutations = useCalendarSettingsMutations(assistantId);
  // Next 7 days: Days (list with each day's load), Week (calendar grid) or
  // Projects (the week's tasks by project). In the URL as ?layout=.
  const layoutParam = search.get("layout") ?? "";
  const next7Layout: Next7Layout = isOneOf(NEXT7_LAYOUTS, layoutParam)
    ? layoutParam
    : "days";
  const showWeek = section === "next7" && !query && next7Layout !== "projects";
  const week = useCalendarWeek(assistantId, showWeek);
  const [searchDraft, setSearchDraft] = useState(query);
  const [exporting, setExporting] = useState(false);

  /** Save the whole task store as `cadet-tasks-YYYY-MM-DD.json`. */
  const exportTasks = async () => {
    setExporting(true);
    try {
      const data = await fetchTasksExport(assistantId);
      const day = new Date().toISOString().slice(0, 10);
      await saveFile(
        new Blob([JSON.stringify(data, null, 2)], {
          type: "application/json",
        }),
        `cadet-tasks-${day}.json`,
      );
      toast.success(t("export.done"));
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t("export.failed"),
      );
    } finally {
      setExporting(false);
    }
  };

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
  // Row "…" menu: cancel (no longer applicable) and delete, each with an
  // Undo. A task with open subtasks asks first: they are cancelled too.
  const [cancelWithSubtasks, setCancelWithSubtasks] =
    useState<TaskSummary | null>(null);
  const cancelTask = useCallback(
    (item: TaskSummary, cascade = false) =>
      mutations.complete.mutate(
        { ids: [item.task.id], action: "cancel", cascade },
        {
          onSuccess: () =>
            toast.info(t("actions.cancelled", { title: item.task.title }), {
              action: {
                label: t("detail.undo"),
                onClick: () =>
                  mutations.complete.mutate({
                    ids: [item.task.id],
                    action: "reopen",
                  }),
              },
            }),
        },
      ),
    [mutations.complete, t],
  );
  const rowActions: TaskActions = {
    cancel: (item) =>
      item.hasChildren &&
      item.progress &&
      item.progress.done < item.progress.total
        ? setCancelWithSubtasks(item)
        : cancelTask(item),
    remove: (item) =>
      mutations.remove.mutate(item.task.id, {
        onSuccess: () => {
          if (selectedTaskId === item.task.id) {
            selectTask(null);
          }
          toast.info(t("detail.deleted", { title: item.task.title }), {
            action: {
              label: t("detail.undo"),
              onClick: () => mutations.restore.mutate(item.task.id),
            },
          });
        },
      }),
  };
  const toggleDone = useCallback(
    (id: string, done: boolean) =>
      mutations.complete.mutate({
        ids: [id],
        action: done ? "complete" : "reopen",
      }),
    [mutations.complete],
  );

  const title = query
    ? t("search.title", { query })
    : t(SECTION_TITLE_KEYS[section]);

  /** Quick add: Today and Next 7 days plan it for today; Inbox just captures. */
  const quickAdd = (taskTitle: string) => {
    mutations.create.mutate({
      tasks: [
        section === "inbox"
          ? { title: taskTitle }
          : { title: taskTitle, do_on: "today" },
      ],
    });
  };

  const createAfter = (
    projectId: string,
    taskTitle: string,
    after: TaskSummary | null,
  ) => {
    mutations.create.mutate(
      after?.task.parentId
        ? { tasks: [{ title: taskTitle }], parent_id: after.task.parentId }
        : { tasks: [{ title: taskTitle }], project: projectId },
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

  const loading = (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-2/3" />
    </div>
  );

  const boardOptions = [
    { value: "all", label: t("boards.all") },
    ...(projects.data ?? [])
      .filter((p) => p.archivedAt === null)
      .map((p) => ({
        value: p.id,
        label: p.isInbox ? t("project.none") : p.name,
        icon: p.color ? (
          <span
            aria-hidden
            className="inline-block size-2.5 rounded-full"
            style={{ background: p.color }}
          />
        ) : undefined,
      })),
  ];
  const boardName =
    boardOptions.find((o) => o.value === boardTab)?.label ?? t("boards.all");

  const renderBoards = () => {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {board.isLoading ? (
          loading
        ) : board.isError || !board.data ? (
          <Notice tone="error">{t("errors.load")}</Notice>
        ) : (
          <BoardView
            board={board.data}
            today={view.data?.today ?? new Date().toISOString().slice(0, 10)}
            selectedTaskId={selectedTaskId}
            showProject={boardTab === "all"}
            onSelect={selectTask}
            onToggleDone={toggleDone}
            onMove={(move) => mutations.move.mutate(move)}
          />
        )}
      </div>
    );
  };

  const renderBody = () => {
    if (section === "calendars" && !query) {
      if (calendarSettings.isLoading) {
        return loading;
      }
      if (calendarSettings.isError || !calendarSettings.data) {
        return <Notice tone="error">{t("errors.load")}</Notice>;
      }
      return (
        <CalendarSettingsView
          settings={calendarSettings.data}
          saving={
            calendarMutations.calendars.isPending ||
            calendarMutations.timeMap.isPending ||
            calendarMutations.removeTimeMap.isPending
          }
          onSaveCalendars={(c) => calendarMutations.calendars.mutate(c)}
          onSaveTimeMap={(m) => calendarMutations.timeMap.mutate(m)}
          onDeleteTimeMap={(id) => calendarMutations.removeTimeMap.mutate(id)}
          onSetProject={(a) => calendarMutations.project.mutate(a)}
        />
      );
    }
    if (viewName === null) {
      return renderBoards();
    }
    if (view.isLoading) {
      return loading;
    }
    if (view.isError || !view.data) {
      return <Notice tone="error">{t("errors.load")}</Notice>;
    }
    if (viewName === "outline") {
      return (
        <ProjectsOutline
          result={view.data}
          focusProjectId={focusProjectId}
          selectedTaskId={selectedTaskId}
          onFocus={(id) => setParam("focus", id)}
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
          onCreateProject={(name) => mutations.saveProject.mutate({ name })}
          inboxProjectId={projects.data?.find((p) => p.isInbox)?.id}
          projectColors={Object.fromEntries(
            (projects.data ?? []).map((p) => [p.id, p.color]),
          )}
          onSetProjectColor={(id, color) =>
            mutations.saveProject.mutate({ id, color })
          }
          onProjectToTask={(id) => {
            mutations.toTask.mutate(id);
            setParam("focus", null);
          }}
        />
      );
    }
    if (viewName === "upcoming" && !query) {
      const result = view.data;
      const byDay = Object.fromEntries(
        result.groups.map((g) => [g.date ?? g.key, g.items]),
      );
      const weekDays = Object.fromEntries(
        (week.data?.days ?? []).map((d) => [d.date, d]),
      );
      const timeZone = week.data?.timeZone ?? "UTC";
      const weekNotice = week.isError ? (
        <Notice tone="warning">{t("week.calendarError")}</Notice>
      ) : (
        (week.data?.errors ?? []).map((e) => (
          <Notice key={e.account} tone="warning">
            {t("calendars.accountError", {
              account: e.account,
              message: e.message,
            })}
          </Notice>
        ))
      );
      if (next7Layout === "week") {
        if (week.isLoading) {
          return loading;
        }
        return (
          <div className="flex flex-col gap-2">
            {weekNotice}
            {week.data ? (
              <div className="overflow-x-auto">
                <WeekView
                  days={week.data.days}
                  today={week.data.today}
                  timeZone={timeZone}
                  tasksByDay={byDay}
                  selectedTaskId={selectedTaskId}
                  onSelect={selectTask}
                  onMoveToDay={(id, date) =>
                    mutations.update.mutate({ id, set: { do_on: date } })
                  }
                />
              </div>
            ) : null}
          </div>
        );
      }
      if (next7Layout === "projects") {
        // The week's tasks by project, in day order.
        const projectsMap = new Map<
          string,
          {
            key: string;
            title: string;
            items: (typeof result.groups)[number]["items"];
          }
        >();
        for (const g of result.groups) {
          for (const item of g.items) {
            const key = item.project.id;
            const title = item.project.isInbox
              ? t("nav.inbox")
              : item.project.name;
            const entry = projectsMap.get(key) ?? { key, title, items: [] };
            entry.items.push(item);
            projectsMap.set(key, entry);
          }
        }
        // Inbox first, then projects by name.
        const inboxId = projects.data?.find((p) => p.isInbox)?.id;
        const groups = [...projectsMap.values()].sort(
          (a, b) =>
            Number(b.key === inboxId) - Number(a.key === inboxId) ||
            a.title.localeCompare(b.title),
        );
        if (!groups.length) {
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
            result={{ ...result, groups }}
            selectedTaskId={selectedTaskId}
            showProject={false}
            onSelect={selectTask}
            onToggleDone={toggleDone}
          />
        );
      }
      return (
        <div className="flex flex-col gap-2">
          {weekNotice}
          <TaskListView
            result={result}
            selectedTaskId={selectedTaskId}
            showProject
            onSelect={selectTask}
            onToggleDone={toggleDone}
            showEmptyDays={!!week.data}
            dayHeader={(date, items) =>
              weekDays[date] ? (
                <DayLoad
                  day={weekDays[date]}
                  items={items}
                  timeZone={timeZone}
                />
              ) : null
            }
          />
        </div>
      );
    }
    if (view.data.total === 0 && viewName === "inbox") {
      return (
        <PageEmptyState
          icon={CheckCheck}
          title={t("inbox.clearTitle")}
          description={t("inbox.clearDescription")}
        />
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
      <div className="flex flex-col gap-2">
        {viewName === "inbox" ? (
          <p className="px-2 text-body-small-default text-[var(--content-tertiary)]">
            {t("inbox.explain")}
          </p>
        ) : null}
        <TaskListView
          result={view.data}
          selectedTaskId={selectedTaskId}
          showProject
          onSelect={selectTask}
          onToggleDone={toggleDone}
        />
      </div>
    );
  };

  const searchBox = (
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
  );

  const showQuickAdd =
    !query &&
    (section === "today" || section === "next7" || section === "inbox");

  const sectionPanel = (
    <div className="flex h-full min-h-0 w-full min-w-0 gap-6 p-3 md:p-4">
      {!isMobile ? (
        <aside className="w-48 shrink-0 overflow-y-auto">
          <TasksSidebar
            section={query ? null : section}
            onNavigate={(next) => void navigate(routes.tasks.view(next))}
            onExport={() => void exportTasks()}
            exporting={exporting}
          />
        </aside>
      ) : null}
      {/* A size container: the Today calendar column follows this pane's own
          width, which the detail drawer narrows, not the window's. */}
      <main className="@container flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto max-md:[--tasks-indent:14px]">
        {isMobile ? (
          <TasksMobileNav
            section={query ? null : section}
            onNavigate={(next) => void navigate(routes.tasks.view(next))}
          />
        ) : null}
        {viewName === null && section === "boards" ? (
          // Boards: which board on top, then its title, then the view
          // settings (grouping and quick filters), Notion-style.
          <header className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                aria-label={t("boards.select")}
                options={boardOptions}
                value={boardTab}
                onChange={(value) =>
                  setParam("board", value === "all" ? null : value)
                }
                className="w-full md:w-56"
              />
              <div className="w-full md:ml-auto md:w-56">{searchBox}</div>
            </div>
            <h1 className="text-title-small text-[var(--content-default)]">
              {boardName}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <SegmentControl
                className="w-full md:w-56"
                ariaLabel={t("boards.groupBy")}
                items={[
                  { value: "priority", label: t("boards.byPriority") },
                  { value: "status", label: t("boards.byStatus") },
                ]}
                value={boardGroup}
                onChange={(next) =>
                  setParam("group", next === "priority" ? null : next)
                }
              />
              <div
                role="group"
                aria-label={t("boards.filters")}
                className="flex flex-wrap items-center gap-2"
              >
                {BOARD_WINDOWS.map((w) => (
                  <FilterChip
                    key={w}
                    selected={boardWindow === w}
                    onClick={() =>
                      setParam("window", boardWindow === w ? null : w)
                    }
                  >
                    {t(BOARD_WINDOW_KEYS[w])}
                  </FilterChip>
                ))}
              </div>
            </div>
          </header>
        ) : (
          <header className="flex flex-wrap items-center gap-3">
            <h1 className="text-title-small text-[var(--content-default)]">
              {title}
            </h1>
            {section === "next7" && !query ? (
              <SegmentControl
                className="w-full md:w-64"
                ariaLabel={t("week.layout")}
                items={[
                  { value: "days", label: t("week.days") },
                  { value: "week", label: t("week.week") },
                  { value: "projects", label: t("week.projects") },
                ]}
                value={next7Layout}
                onChange={(next) =>
                  setParam("layout", next === "days" ? null : next)
                }
              />
            ) : null}
            <div className="w-full md:ml-auto md:w-56">{searchBox}</div>
          </header>
        )}
        {showQuickAdd ? (
          <QuickAdd onAdd={quickAdd} placeholder={t("quickAdd.placeholder")} />
        ) : null}
        {showCalendar ? (
          <div className="flex min-h-0 flex-col gap-6 @3xl:flex-row @3xl:items-start">
            <div className="min-w-0 flex-1">{renderBody()}</div>
            <aside className="w-full shrink-0 @3xl:w-72">
              <CalendarDayView
                day={calendar.data}
                isLoading={calendar.isLoading}
                isError={calendar.isError}
              />
            </aside>
          </div>
        ) : (
          renderBody()
        )}
      </main>
    </div>
  );

  const detailPanel = selectedTaskId ? (
    <TaskDetailPanel
      detail={detail.data}
      isLoading={detail.isLoading}
      projects={projects.data ?? []}
      mutations={mutations}
      onClose={() => selectTask(null)}
      onSelectTask={selectTask}
      onOpenConversation={(id) => void navigate(routes.conversation(id))}
    />
  ) : null;

  // Priority labels on rows, board cards and the card edit through this.
  const priorityEdit = {
    levels: priorities.data ?? [],
    setPriority: (taskId: string, key: string | null) =>
      mutations.update.mutate({ id: taskId, set: { priority: key } }),
  };
  const cancelConfirm = (
    <ConfirmDialog
      open={cancelWithSubtasks !== null}
      title={t("actions.cancelAllTitle", {
        title: cancelWithSubtasks?.task.title ?? "",
      })}
      message={t("actions.cancelAllBody", {
        count: cancelWithSubtasks?.progress
          ? cancelWithSubtasks.progress.total - cancelWithSubtasks.progress.done
          : 0,
      })}
      confirmLabel={t("actions.cancelAllConfirm")}
      destructive
      onCancel={() => setCancelWithSubtasks(null)}
      onConfirm={() => {
        if (cancelWithSubtasks) {
          cancelTask(cancelWithSubtasks, true);
        }
        setCancelWithSubtasks(null);
      }}
    />
  );
  if (detailPanel && isMobile) {
    // The card covers the whole screen; its subtask rows keep their "…"
    // menu, so the actions and the cancel confirmation come along.
    return (
      <PriorityEditContext.Provider value={priorityEdit}>
        <TaskActionsProvider actions={rowActions}>
          <MobileDetailOverlay>{detailPanel}</MobileDetailOverlay>
          {cancelConfirm}
        </TaskActionsProvider>
      </PriorityEditContext.Provider>
    );
  }
  return (
    <PriorityEditContext.Provider value={priorityEdit}>
      <TaskActionsProvider actions={rowActions}>
        <div ref={pageRef} className="flex h-full min-h-0 min-w-0 flex-1">
          {!detailPanel ? (
            sectionPanel
          ) : roomForSplit ? (
            // Wide: the list stays on the left, the task card docks on the right.
            <DetailDrawer
              storageKey="tasksDetailDrawerWidth"
              detailKey={selectedTaskId ?? undefined}
              section={sectionPanel}
              detail={<div className="h-full py-4 pr-4">{detailPanel}</div>}
            />
          ) : (
            // Narrow (e.g. a half-screen window): the card alone, full width.
            <div className="flex min-h-0 min-w-0 flex-1 p-4">
              <div className="mx-auto h-full w-full max-w-2xl">
                {detailPanel}
              </div>
            </div>
          )}
        </div>
        {cancelConfirm}
      </TaskActionsProvider>
    </PriorityEditContext.Provider>
  );
}

/**
 * Below this page width the task card replaces the list instead of docking
 * beside it: the Tasks rail (12rem), a usable list (~22rem) and the card's
 * 400px minimum no longer fit side by side.
 */
const SPLIT_MIN_WIDTH = 960;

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
