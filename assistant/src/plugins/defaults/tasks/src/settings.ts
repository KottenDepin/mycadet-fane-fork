import { eq } from "drizzle-orm";

import type { TasksDb } from "./db.js";
import { todoSettings } from "./schema.js";

export type TodoSettingKey =
  | "day_start_hour"
  | "seeded"
  | "awareness"
  /** Set once the guardian saved their calendar choice (T4a). */
  | "calendars_configured"
  /** The number the next new task gets (kept by the store's trigger). */
  | "next_task_number";

export function readSetting(db: TasksDb, key: TodoSettingKey): string | null {
  const row = db
    .select()
    .from(todoSettings)
    .where(eq(todoSettings.key, key))
    .get();
  return row?.value ?? null;
}

export function writeSetting(
  /** The store or an open transaction on it. */
  db: Pick<TasksDb, "insert">,
  key: TodoSettingKey,
  value: string,
): void {
  db.insert(todoSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: todoSettings.key, set: { value } })
    .run();
}
