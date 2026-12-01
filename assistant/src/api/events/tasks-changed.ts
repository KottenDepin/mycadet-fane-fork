/**
 * `tasks_changed` SSE event.
 *
 * Server → client invalidation signal: the guardian task store
 * (`default-tasks` plugin) changed. `taskIds` / `projectIds` name what
 * changed when known, so a client can refetch narrowly; clients that do not
 * care simply refetch their current Tasks view.
 *
 * Canonical wire-contract source. Daemon code imports the type
 * directly from this file; external consumers import via
 * `@mycadet/assistant-api`.
 */

import { z } from "zod";

export const TasksChangedEventSchema = z.object({
  type: z.literal("tasks_changed"),
  taskIds: z.array(z.string()).optional(),
  projectIds: z.array(z.string()).optional(),
});

export type TasksChangedEvent = z.infer<typeof TasksChangedEventSchema>;
