/**
 * Task durations are typed and shown as `HH:MM` (hours:minutes) and stored
 * as whole minutes (`estimateMinutes`), so the API and the assistant's tools
 * keep working in minutes.
 */

/** 90 → "01:30", 45 → "00:45", 600 → "10:00". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Parse `H:MM` / `HH:MM` (up to 3 hour digits) into minutes. Empty text
 * clears the duration (`null`); anything else that is not a positive
 * duration, such as "1:75", "90" or "0:00", is rejected (`undefined`).
 */
export function parseDuration(text: string): number | null | undefined {
  const value = text.trim();
  if (!value) {
    return null;
  }
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(value);
  if (!match) {
    return undefined;
  }
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes > 0 ? minutes : undefined;
}
