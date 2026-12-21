/**
 * Compact text rendering of tasks for tool results. One task per line:
 *
 *   [ ] tsk_01J… #142 Title · Project · ASAP · do Tue 3 Dec · due Fri 6 Dec 17:00 · ~30m · ↻ every week · 2/5 · @errand
 *
 * Dates are always absolute so the model can confirm them to the guardian.
 */

import { dateParts, formatShortDate, localTimeAt } from "./dates.js";
import { describeRrule } from "./rrule.js";
import type { TaskDetail } from "./store.js";
import type { LinkRow, TaskRow } from "./types.js";
import type { TaskSummary, ViewResult } from "./views.js";

const STATUS_MARK: Record<string, string> = {
  todo: "[ ]",
  in_progress: "[~]",
  waiting: "[w]",
  done: "[x]",
  cancelled: "[-]",
};

/** "#142 ", the number the guardian sees on the card (and may quote). */
function cardNumber(t: TaskRow): string {
  return t.number === null ? "" : `#${t.number} `;
}

function shortDate(date: string, today: string): string {
  return formatShortDate(date, dateParts(today).year);
}

function dueText(t: TaskRow, today: string, timeZone?: string): string {
  if (!t.dueOn) {
    return "";
  }
  const time =
    t.dueAt !== null && timeZone ? ` ${localTimeAt(t.dueAt, timeZone)}` : "";
  return `due ${shortDate(t.dueOn, today)}${time}`;
}

export function formatSummaryLine(
  item: TaskSummary,
  today: string,
  opts: { showProject?: boolean; timeZone?: string } = {},
): string {
  const t = item.task;
  if (item.isPreview) {
    return `( ) next: ${t.title} · ${shortDate(item.previewOn!, today)} · ↻ ${item.recurring} (preview of ${t.id}; not a separate task)`;
  }
  const parts = [
    `${STATUS_MARK[t.status] ?? "[?]"} ${t.id} ${cardNumber(t)}${t.title}`,
  ];
  if (opts.showProject !== false) {
    // The hidden container of unfiled tasks is "no project", not a project.
    parts.push(item.project.isInbox ? "no project" : item.project.name);
  }
  if (item.parentTitle && item.depth === 0) {
    parts.push(`in "${item.parentTitle}"`);
  }
  if (item.priority) {
    parts.push(item.priority.name);
  }
  if (t.doOn) {
    parts.push(`do ${shortDate(t.doOn, today)}`);
  }
  const due = dueText(t, today, opts.timeZone);
  if (due) {
    parts.push(item.isOverdue ? `${due} (OVERDUE)` : due);
  }
  if (t.estimateMinutes) {
    parts.push(`~${t.estimateMinutes}m`);
  }
  if (item.recurring) {
    parts.push(`↻ ${item.recurring}`);
  }
  if (item.progress) {
    parts.push(`${item.progress.done}/${item.progress.total} subtasks`);
  }
  if (t.someday) {
    parts.push("someday");
  }
  if (item.mailIds?.length) {
    parts.push(`✉ ${item.mailIds.join(", ")}`);
  } else if (item.hasEmailLink) {
    parts.push("✉");
  }
  for (const l of item.labels) {
    parts.push(`@${l}`);
  }
  if (item.missing.length) {
    parts.push(`missing: ${item.missing.join(", ")}`);
  }
  return `${"  ".repeat(item.depth)}${parts.join(" · ")}`;
}

export function formatView(result: ViewResult, timeZone?: string): string {
  const lines: string[] = [];
  const outline = result.view === "project" || result.view === "outline";
  for (const group of result.groups) {
    if (!group.items.length && result.view !== "today") {
      continue;
    }
    const title = group.date
      ? shortDate(group.date, result.today)
      : group.title;
    lines.push(`${title}${group.items.length ? "" : " — nothing"}`);
    for (const item of group.items) {
      lines.push(
        `  ${formatSummaryLine(item, result.today, { showProject: !outline, timeZone })}`,
      );
    }
  }
  if (!result.total) {
    return `No tasks in ${result.view} (today is ${result.today}).`;
  }
  if (result.truncated) {
    lines.push(
      `+${result.truncated} more; narrow with project, labels or priority, or raise limit.`,
    );
  }
  return `Today is ${result.today}.\n${lines.join("\n")}`;
}

