import {
  Ban,
  CalendarDays,
  Check,
  CircleDot,
  ExternalLink,
  Flag,
  FolderInput,
  Layers,
  Lightbulb,
  Mail,
  MessageSquare,
  Plus,
  Repeat,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useTranslation } from "@/i18n";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Input,
  Select,
  Textarea,
  cn,
} from "@mycadet/design-library";
import { Skeleton } from "@mycadet/design-library/components/skeleton";
import { toast } from "@mycadet/design-library/components/toast";

import { DateField } from "@/domains/tasks/components/date-field";
import { PriorityLabel } from "@/domains/tasks/components/priority-label";
import { PropertyChip } from "@/domains/tasks/components/property-chip";
import type { TaskMutations } from "@/domains/tasks/hooks/use-tasks";
import type {
  MissingField,
  Project,
  TaskDetail,
  TaskLink,
  TaskStatus,
} from "@/domains/tasks/types";

const MISSING_LABEL_KEYS = {
  title: "missing.title",
  project: "missing.project",
  duration: "missing.duration",
  deadline: "missing.deadline",
  priority: "missing.priority",
} as const;
import { formatDuration, parseDuration } from "@/domains/tasks/utils/duration";
import { isSafeLinkUrl } from "@/domains/tasks/utils/link-url";

/** Repeat presets offered in the picker; anything else shows as "Custom". */
export const REPEAT_PRESETS = {
  daily: "FREQ=DAILY",
  weekdays: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
  weekly: "FREQ=WEEKLY",
  monthly: "FREQ=MONTHLY",
  yearly: "FREQ=YEARLY",
} as const;
type RepeatPreset = keyof typeof REPEAT_PRESETS | "none" | "custom";

function isPresetKey(key: string): key is keyof typeof REPEAT_PRESETS {
  return Object.hasOwn(REPEAT_PRESETS, key);
}

const EDITABLE_STATUSES = ["todo", "in_progress", "waiting"] as const;
const CLOSED_STATUSES = ["done", "cancelled"] as const;

export function presetOf(rule: string | null | undefined): RepeatPreset {
  if (!rule) {
    return "none";
  }
  const found = Object.keys(REPEAT_PRESETS)
    .filter(isPresetKey)
    .find((key) => REPEAT_PRESETS[key] === rule);
  return found ?? "custom";
}

export interface TaskDetailPanelProps {
  detail: TaskDetail | undefined;
  isLoading: boolean;
  projects: Project[];
  mutations: TaskMutations;
  onClose: () => void;
  onSelectTask: (taskId: string) => void;
  onOpenConversation: (conversationId: string) => void;
}

/**
 * Text that saves when it loses focus, if it changed. Enter saves too (in a
 * multi-line field, Cmd/Ctrl+Enter, so Enter still starts a new line) and
 * leaves the field, so the saved value shows at once; Escape undoes the
 * edit without closing the card.
 */
function useDraft(value: string, onCommit: (next: string) => void) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return {
    value: draft,
    onChange: (event: { target: { value: string } }) =>
      setDraft(event.target.value),
    onBlur: () => {
      if (draft !== value) {
        onCommit(draft);
      }
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const multiLine = event.currentTarget.tagName === "TEXTAREA";
      if (
        event.key === "Enter" &&
        (!multiLine || event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault();
        event.currentTarget.blur();
      } else if (event.key === "Escape" && draft !== value) {
        event.preventDefault();
        setDraft(value);
      }
    },
  };
}

