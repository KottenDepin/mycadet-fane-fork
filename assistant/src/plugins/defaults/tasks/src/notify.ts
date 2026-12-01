import { broadcastMessage } from "../../../../runtime/assistant-event-hub.js";

/**
 * Tell connected clients the task store changed, once per request, so a
 * batch costs one refetch. Best effort: a broadcast failure never fails the
 * write that already committed.
 */
export function notifyTasksChanged(
  changes: {
    taskIds?: string[];
    projectIds?: string[];
  } = {},
): void {
  try {
    broadcastMessage({
      type: "tasks_changed",
      ...(changes.taskIds?.length
        ? { taskIds: [...new Set(changes.taskIds)] }
        : {}),
      ...(changes.projectIds?.length
        ? { projectIds: [...new Set(changes.projectIds)] }
        : {}),
    });
  } catch {
    // Clients resync on their next fetch.
  }
}
