/**
 * The two ids of a mail link. A mail is linked to a card by its Gmail
 * message id (provider `gmail`, with the thread id) or by its Message-ID
 * (provider `apple_mail`, the id the phone app opens in Mail). Plugins that
 * follow mail read both, so each id must sit under its own provider.
 */

/** A Gmail message id as Gmail gives it: hex. The mail plugins read links by the same rule. */
const GMAIL_ID = /^[0-9a-f]{10,20}$/i;

export const MAIL_LINK_REFILED =
  "A gmail link held a Message-ID: filed as apple_mail.";
export const MAIL_LINK_KNOWN =
  "A mail link was already on the card: not added twice.";

/** A mail's Message-ID without what is written around it (`rfc822msgid:`, angle brackets). */
export function bareMessageId(value: string): string {
  return value
    .trim()
    .replace(/^rfc822msgid:/i, "")
    .trim()
    .replace(/^<+|>+$/g, "")
    .trim();
}

export interface MailLinkIds {
  provider: string | null;
  externalId: string | null;
  threadId: string | null;
}

/**
 * How an `email` link is stored. A `gmail` link whose id is a Message-ID
 * (it holds an `@`, or is not a Gmail id) becomes an `apple_mail` link with
 * the bare Message-ID and no thread id: Gmail answers an error to such an
 * id, and refusing the link would lose the other changes of the same call.
 * An `apple_mail` id loses `rfc822msgid:` and its angle brackets. Anything
 * else is kept as given.
 */
export function mailLinkAs(link: MailLinkIds): MailLinkIds & {
  refiled: boolean;
} {
  const bare = bareMessageId(link.externalId ?? "");
  const provider = link.provider?.trim().toLowerCase();
  if (!bare) {
    return { ...link, refiled: false };
  }
  if (provider === "gmail" && (bare.includes("@") || !GMAIL_ID.test(bare))) {
    return {
      provider: "apple_mail",
      externalId: bare,
      threadId: null,
      refiled: true,
    };
  }
  if (provider === "apple_mail") {
    return {
      ...link,
      provider: "apple_mail",
      externalId: bare,
      refiled: false,
    };
  }
  return { ...link, refiled: false };
}
