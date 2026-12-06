/**
 * Default `tasks` user-prompt-submit hook: adds the `<tasks_glance>` block to
 * turns about work and plans (see src/awareness.ts). A failure leaves the
 * turn as it was.
 */

import {
  type HookFunction,
  type UserPromptSubmitContext,
} from "@mycadet/plugin-api";

import { applyTasksAwareness } from "../src/awareness.js";

const userPromptSubmit: HookFunction<
  Pick<
    UserPromptSubmitContext,
    "conversationId" | "latestMessages" | "logger" | "prompt" | "isHiddenPrompt"
  >
> = async (ctx) => {
  try {
    // Hidden prompts (system-made turns) carry no glance.
    ctx.latestMessages = applyTasksAwareness(
      ctx.latestMessages,
      ctx.isHiddenPrompt ? "" : (ctx.prompt ?? ""),
    );
  } catch (err) {
    ctx.logger.warn(
      { err, conversationId: ctx.conversationId },
      "Failed to add the tasks glance; leaving the turn unchanged",
    );
  }
};

export default userPromptSubmit;
