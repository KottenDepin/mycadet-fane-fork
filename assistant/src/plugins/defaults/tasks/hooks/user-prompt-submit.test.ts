import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";

import type { Message, UserPromptSubmitContext } from "@mycadet/plugin-api";

import { closeTasksStore, openTasksStore } from "../src/db.js";
import { createTasks } from "../src/store.js";
import userPromptSubmit, {
  setTrustGateForTests,
} from "./user-prompt-submit.js";

type Ctx = Pick<
  UserPromptSubmitContext,
  "conversationId" | "latestMessages" | "logger" | "prompt" | "isHiddenPrompt"
>;

const dir = mkdtempSync(join(tmpdir(), "tasks-glance-hook-"));
openTasksStore(dir);
createTasks(
  { tasks: [{ title: "Prepare board deck", doOn: "today" }] },
  { kind: "guardian", source: "ui" },
);

let trusted = true;
setTrustGateForTests(() => trusted);

afterAll(() => {
  setTrustGateForTests(null);
  closeTasksStore();
  rmSync(dir, { recursive: true, force: true });
});

function ctxFor(prompt: string, isHiddenPrompt = false): Ctx {
  const messages: Message[] = [
    { role: "user", content: [{ type: "text", text: prompt }] },
  ];
  return {
    conversationId: "conv-hook",
    prompt,
    isHiddenPrompt,
    latestMessages: messages,
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  };
}

function text(ctx: Ctx): string {
  return ctx.latestMessages
    .flatMap((m) => m.content)
    .map((c) => (c.type === "text" ? c.text : ""))
    .join("|");
}

describe("tasks glance hook", () => {
  test("the guardian asking about plans gets the glance", async () => {
    trusted = true;
    const ctx = ctxFor("What should I do today?");
    await userPromptSubmit(ctx);
    expect(text(ctx)).toContain("<tasks_glance>");
    expect(text(ctx)).toContain("Prepare board deck");
  });

  test("someone else asking about plans never sees the guardian's tasks", async () => {
    trusted = false;
    const ctx = ctxFor("What should I do today?");
    await userPromptSubmit(ctx);
    expect(text(ctx)).not.toContain("tasks_glance");
    expect(text(ctx)).not.toContain("Prepare board deck");
  });

  test("hidden machine prompts carry no glance", async () => {
    trusted = true;
    const ctx = ctxFor("What should I do today?", true);
    await userPromptSubmit(ctx);
    expect(text(ctx)).not.toContain("tasks_glance");
  });
});
