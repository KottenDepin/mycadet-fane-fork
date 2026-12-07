/**
 * Default `tasks` post-tool-use hook (roadmap A1b): a `todo_*` call made
 * before the `tasks` skill is loaded fails as "Unknown tool", because skill
 * tools are only registered once their skill is loaded. This hook adds the
 * way out to that error, so the model loads the skill and retries instead of
 * telling the guardian the task could not be saved.
 */

import type {
  HookFunction,
  Message,
  PostToolUseContext,
} from "@mycadet/plugin-api";

import { TODO_TOOL_SPECS } from "../src/tool-specs.js";

const TODO_TOOL_NAMES: ReadonlySet<string> = new Set(
  TODO_TOOL_SPECS.map((spec) => spec.name),
);

export const TASKS_SKILL_HINT =
  'This tool belongs to the "tasks" skill, which is not loaded in this conversation. Call skill_load with skill "tasks", then make the same call again. Do not tell the guardian the task was saved until that call succeeds.';

/** Name of the tool the given tool_use id invoked, from the history. */
function toolNameOf(
  messages: ReadonlyArray<Message>,
  toolUseId: string,
): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role !== "assistant") {
      continue;
    }
    for (const block of message.content) {
      if (block.type === "tool_use" && block.id === toolUseId) {
        return block.name;
      }
    }
  }
  return undefined;
}

const postToolUse: HookFunction<
  Pick<PostToolUseContext, "toolResponse" | "messages">
> = async (ctx) => {
  const response = ctx.toolResponse;
  if (response.is_error !== true || typeof response.content !== "string") {
    return;
  }
  if (!response.content.startsWith("Unknown tool:")) {
    return;
  }
  const name = toolNameOf(ctx.messages, response.tool_use_id);
  if (!name || !TODO_TOOL_NAMES.has(name)) {
    return;
  }
  if (response.content.includes(TASKS_SKILL_HINT)) {
    return;
  }
  // Written into the error itself rather than `additionalContext`, which the
  // tool-error plugin's generic coaching replaces.
  response.content = `${response.content}\n\n${TASKS_SKILL_HINT}`;
};

export default postToolUse;
