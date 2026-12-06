import { executeTodoTimeboxSettings } from "../../../../plugins/defaults/tasks/src/tool-handlers.js";
import type {
  ToolContext,
  ToolExecutionResult,
} from "../../../../tools/types.js";

export async function run(
  input: Record<string, unknown>,
  context: ToolContext,
): Promise<ToolExecutionResult> {
  return executeTodoTimeboxSettings(input, context);
}
