import { eq } from "drizzle-orm";

import type { TasksDb } from "./db.js";
import { todoSettings } from "./schema.js";

export type TodoSettingKey = "day_start_hour" | "seeded" | "awareness";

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
