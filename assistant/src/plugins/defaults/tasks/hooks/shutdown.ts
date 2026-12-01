/**
 * Default `tasks` shutdown hook: close the plugin-owned task database so a
 * daemon shutdown or an in-place redeploy never leaks the handle.
 */

import type { HookFunction, ShutdownContext } from "@mycadet/plugin-api";

import { closeTasksStore } from "../src/db.js";

const shutdown: HookFunction<ShutdownContext> = async () => {
  closeTasksStore();
};

export default shutdown;