function LinkLine({
  link,
  onOpenConversation,
}: {
  link: TaskLink;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("tasks");
  const label =
    link.title ?? link.url ?? link.externalId ?? t("detail.untitledLink");
  if (link.kind === "conversation" && link.externalId) {
    return (
      <Button
        variant="link"
        leftIcon={<MessageSquare size={14} />}
        onClick={() => onOpenConversation(link.externalId!)}
      >
        {link.title ?? t("detail.openConversation")}
      </Button>
    );
  }
  const icon =
    link.kind === "email" ? <Mail size={14} /> : <ExternalLink size={14} />;
  if (link.url && isSafeLinkUrl(link.url)) {
    return (
      <Button
        variant="link"
        leftIcon={icon}
        onClick={() => window.open(link.url!, "_blank", "noopener,noreferrer")}
      >
        {label}
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-1 text-body-small-default text-[var(--content-secondary)]">
      {icon}
      {label}
    </span>
  );
}

/** Outline on a field the task still lacks to leave the Inbox. */
const MISSING_FIELD_CLASS =
  "rounded-[var(--app-radius-sm,6px)] outline-dashed outline-1 outline-offset-4 outline-[#F5A524]";

const STATUS_KEYS = {
  todo: "status.todo",
  in_progress: "status.inProgress",
  waiting: "status.waiting",
  done: "status.done",
  cancelled: "status.cancelled",
} as const;

const REPEAT_LABEL_KEYS = {
  none: "repeat.none",
  daily: "repeat.daily",
  weekdays: "repeat.weekdays",
  weekly: "repeat.weekly",
  monthly: "repeat.monthly",
  yearly: "repeat.yearly",
  custom: "repeat.custom",
} as const;

/** "2026-12-31" → "Thu 31 Dec" (the year only when it isn't this one). */
function chipDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`);
  const thisYear = new Date().getFullYear() === date.getUTCFullYear();
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(thisYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(date);
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-label-small-default text-[var(--content-tertiary)]">
        {label}
      </span>
      {children}
    </div>
  );
}

export function TaskDetailPanel({
  detail,
  isLoading,
  projects,
  mutations,
  onClose,
  onSelectTask,
  onOpenConversation,
}: TaskDetailPanelProps) {
  const { t, i18n } = useTranslation("tasks");
  const [newSubtask, setNewSubtask] = useState("");
  const [customRule, setCustomRule] = useState<string | null>(null);
  // Closing a task that still has open subtasks asks first.
  const [closeAll, setCloseAll] = useState<"complete" | "cancel" | null>(null);
  // Unset properties stay folded behind "More" (the ones the Inbox still
  // needs always show).
  const [showAllProps, setShowAllProps] = useState(false);
  const task = detail?.task;
  const rootRef = useRef<HTMLDivElement>(null);
  const missing: ReadonlySet<MissingField> = new Set(detail?.missing ?? []);
  const id = task?.id ?? "";
  const update = (
    set: Parameters<TaskMutations["update"]["mutate"]>[0]["set"],
  ) => mutations.update.mutate({ id, set });

  const title = useDraft(
    task?.title ?? "",
    (next) => next.trim() && update({ title: next.trim() }),
  );
  // The title field grows with its text (rows follow the wrapped length).
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const growTitle = useCallback((el: HTMLTextAreaElement | null) => {
    titleRef.current = el;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, []);
  useLayoutEffect(() => {
    growTitle(titleRef.current);
  }, [title.value, growTitle]);
  const notes = useDraft(task?.notes ?? "", (next) =>
    update({ notes: next.trim() || null }),
  );
  const seriesNotes = useDraft(detail?.series?.row.notes ?? "", (next) =>
    mutations.update.mutate({
      id,
      set: { notes: next.trim() || null },
      notesScope: "series",
    }),
  );
  // Duration is typed as HH:MM and stored in minutes. Text that is not a
  // duration is kept in the field with an error instead of being saved.
  const estimate = useDraft(
    task?.estimateMinutes ? formatDuration(task.estimateMinutes) : "",
    (next) => {
      const minutes = parseDuration(next);
      if (minutes !== undefined) {
        update({ estimate_minutes: minutes });
      }
    },
  );
  const estimateInvalid = parseDuration(estimate.value) === undefined;

  if (isLoading || !detail || !task) {
    return (
      <div className="flex flex-col gap-3 p-4">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  const done = task.status === "done" || task.status === "cancelled";
  const openSubtasks = detail.subtree.filter(
    (d) => d.task.status !== "done" && d.task.status !== "cancelled",
  ).length;
  const series = detail.series;
  const repeatActive = series && series.row.endedAt === null;
  const preset = repeatActive ? presetOf(series.row.rule) : "none";
  const fmtDateTime = (ms: number) =>
    new Intl.DateTimeFormat(i18n.language, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(ms);

  // Which property labels show: the set ones, the ones the Inbox still
  // needs, or all of them after "More".
  const shown = [
    !!detail.priority || !!detail.inheritedPriority || missing.has("priority"),
    !!task.doOn,
    !!task.dueOn || missing.has("deadline"),
    !!task.estimateMinutes || missing.has("duration"),
    !detail.project.isInbox || missing.has("project"),
    // The status always shows, To do included (asked 2026-12-18).
    true,
    !!repeatActive || customRule !== null,
    !!task.someday,
  ];
  const hiddenProps = shown.filter((on) => !on).length;
  const show = (isSet: boolean) => isSet || showAllProps;

  // Status menu: open statuses update the task; Done and Cancelled close
  // it (asking first when subtasks are still open); an open status on a
  // closed task reopens it.
  const closeTask = (action: "complete" | "cancel") =>
    openSubtasks > 0
      ? setCloseAll(action)
      : mutations.complete.mutate({ ids: [id], action });
  const setStatus = (value: TaskStatus) => {
    if (value === task.status) {
      return;
    }
    if (value === "done" || value === "cancelled") {
      closeTask(value === "done" ? "complete" : "cancel");
      return;
    }
    if (done) {
      mutations.complete.mutate(
        { ids: [id], action: "reopen" },
        {
          onSuccess: () => {
            if (value !== "todo") {
              update({ status: value });
            }
          },
        },
      );
      return;
    }
    update({ status: value });
  };

  const remove = () => {
    mutations.remove.mutate(id, {
      onSuccess: () => {
        onClose();
        toast.info(t("detail.deleted", { title: task.title }), {
          action: {
            label: t("detail.undo"),
            onClick: () => mutations.restore.mutate(id),
          },
        });
      },
    });
  };

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={task.title}
      className="flex h-full flex-col overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-lift)] shadow-sm"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          onClose();
        }
      }}
    >
      <div className="sticky top-0 z-10 flex items-start gap-3 rounded-t-xl border-b border-[var(--border-subtle)] bg-[var(--surface-lift)] px-4 pb-3 pt-4">
        {openSubtasks > 0 && !done ? (
          /* No tick box on a summary task with open subtasks: closing it
             goes through "Complete with its subtasks" and a confirmation. */
          <Layers
            size={18}
            aria-label={t("row.summary")}
            className="mt-2 shrink-0 text-[var(--content-tertiary)]"
          />
        ) : (
          <span className="flex h-9 shrink-0 items-center">
            <Checkbox
              checked={done}
              aria-label={done ? t("row.markOpen") : t("row.markDone")}
              onCheckedChange={(value) =>
                mutations.complete.mutate({
                  ids: [id],
                  action: value === true ? "complete" : "reopen",
                })
              }
            />
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {/* Where it lives: project › parent tasks. */}
          {detail.parentChain.length ||
          !detail.project.isInbox ||
          task.number != null ? (
            <div className="flex flex-wrap items-center gap-1 text-body-small-default text-[var(--content-tertiary)]">
              {!detail.project.isInbox ? (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="inline-block size-2 rounded-full"
                    style={{
                      background:
                        detail.project.color ?? "var(--content-tertiary)",
                    }}
                  />
                  {detail.project.name}
                </span>
              ) : null}
              {detail.parentChain.map((p, i) => (
                <span key={p.id} className="inline-flex items-center gap-1">
                  {i > 0 || !detail.project.isInbox ? (
                    <span aria-hidden>›</span>
                  ) : null}
                  <Button
                    variant="link"
                    size="compact"
                    className="h-auto px-0 text-body-small-default"
                    onClick={() => onSelectTask(p.id)}
                  >
                    {p.title}
                  </Button>
                </span>
              ))}
              {/* The card number, to quote when talking to the assistant. */}
              {task.number != null ? (
                <span
                  data-card-number
                  className="ml-auto select-all tabular-nums opacity-70"
                >
                  #{task.number}
                </span>
              ) : null}
            </div>
          ) : null}
          <Textarea
            fullWidth
            rows={1}
            ref={growTitle}
            aria-label={t("detail.title")}
            {...title}
            // One line of text, wrapped to as many rows as it needs so a
            // long title shows whole on a phone: Enter saves instead of
            // breaking the line, and a pasted line break becomes a space.
            onChange={(event) =>
              title.onChange({
                target: { value: event.target.value.replace(/\s*\n\s*/g, " ") },
              })
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
                return;
              }
              title.onKeyDown(event);
            }}
            // Reads as the card's heading; the field outline shows on
            // hover and focus only.
            className={cn(
              "min-h-9 resize-none overflow-hidden border-transparent bg-transparent px-1 py-1 text-title-small text-[var(--content-default)] shadow-none hover:border-[var(--border-subtle)] focus:border-[var(--border-active)]",
              done && "text-[var(--content-tertiary)] line-through",
            )}
          />
          {task.createdBy === "assistant" ? (
            <span className="text-body-small-default text-[var(--content-tertiary)]">
              {t("detail.addedByCadet")}
            </span>
          ) : null}
        </div>
        <Button
          variant="outlined"
          iconOnly={<X />}
          aria-label={t("detail.close")}
          title={t("detail.close")}
          onClick={onClose}
          className="shrink-0"
        />
      </div>

      {missing.size > 0 ? (
        <div className="mx-4 mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[var(--app-radius-sm,6px)] border border-dashed border-[#F5A524] px-3 py-2 text-body-small-default text-[var(--content-secondary)]">
          <span>{t("detail.toLeaveInbox")}</span>
          {[...missing].map((field) => (
            <Button
              key={field}
              variant="link"
              className="h-auto px-0 text-body-small-default"
              onClick={() => {
                // Open that property's editor.
                const el = rootRef.current?.querySelector(
                  `[data-field="${field}"]`,
                );
                const target =
                  el instanceof HTMLButtonElement
                    ? el
                    : el?.querySelector("button");
                target?.click();
              }}
            >
              {t(MISSING_LABEL_KEYS[field])}
            </Button>
          ))}
        </div>
      ) : null}

      {/* The task's properties as labels under its title; each opens its
          editor. Empty ones are greyed, missing ones outlined in amber. */}
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
        {show(
          !!detail.priority ||
            !!detail.inheritedPriority ||
            missing.has("priority"),
        ) ? (
          <span
            data-field="priority"
            className={cn(missing.has("priority") && MISSING_FIELD_CLASS)}
          >
            <PriorityLabel
              taskId={task.id}
              showEmpty
              alwaysShowClear
              priority={
                detail.priority
                  ? { ...detail.priority, inherited: false }
                  : detail.inheritedPriority
                    ? { ...detail.inheritedPriority, inherited: true }
                    : null
              }
            />
          </span>
        ) : null}
        {show(!!task.doOn) ? (
          <PropertyChip
            icon={<CalendarDays size={13} />}
            text={task.doOn ? chipDate(task.doOn) : t("detail.doOn")}
            label={`${t("detail.doOn")}: ${task.doOn ? chipDate(task.doOn) : t("detail.noDate")}`}
            empty={!task.doOn}
          >
            {() => (
              <Field label={t("detail.doOn")}>
                <DateField
                  label={t("detail.doOn")}
                  value={task.doOn}
                  onChange={(value) => update({ do_on: value })}
                />
              </Field>
            )}
          </PropertyChip>
        ) : null}
        {show(!!task.dueOn || missing.has("deadline")) ? (
          <PropertyChip
            field="deadline"
            icon={<Flag size={13} />}
            text={task.dueOn ? chipDate(task.dueOn) : t("detail.dueOn")}
            label={`${t("detail.dueOn")}: ${task.dueOn ? chipDate(task.dueOn) : t("detail.noDate")}`}
            empty={!task.dueOn}
            missing={missing.has("deadline")}
          >
            {() => (
              <Field label={t("detail.dueOn")}>
                <DateField
                  label={t("detail.dueOn")}
                  value={task.dueOn}
                  onChange={(value) => update({ due_on: value })}
                />
              </Field>
            )}
          </PropertyChip>
        ) : null}
        {show(!!task.estimateMinutes || missing.has("duration")) ? (
          <PropertyChip
            field="duration"
            icon={<Timer size={13} />}
            text={
              task.estimateMinutes
                ? formatDuration(task.estimateMinutes)
                : t("detail.estimate")
            }
            label={`${t("detail.estimate")}: ${task.estimateMinutes ? formatDuration(task.estimateMinutes) : "—"}`}
            empty={!task.estimateMinutes}
            missing={missing.has("duration")}
            contentClassName="w-56"
          >
            {() => (
              <Field label={t("detail.estimate")}>
                <Input
                  fullWidth
                  autoFocus
                  aria-label={t("detail.estimate")}
                  placeholder={t("detail.durationPlaceholder")}
                  errorText={
                    estimateInvalid ? t("detail.durationInvalid") : undefined
                  }
                  {...estimate}
                />
              </Field>
            )}
          </PropertyChip>
        ) : null}
        {show(!detail.project.isInbox || missing.has("project")) ? (
          <PropertyChip
            field="project"
            icon={
              <span
                className="inline-block size-2.5 rounded-full"
                style={{
                  background:
                    (!detail.project.isInbox && detail.project.color) ||
                    "var(--content-tertiary)",
                }}
              />
            }
            text={
              detail.project.isInbox ? t("project.none") : detail.project.name
            }
            label={`${t("detail.project")}: ${detail.project.isInbox ? t("project.none") : detail.project.name}`}
            empty={!!detail.project.isInbox}
            missing={missing.has("project")}
            contentClassName="w-56 p-1"
          >
            {(close) => (
              <div
                role="menu"
                className="flex max-h-72 flex-col overflow-y-auto"
              >
                {projects.map((p) => (
                  <Button
                    key={p.id}
                    role="menuitemradio"
                    aria-checked={p.id === task.projectId}
                    variant="ghost"
                    className="justify-start gap-2"
                    onClick={() => {
                      update({ project: p.id });
                      close();
                    }}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "inline-block size-2.5 rounded-full",
                        (p.isInbox || !p.color) &&
                          "border border-dashed border-[var(--content-tertiary)]",
                      )}
                      style={
                        !p.isInbox && p.color
                          ? { background: p.color }
                          : undefined
                      }
                    />
                    <span className="flex-1 text-left">
                      {p.isInbox ? t("project.none") : p.name}
                    </span>
                    {p.id === task.projectId ? (
                      <Check size={14} aria-hidden />
                    ) : null}
                  </Button>
                ))}
              </div>
            )}
          </PropertyChip>
        ) : null}
        {show(true) ? (
          <PropertyChip
            icon={
              task.status === "cancelled" ? (
                <Ban size={13} />
              ) : (
                <CircleDot size={13} />
              )
            }
            text={t(STATUS_KEYS[task.status])}
            label={`${t("detail.status")}: ${t(STATUS_KEYS[task.status])}`}
            contentClassName="w-44 p-1"
          >
            {(close) => (
              <div role="menu" className="flex flex-col">
                {[...EDITABLE_STATUSES, ...CLOSED_STATUSES].map((value) => (
                  <Button
                    key={value}
                    role="menuitemradio"
                    aria-checked={task.status === value}
                    variant="ghost"
                    className={cn(
                      "justify-start",
                      value === "done" &&
                        "mt-1 border-t border-[var(--border-subtle)]",
                    )}
                    onClick={() => {
                      setStatus(value);
                      close();
                    }}
                  >
                    <span className="flex-1 text-left">
                      {t(STATUS_KEYS[value])}
                    </span>
                    {task.status === value ? (
                      <Check size={14} aria-hidden />
                    ) : null}
                  </Button>
                ))}
              </div>
            )}
          </PropertyChip>
        ) : null}
        {show(!!repeatActive || customRule !== null) ? (
          <PropertyChip
            icon={<Repeat size={13} />}
            text={t(
              customRule !== null || preset === "custom"
                ? "repeat.custom"
                : REPEAT_LABEL_KEYS[preset],
            )}
            label={`${t("detail.repeat")}: ${t(customRule !== null || preset === "custom" ? "repeat.custom" : REPEAT_LABEL_KEYS[preset])}`}
            empty={!repeatActive}
            contentClassName="w-80"
          >
            {() => (
              <div className="flex flex-col gap-2">
                <Select
                  label={t("detail.repeat")}
                  value={customRule !== null ? "custom" : preset}
                  options={[
                    { value: "none", label: t("repeat.none") },
                    { value: "daily", label: t("repeat.daily") },
                    { value: "weekdays", label: t("repeat.weekdays") },
                    { value: "weekly", label: t("repeat.weekly") },
                    { value: "monthly", label: t("repeat.monthly") },
                    { value: "yearly", label: t("repeat.yearly") },
                    { value: "custom", label: t("repeat.custom") },
                  ]}
                  onChange={(value: RepeatPreset) => {
                    if (value === "custom") {
                      setCustomRule(
                        repeatActive ? series.row.rule : "FREQ=WEEKLY;BYDAY=MO",
                      );
                      return;
                    }
                    setCustomRule(null);
                    update({
                      recurrence:
                        value === "none" ? null : REPEAT_PRESETS[value],
                    });
                  }}
                />
                {customRule !== null || preset === "custom" ? (
                  <Input
                    fullWidth
                    aria-label={t("detail.rule")}
                    helperText={t("detail.ruleHelp")}
                    value={customRule ?? series?.row.rule ?? ""}
                    onChange={(event) => setCustomRule(event.target.value)}
                    onBlur={() => {
                      if (customRule && customRule !== series?.row.rule) {
                        update({ recurrence: customRule });
                      }
                      setCustomRule(null);
                    }}
                  />
                ) : null}
                {repeatActive ? (
                  <div className="flex gap-2">
                    <Button
                      variant="outlined"
                      size="compact"
                      onClick={() =>
                        mutations.complete.mutate({
                          ids: [id],
                          action: "skip_occurrence",
                        })
                      }
                    >
                      {t("detail.skip")}
                    </Button>
                    <Select
                      size="compact"
                      fullWidth={false}
                      aria-label={t("detail.repeatMode")}
                      value={
                        series.row.mode === "after_completion"
                          ? "after_completion"
                          : "schedule"
                      }
                      options={[
                        { value: "schedule", label: t("repeat.modeSchedule") },
                        {
                          value: "after_completion",
                          label: t("repeat.modeAfter"),
                        },
                      ]}
                      onChange={(value) => update({ recurrence_mode: value })}
                    />
                  </div>
                ) : null}
              </div>
            )}
          </PropertyChip>
        ) : null}
        {show(!!task.someday) ? (
          <Button
            variant="ghost"
            aria-pressed={!!task.someday}
            title={t("detail.somedayHelp")}
            onClick={() => update({ someday: !task.someday })}
            className={cn(
              "h-7 gap-1.5 rounded-full border px-2.5 text-body-small-default font-normal",
              task.someday
                ? "border-[var(--border-subtle)] bg-[var(--tag-bg-neutral)] text-[var(--content-secondary)]"
                : "border-dashed border-[var(--border-default)] text-[var(--content-tertiary)]",
            )}
          >
            <Lightbulb size={13} aria-hidden />
            {t("detail.someday")}
          </Button>
        ) : null}
        {hiddenProps > 0 || showAllProps ? (
          <Button
            variant="ghost"
            aria-expanded={showAllProps}
            onClick={() => setShowAllProps((v) => !v)}
            className="h-7 gap-1 rounded-full px-2 text-body-small-default font-normal text-[var(--content-tertiary)]"
          >
            {showAllProps ? (
              t("detail.fewer")
            ) : (
              <>
                <Plus size={13} aria-hidden />
                {t("detail.more")}
              </>
            )}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 p-4">
        {repeatActive ? (
          <Field label={t("detail.keptNotes")}>
            <Textarea
              fullWidth
              aria-label={t("detail.keptNotes")}
              placeholder={t("detail.keptNotesHelp")}
              {...seriesNotes}
            />
          </Field>
        ) : null}
        <Field
          label={repeatActive ? t("detail.thisTimeNotes") : t("detail.notes")}
        >
          <Textarea fullWidth aria-label={t("detail.notes")} {...notes} />
        </Field>

        {series && series.links.length + detail.links.length > 0 ? (
          <Field label={t("detail.links")}>
            {series.links.map((link) => (
              <LinkLine
                key={link.id}
                link={link}
                onOpenConversation={onOpenConversation}
              />
            ))}
            {detail.links.map((link) => (
              <LinkLine
                key={link.id}
                link={link}
                onOpenConversation={onOpenConversation}
              />
            ))}
          </Field>
        ) : !series && detail.links.length ? (
          <Field label={t("detail.links")}>
            {detail.links.map((link) => (
              <LinkLine
                key={link.id}
                link={link}
                onOpenConversation={onOpenConversation}
              />
            ))}
          </Field>
        ) : null}

        {task.originConversationId ? (
          <Button
            variant="link"
            leftIcon={<MessageSquare size={14} />}
            onClick={() => onOpenConversation(task.originConversationId!)}
          >
            {t("detail.originConversation")}
          </Button>
        ) : null}

        <Field label={t("detail.subtasks")}>
          {detail.subtree.map(({ task: sub, depth }) => (
            <div
              key={sub.id}
              className="flex items-center gap-2"
              style={{ paddingLeft: `${(depth - 1) * 16}px` }}
            >
              <Checkbox
                checked={sub.status === "done"}
                aria-label={
                  sub.status === "done" ? t("row.markOpen") : t("row.markDone")
                }
                onCheckedChange={(value) =>
                  mutations.complete.mutate({
                    ids: [sub.id],
                    action: value === true ? "complete" : "reopen",
                  })
                }
              />
              <Button
                variant="link"
                onClick={() => onSelectTask(sub.id)}
                className={cn(
                  "text-left text-body-small-default no-underline",
                  sub.status === "done" &&
                    "text-[var(--content-tertiary)] line-through",
                )}
              >
                {sub.title}
              </Button>
            </div>
          ))}
          <Input
            fullWidth
            value={newSubtask}
            placeholder={t("detail.addSubtask")}
            aria-label={t("detail.addSubtask")}
            onChange={(event) => setNewSubtask(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && newSubtask.trim()) {
                mutations.create.mutate({
                  tasks: [{ title: newSubtask.trim() }],
                  parent_id: id,
                });
                setNewSubtask("");
              }
            }}
          />
        </Field>

        {detail.previousSessions.length ? (
          <Field label={t("detail.previousTimes")}>
            {detail.previousSessions.map((session) => (
              <div key={session.task.id} className="flex flex-col">
                <span className="text-body-small-default text-[var(--content-secondary)]">
                  {session.task.completedAt
                    ? fmtDateTime(session.task.completedAt)
                    : session.task.occurrenceOn}
                  {session.task.status === "cancelled"
                    ? ` · ${t("status.cancelled")}`
                    : ""}
                </span>
                <span className="whitespace-pre-wrap text-body-small-default text-[var(--content-tertiary)]">
                  {session.task.notes ?? t("detail.noNotes")}
                </span>
              </div>
            ))}
          </Field>
        ) : null}

        {detail.history.length ? (
          // Folded away: rarely needed.
          <details className="group">
            <summary className="cursor-pointer text-label-small-default text-[var(--content-tertiary)]">
              {t("detail.history")}
            </summary>
            <div className="mt-1 flex flex-col">
              {detail.history.slice(0, 8).map((event) => (
                <span
                  key={event.id}
                  className="text-body-small-default text-[var(--content-tertiary)]"
                >
                  {t("detail.historyLine", {
                    when: fmtDateTime(event.createdAt),
                    what: event.kind,
                    who:
                      event.actor === "assistant"
                        ? t("detail.byCadet")
                        : t("detail.byYou"),
                  })}
                </span>
              ))}
            </div>
          </details>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {openSubtasks > 0 && !done ? (
            <Button variant="outlined" onClick={() => setCloseAll("complete")}>
              {t("detail.completeAll")}
            </Button>
          ) : null}
          {!done ? (
            <Button
              variant="outlined"
              leftIcon={<Ban size={14} />}
              title={t("actions.cancelHelp")}
              onClick={() => closeTask("cancel")}
            >
              {t("actions.cancel")}
            </Button>
          ) : null}
          {!task.parentId && !task.seriesId ? (
            <Button
              variant="outlined"
              leftIcon={<FolderInput size={14} />}
              onClick={() =>
                mutations.toProject.mutate(id, { onSuccess: onClose })
              }
            >
              {t("detail.toProject")}
            </Button>
          ) : null}
          <Button
            variant="danger"
            leftIcon={<Trash2 size={14} />}
            onClick={remove}
          >
            {t("detail.delete")}
          </Button>
        </div>
        <ConfirmDialog
          open={closeAll !== null}
          title={
            closeAll === "cancel"
              ? t("actions.cancelAllTitle", { title: task.title })
              : t("detail.completeAllTitle", { title: task.title })
          }
          message={
            closeAll === "cancel"
              ? t("actions.cancelAllBody", { count: openSubtasks })
              : t("detail.completeAllBody", { count: openSubtasks })
          }
          confirmLabel={
            closeAll === "cancel"
              ? t("actions.cancelAllConfirm")
              : t("detail.completeAllConfirm")
          }
          destructive
          onCancel={() => setCloseAll(null)}
          onConfirm={() => {
            const action = closeAll ?? "complete";
            setCloseAll(null);
            mutations.complete.mutate({ ids: [id], action, cascade: true });
          }}
        />
      </div>
    </div>
  );
}
