/**
 * Whether a task link's address may be opened from the Tasks view. Link data
 * can come from mail, so only addresses that open a page, a mail or Cadet
 * itself pass: never `javascript:`, `data:`, `file:` or an app's own scheme.
 * The Tasks plugin refuses the others when a link is saved; this also covers
 * links saved before that rule.
 */
export function isSafeLinkUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:|cadet:)/i.test(url.trim());
}
