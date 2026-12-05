/**
 * Default `tasks` shutdown hook: close the plugin-owned task database so a
 * daemon shutdown or an in-place redeploy never leaks the handle.
 */

import type { HookFunction, ShutdownContext } from "@mycadet/plugin-api";

import { stopBackupTimer } from "../src/backup-timer.js";
import { closeTasksStore } from "../src/db.js";

const shutdown: HookFunction<ShutdownContext> = async () => {
  stopBackupTimer();
  closeTasksStore();
};

export default shutdown;
