/**
 * Default `tasks` init hook: open the plugin-owned task database in the
 * storage dir bootstrap provides (applying any pending schema steps), then
 * permanently remove tasks soft-deleted more than 30 days ago. Deleted tasks
 * stay restorable from the Tasks view until then.
 */

import type { HookFunction, InitContext } from "@mycadet/plugin-api";

import { getLogger } from "../../../../util/logger.js";
import { openTasksStore } from "../src/db.js";
import { purgeDeletedTasks } from "../src/store.js";

const log = getLogger("default-tasks");

export const DELETED_TASK_RETENTION_MS = 30 * 86_400_000;

const init: HookFunction<InitContext> = async (ctx) => {
  try {
    openTasksStore(ctx.pluginStorageDir);
    const purged = purgeDeletedTasks(DELETED_TASK_RETENTION_MS);
    if (purged) {
      log.info({ purged }, "Purged tasks deleted more than 30 days ago");
    }
  } catch (err) {
    log.warn({ err }, "Failed to purge deleted tasks");
  }
};

export default init;
