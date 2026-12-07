import { describe, expect, test } from "bun:test";

import type { Message, PostToolUseContext } from "@mycadet/plugin-api";

import postToolUse, { TASKS_SKILL_HINT } from "./post-tool-use.js";

type Ctx = Pick<PostToolUseContext, "toolResponse" | "messages">;

function ctxFor(toolName: string, content: string, isError = true): Ctx {
  const messages: Message[] = [
    {
      role: "assistant",
      content: [{ type: "tool_use", id: "call-1", name: toolName, input: {} }],
    },
  ];
  return {
    messages,
    toolResponse: {
      type: "tool_result",
      tool_use_id: "call-1",
      content,
      is_error: isError,
    },
  };
}

describe("tasks skill hint on unknown todo_* tools", () => {
  test("a todo_* call before the skill is loaded says to load the skill", async () => {
    const ctx = ctxFor(
      "todo_create",
      "Unknown tool: todo_create. Available tools: bash, skill_load",
    );
    await postToolUse(ctx);
    expect(ctx.toolResponse.content).toContain("Unknown tool: todo_create.");
    expect(ctx.toolResponse.content).toContain(TASKS_SKILL_HINT);
    // Running again does not repeat the hint.
    await postToolUse(ctx);
    expect(ctx.toolResponse.content.split(TASKS_SKILL_HINT)).toHaveLength(2);
  });

  test("other unknown tools, other errors and successes are left alone", async () => {
    const unknownOther = ctxFor(
      "todo_teleport",
      "Unknown tool: todo_teleport.",
    );
    await postToolUse(unknownOther);
    expect(unknownOther.toolResponse.content).toBe(
      "Unknown tool: todo_teleport.",
    );

    const inputError = ctxFor("todo_create", "A task needs a title.");
    await postToolUse(inputError);
    expect(inputError.toolResponse.content).toBe("A task needs a title.");

    const ok = ctxFor("todo_create", "Unknown tool: not really", false);
    await postToolUse(ok);
    expect(ok.toolResponse.content).toBe("Unknown tool: not really");
  });
});
