/**
 * Prefixed ULID-style ids for the task store (`tsk_…`, `prj_…`, …).
 *
 * 10 Crockford base32 characters of millisecond timestamp followed by 16 of
 * randomness, so ids sort by creation time and stay URL-safe.
 */

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export type TodoIdPrefix =
  | "tsk"
  | "prj"
  | "col"
  | "prl"
  | "srs"
  | "tln"
  | "tbk"
  | "lbl"
  | "tev"
  | "cal"
  | "tmp";

export function newTodoId(prefix: TodoIdPrefix, now = Date.now()): string {
  let time = "";
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let rand = "";
  for (const b of bytes) {
    rand += CROCKFORD[b % 32];
  }
  return `${prefix}_${time}${rand}`;
}
