/**
 * Default `tasks` init hook: open the plugin-owned task database in the
 * storage dir bootstrap provides (applying any pending schema steps), then
 * permanently remove tasks soft-deleted more than 30 days ago. Deleted tasks
 * stay restorable from the Tasks view until then. Also starts the daily
 * backups (`backups/` next to the store, last 7 kept).
 */

import type { HookFunction, InitContext } from "@mycadet/plugin-api";

import { getLogger } from "../../../../util/logger.js";
import { startBackupTimer } from "../src/backup-timer.js";
import { openTasksStore } from "../src/db.js";
import { purgeDeletedTasks } from "../src/store.js";

const log = getLogger("default-tasks");

export const DELETED_TASK_RETENTION_MS = 30 * 86_400_000;

const init: HookFunction<InitContext> = async (ctx) => {
  try {
    openTasksStore(ctx.pluginStorageDir);
  } catch (err) {
    // E.g. data written by a newer Cadet: leave it untouched; the routes and
    // tools report the same error when used.
    log.error({ err }, "Failed to open the Tasks store");
    return;
  }
  startBackupTimer();
  try {
    const purged = purgeDeletedTasks(DELETED_TASK_RETENTION_MS);
    if (purged) {
      log.info({ purged }, "Purged tasks deleted more than 30 days ago");
    }
  } catch (err) {
    log.warn({ err }, "Failed to purge deleted tasks");
  }
};

export default init;
