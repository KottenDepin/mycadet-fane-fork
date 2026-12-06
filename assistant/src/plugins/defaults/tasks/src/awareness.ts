/**
 * Task awareness: when the guardian's latest message is about work and plans,
 * a compact `<tasks_glance>` block (see glance.ts) rides along with it, so the
 * assistant can answer "what should I do now?" or notice a deadline without
 * loading the Tasks skill. Other turns carry nothing (decided 2026-12-01:
 * only when the conversation is about work and plans). The block replaces
 * the previous one each turn and is never written back to the transcript.
 * Switchable with the `awareness` setting.
 */

import type { ContentBlock, Message } from "@mycadet/plugin-api";

import { getTasksDb } from "./db.js";
import {
  formatGlanceBlock,
  GLANCE_TAG,
  isGlanceEmpty,
  tasksGlance,
} from "./glance.js";
import { readSetting, writeSetting } from "./settings.js";
import type { TodoStoreOptions } from "./types.js";
import { todayOf } from "./views.js";

/**
 * Words that make a message about tasks, time or plans, in English and
 * French. Whole words (accents optional), case-insensitive.
 */
const CUES = [
  // English
  "task",
  "tasks",
  "todo",
  "to-do",
  "to do",
  "plan",
  "plans",
  "planning",
  "schedule",
  "deadline",
  "deadlines",
  "due",
  "overdue",
  "urgent",
  "asap",
  "priority",
  "priorities",
  "today",
  "tomorrow",
  "tonight",
  "this week",
  "next week",
  "agenda",
  "remind",
  "reminder",
  "what should i do",
  "what's next",
  "backlog",
  "inbox",
  "project",
  "projects",
  // French
  "tache",
  "taches",
  "a faire",
  "planifier",
  "planning",
  "programme",
  "echeance",
  "echeances",
  "urgence",
  "priorite",
  "priorites",
  "aujourd'hui",
  "aujourd hui",
  "demain",
  "ce soir",
  "cette semaine",
  "semaine prochaine",
  "rappel",
  "rappelle",
  "projet",
  "projets",
  "en retard",
  "je dois",
  "il faut que",
  "que dois-je",
  "quoi faire",
  "prochaine etape",
];

const CUE_PATTERN = new RegExp(
  `(?:^|[^\\p{L}\\p{N}])(?:${CUES.map((c) =>
    c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"),
  ).join("|")})(?=$|[^\\p{L}\\p{N}])`,
  "iu",
);

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’`]/g, "'");
}

/** The message is about tasks, time or plans. */
export function isAboutWorkAndPlans(text: string): boolean {
  return CUE_PATTERN.test(fold(text));
}

export function isAwarenessOn(opts: TodoStoreOptions = {}): boolean {
  return readSetting(opts.db ?? getTasksDb(), "awareness") !== "off";
}

export function setAwareness(on: boolean, opts: TodoStoreOptions = {}): void {
  writeSetting(opts.db ?? getTasksDb(), "awareness", on ? "on" : "off");
}

const BLOCK_START = `<${GLANCE_TAG}>`;

function isGlanceBlock(block: ContentBlock): boolean {
  return block.type === "text" && block.text.startsWith(BLOCK_START);
}

/** Drop every earlier glance block; returns the same array when none. */
function stripGlance(messages: Message[]): Message[] {
  let changed = false;
  const next: Message[] = [];
  for (const message of messages) {
    if (!message.content.some(isGlanceBlock)) {
      next.push(message);
      continue;
    }
    changed = true;
    const content = message.content.filter((b) => !isGlanceBlock(b));
    if (content.length) {
      next.push({ ...message, content });
    }
  }
  return changed ? next : messages;
}

/**
 * Replace any earlier glance with a fresh one on the latest user message
 * when the guardian's `prompt` (the text they typed this turn) is about work
 * and plans; otherwise only strip.
 */
export function applyTasksAwareness(
  messages: Message[],
  prompt: string,
  opts: TodoStoreOptions = {},
): Message[] {
  const stripped = stripGlance(messages);
  let userIndex = -1;
  for (let i = stripped.length - 1; i >= 0; i--) {
    if (stripped[i]?.role === "user") {
      userIndex = i;
      break;
    }
  }
  const user = stripped[userIndex];
  if (!user || !isAboutWorkAndPlans(prompt) || !isAwarenessOn(opts)) {
    return stripped;
  }
  const glance = tasksGlance(opts);
  if (isGlanceEmpty(glance)) {
    return stripped;
  }
  const text = formatGlanceBlock(glance, todayOf(opts).timeZone);
  return [
    ...stripped.slice(0, userIndex),
    { ...user, content: [...user.content, { type: "text" as const, text }] },
    ...stripped.slice(userIndex + 1),
  ];
}
