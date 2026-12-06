import {
  ExternalLink,
  FolderInput,
  Layers,
  Mail,
  MessageSquare,
  Trash2,
  X,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { useTranslation } from "@/i18n";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Input,
  Select,
  Textarea,
  Toggle,
  cn,
} from "@mycadet/design-library";
import { Skeleton } from "@mycadet/design-library/components/skeleton";
import { toast } from "@mycadet/design-library/components/toast";

import { DateField } from "@/domains/tasks/components/date-field";
import type { TaskMutations } from "@/domains/tasks/hooks/use-tasks";
import type {
  MissingField,
  PriorityLevel,
  Project,
  TaskDetail,
  TaskLink,
} from "@/domains/tasks/types";

const MISSING_LABEL_KEYS = {
  title: "missing.title",
  project: "missing.project",
  duration: "missing.duration",
  deadline: "missing.deadline",
  priority: "missing.priority",
} as const;
import { formatDuration, parseDuration } from "@/domains/tasks/utils/duration";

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

function isEditableStatus(
  value: string,
): value is (typeof EDITABLE_STATUSES)[number] {
  return EDITABLE_STATUSES.some((status) => status === value);
}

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
  priorities: PriorityLevel[];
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
  if (link.url) {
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

/** Wraps a field the Inbox checks, so it can be marked and focused. */
function Checked({
  field,
  missing,
  children,
}: {
  field: MissingField;
  missing: ReadonlySet<MissingField>;
  children: React.ReactNode;
}) {
  return (
    <div
      data-field={field}
      className={cn(missing.has(field) && MISSING_FIELD_CLASS)}
    >
      {children}
    </div>
  );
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
  priorities,
  mutations,
  onClose,
  onSelectTask,
  onOpenConversation,
}: TaskDetailPanelProps) {
  const { t, i18n } = useTranslation("tasks");
  const [newSubtask, setNewSubtask] = useState("");
  const [customRule, setCustomRule] = useState<string | null>(null);
  const [confirmCloseAll, setConfirmCloseAll] = useState(false);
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
          {detail.parentChain.length ? (
            <div className="flex flex-wrap gap-1 text-body-small-default text-[var(--content-tertiary)]">
              {detail.parentChain.map((p) => (
                <Button
                  key={p.id}
                  variant="link"
                  size="compact"
                  onClick={() => onSelectTask(p.id)}
                >
                  {p.title}
                </Button>
              ))}
            </div>
          ) : null}
          <Input
            fullWidth
            aria-label={t("detail.title")}
            {...title}
            // Reads as the card's heading; the field outline shows on
            // hover and focus only.
            className={cn(
              "h-9 border-transparent bg-transparent px-1 text-title-small text-[var(--content-default)] shadow-none hover:border-[var(--border-subtle)] focus:border-[var(--border-active)]",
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
        <div className="mx-4 mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[var(--app-radius-sm,6px)] border border-dashed border-[#F5A524] px-3 py-2 text-body-small-default text-[var(--content-secondary)]">
          <span>{t("detail.toLeaveInbox")}</span>
          {[...missing].map((field) => (
            <Button
              key={field}
              variant="link"
              className="h-auto px-0 text-body-small-default"
              onClick={() =>
                rootRef.current
                  ?.querySelector<HTMLElement>(
                    `[data-field="${field}"] input, [data-field="${field}"] button`,
                  )
                  ?.focus()
              }
            >
              {t(MISSING_LABEL_KEYS[field])}
            </Button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col gap-4 p-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("detail.doOn")}>
            <DateField
              label={t("detail.doOn")}
              value={task.doOn}
              onChange={(value) => update({ do_on: value })}
            />
          </Field>
          <Checked field="deadline" missing={missing}>
            <Field label={t("detail.dueOn")}>
              <DateField
                label={t("detail.dueOn")}
                value={task.dueOn}
                onChange={(value) => update({ due_on: value })}
              />
            </Field>
          </Checked>
          <Checked field="priority" missing={missing}>
            <Select
              label={t("detail.priority")}
              value={detail.priority?.key ?? null}
              placeholder={t("detail.noPriority")}
              options={[
                {
                  value: null,
                  // No own priority: say which one it takes from its parent.
                  label: detail.inheritedPriority
                    ? t("detail.priorityFromParent", {
                        name: detail.inheritedPriority.name,
                      })
                    : t("detail.noPriority"),
                },
                ...priorities.map((level) => ({
                  value: level.key,
                  label: level.name,
                })),
              ]}
              onChange={(value) => update({ priority: value })}
              onSelectNone={() => update({ priority: null })}
            />
          </Checked>
          <Checked field="project" missing={missing}>
            <Select
              label={t("detail.project")}
              value={task.projectId}
              options={projects.map((p) => ({
                value: p.id,
                label: p.isInbox ? t("nav.inbox") : p.name,
              }))}
              onChange={(value) => update({ project: value })}
            />
          </Checked>
          <Select
            label={t("detail.status")}
            value={done ? "" : task.status}
            placeholder={t("detail.statusDone")}
            options={[
              { value: "todo", label: t("status.todo") },
              { value: "in_progress", label: t("status.inProgress") },
              { value: "waiting", label: t("status.waiting") },
            ]}
            onChange={(value) => {
              if (isEditableStatus(value)) {
                update({ status: value });
              }
            }}
          />
          <Checked field="duration" missing={missing}>
            <Field label={t("detail.estimate")}>
              <Input
                fullWidth
                aria-label={t("detail.estimate")}
                placeholder={t("detail.durationPlaceholder")}
                errorText={
                  estimateInvalid ? t("detail.durationInvalid") : undefined
                }
                {...estimate}
              />
            </Field>
          </Checked>
        </div>

        <Toggle
          checked={!!task.someday}
          onChange={(next) => update({ someday: next })}
          label={t("detail.someday")}
          helperText={t("detail.somedayHelp")}
        />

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
                recurrence: value === "none" ? null : REPEAT_PRESETS[value],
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
                  { value: "after_completion", label: t("repeat.modeAfter") },
                ]}
                onChange={(value) => update({ recurrence_mode: value })}
              />
            </div>
          ) : null}
        </div>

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
          <Field label={t("detail.history")}>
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
          </Field>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {openSubtasks > 0 && !done ? (
            <Button variant="outlined" onClick={() => setConfirmCloseAll(true)}>
              {t("detail.completeAll")}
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
          open={confirmCloseAll}
          title={t("detail.completeAllTitle", { title: task.title })}
          message={t("detail.completeAllBody", { count: openSubtasks })}
          confirmLabel={t("detail.completeAllConfirm")}
          destructive
          onCancel={() => setConfirmCloseAll(false)}
          onConfirm={() => {
            setConfirmCloseAll(false);
            mutations.complete.mutate({
              ids: [id],
              action: "complete",
              cascade: true,
            });
          }}
        />
      </div>
    </div>
  );
}