function linkLine(l: LinkRow): string {
  const what = l.title ?? l.url ?? l.externalId ?? l.attachmentId ?? "";
  const where = [l.provider, l.account].filter(Boolean).join(" ");
  const ids = [
    l.externalId && `id ${l.externalId}`,
    l.threadId && `thread ${l.threadId}`,
  ]
    .filter(Boolean)
    .join(", ");
  return `${l.id} ${l.kind}${where ? ` (${where})` : ""}: ${what}${ids ? ` [${ids}]` : ""}`;
}

export function formatDetail(
  detail: TaskDetail,
  today: string,
  timeZone: string,
): string {
  const t = detail.task;
  const lines = [`${STATUS_MARK[t.status]} ${t.id} ${cardNumber(t)}${t.title}`];
  const path = [
    detail.project.isInbox ? "No project" : detail.project.name,
    ...detail.parentChain.map((p) => p.title),
  ].join(" › ");
  lines.push(`Project: ${path}`);
  if (detail.priority) {
    lines.push(`Priority: ${detail.priority.name} (${detail.priority.key})`);
  }
  if (t.doOn) {
    lines.push(`Do: ${shortDate(t.doOn, today)} (${t.doOn})`);
  }
  if (t.dueOn) {
    lines.push(`Due: ${dueText(t, today, timeZone).slice(4)} (${t.dueOn})`);
  }
  if (t.estimateMinutes) {
    lines.push(`Estimate: ${t.estimateMinutes} min`);
  }
  if (detail.labels.length) {
    lines.push(`Labels: ${detail.labels.map((l) => `@${l}`).join(" ")}`);
  }
  if (t.someday) {
    lines.push("Someday: yes (out of scheduling and priority)");
  }
  if (detail.series) {
    const s = detail.series;
    const state = s.row.endedAt
      ? "ended"
      : s.row.pausedAt
        ? "paused"
        : "active";
    lines.push(
      `Repeats: ${describeRrule(s.rule)} (${s.row.mode === "after_completion" ? "after completion" : "fixed schedule"}, ${state}; series ${s.row.id})`,
    );
    lines.push("Kept for every time (series):");
    lines.push(`  Notes: ${s.row.notes ?? "—"}`);
    for (const l of s.links) {
      lines.push(`  Link: ${linkLine(l)}`);
    }
    lines.push("This time:");
    lines.push(`  Notes: ${t.notes ?? "—"}`);
    for (const l of detail.links) {
      lines.push(`  Link: ${linkLine(l)}`);
    }
    if (detail.previousSessions.length) {
      lines.push("Previous times:");
      for (const p of detail.previousSessions) {
        const when = p.task.completedAt
          ? new Date(p.task.completedAt).toISOString().slice(0, 10)
          : p.task.occurrenceOn;
        lines.push(
          `  ${when} ${p.task.status}: ${p.task.notes ?? "(no notes)"}${p.links.length ? ` · ${p.links.length} link(s)` : ""}`,
        );
      }
    }
  } else {
    if (t.notes) {
      lines.push(`Notes: ${t.notes}`);
    }
    for (const l of detail.links) {
      lines.push(`Link: ${linkLine(l)}`);
    }
  }
  if (detail.subtree.length) {
    lines.push("Subtasks:");
    for (const { task, depth } of detail.subtree) {
      lines.push(
        `${"  ".repeat(depth)}${STATUS_MARK[task.status]} ${task.id} ${task.title}`,
      );
    }
  }
  return lines.join("\n");
}
