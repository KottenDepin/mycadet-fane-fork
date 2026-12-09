/**
 * Default `tasks` user-prompt-submit hook: adds the `<tasks_glance>` block to
 * turns about work and plans (see src/awareness.ts). A failure leaves the
 * turn as it was.
 *
 * Privacy: the glance is the guardian's personal data, so it uses the same
 * gate as personal memory. The guardian and internal flows (scheduled
 * briefings) get it; other people messaging the assistant (a Slack or
 * Telegram contact) never do, even when they ask about plans.
 */

import {
  type HookFunction,
  type UserPromptSubmitContext,
} from "@mycadet/plugin-api";

import { findConversationOrSubagent } from "../../../../daemon/conversation-registry.js";
import { isPersonalMemoryAllowed } from "../../../../daemon/trust-context.js";
import { applyTasksAwareness } from "../src/awareness.js";

function defaultMayShowTasks(conversationId: string): boolean {
  const conversation = findConversationOrSubagent(conversationId);
  return isPersonalMemoryAllowed(conversation?.trustContext);
}

let mayShowTasks = defaultMayShowTasks;

/** Tests stand in for the live conversation's trust context. */
export function setTrustGateForTests(
  gate: ((conversationId: string) => boolean) | null,
): void {
  mayShowTasks = gate ?? defaultMayShowTasks;
}

const userPromptSubmit: HookFunction<
  Pick<
    UserPromptSubmitContext,
    "conversationId" | "latestMessages" | "logger" | "prompt" | "isHiddenPrompt"
  >
> = async (ctx) => {
  try {
    // Hidden prompts (system-made turns) and untrusted actors carry no
    // glance; an empty prompt only strips earlier copies.
    const allowed = !ctx.isHiddenPrompt && mayShowTasks(ctx.conversationId);
    ctx.latestMessages = applyTasksAwareness(
      ctx.latestMessages,
      allowed ? (ctx.prompt ?? "") : "",
    );
  } catch (err) {
    ctx.logger.warn(
      { err, conversationId: ctx.conversationId },
      "Failed to add the tasks glance; leaving the turn unchanged",
    );
  }
};

export default userPromptSubmit;
