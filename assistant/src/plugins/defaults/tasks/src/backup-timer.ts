/**
 * Daily backups while the assistant runs: one copy at startup, then a check
 * every 6 hours (a copy is written at most once per day).
 */

import { getLogger } from "../../../../util/logger.js";
import { backupTasksStore } from "./db.js";

const log = getLogger("default-tasks");
const CHECK_EVERY_MS = 6 * 3_600_000;

let timer: ReturnType<typeof setInterval> | null = null;

function runBackup(): void {
  try {
    const file = backupTasksStore();
    if (file) {
      log.info({ file }, "Wrote the daily Tasks backup");
    }
  } catch (err) {
    log.warn({ err }, "Failed to write the daily Tasks backup");
  }
}

export function startBackupTimer(): void {
  stopBackupTimer();
  runBackup();
  timer = setInterval(runBackup, CHECK_EVERY_MS);
  timer.unref?.();
}

export function stopBackupTimer(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
