import { eq } from "drizzle-orm";

import type { DrizzleDb } from "../../../../persistence/db-connection.js";
import { todoSettings } from "../../../../persistence/schema/todo.js";

export type TodoSettingKey = "day_start_hour" | "seeded";

export function readSetting(db: DrizzleDb, key: TodoSettingKey): string | null {
  const row = db
    .select()
    .from(todoSettings)
    .where(eq(todoSettings.key, key))
    .get();
  return row?.value ?? null;
}

export function writeSetting(
  db: DrizzleDb,
  key: TodoSettingKey,
  value: string,
): void {
  db.insert(todoSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: todoSettings.key, set: { value } })
    .run();
}
