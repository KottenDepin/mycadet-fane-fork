/**
 * A mail is linked to a card by its Gmail message id (provider gmail) or by
 * its Message-ID (provider apple_mail). A gmail link that holds a Message-ID
 * is filed as apple_mail, not refused and not stored twice.
 */
import { describe, expect, test } from "bun:test";

import type { ToolContext } from "../../../../tools/types.js";
import { createTasksDb } from "./db.js";
import { bareMessageId, mailLinkAs } from "./mail-links.js";
import { getTaskDetail } from "./store.js";
import { executeTodoCreate, executeTodoUpdate } from "./tool-handlers.js";
import type { TodoStoreOptions } from "./types.js";

function setup(): TodoStoreOptions {
  const { db } = createTasksDb(":memory:");
  return {
    db,
    clock: {
      now: Date.parse("2026-12-01T10:00:00Z"),
      timeZone: "Europe/Paris",
      dayStartHour: 4,
      today: "2026-12-01",
    },
  };
}
const context: ToolContext = {
  workingDir: "/tmp",
  conversationId: "conv-1",
  trustClass: "guardian",
};
const MID = "20261201.4f2a9c@mail.shop.example";
const REFILED = "A gmail link held a Message-ID: filed as apple_mail.";

async function card(opts: TodoStoreOptions, links?: object[]) {
  const out = await executeTodoCreate(
    { tasks: [{ title: "Follow the order", links }] },
    context,
    opts,
  );
  const text = String(out.content);
  return { id: /(tsk_[0-9A-Z]+)/.exec(text)![1]!, text, isError: out.isError };
}
const mailLinks = (opts: TodoStoreOptions, id: string) =>
  getTaskDetail(id, opts)
    .links.filter((l) => l.kind === "email")
    .map((l) => ({
      provider: l.provider,
      externalId: l.externalId,
      threadId: l.threadId,
    }));
const add = async (opts: TodoStoreOptions, id: string, links: object[]) => {
  const out = await executeTodoUpdate(
    { ids: [id], add_links: links },
    context,
    opts,
  );
  return { text: String(out.content), isError: out.isError };
};
const gmail = (external_id: string, thread_id?: string) => ({
  kind: "email",
  provider: "gmail",
  external_id,
  thread_id,
});
const apple = (external_id: string) => ({
  kind: "email",
  provider: "apple_mail",
  external_id,
});

describe("mail links", () => {
  test("the rule itself: which provider an id belongs under", () => {
    expect(bareMessageId(` rfc822msgid: <${MID}> `)).toBe(MID);
    expect(
      mailLinkAs({ provider: "Gmail", externalId: `<${MID}>`, threadId: MID }),
    ).toEqual({
      provider: "apple_mail",
      externalId: MID,
      threadId: null,
      refiled: true,
    });
    expect(
      mailLinkAs({
        provider: "gmail",
        externalId: "18c5f3a2b9d04e71",
        threadId: "t",
      }),
    ).toEqual({
      provider: "gmail",
      externalId: "18c5f3a2b9d04e71",
      threadId: "t",
      refiled: false,
    });
    expect(
      mailLinkAs({
        provider: "apple_mail",
        externalId: `rfc822msgid:${MID}`,
        threadId: null,
      }),
    ).toMatchObject({ externalId: MID, refiled: false });
    expect(
      mailLinkAs({ provider: "gmail", externalId: null, threadId: null })
        .refiled,
    ).toBe(false);
  });

  test("a gmail link holding a Message-ID ends as one apple_mail link, however it is written", async () => {
    for (const written of [
      MID,
      `<${MID}>`,
      `rfc822msgid:${MID}`,
      `rfc822msgid:<${MID}>`,
      ` RFC822MSGID: <${MID}> `,
    ]) {
      const opts = setup();
      const { id } = await card(opts);
      const out = await add(opts, id, [gmail(written, written)]);
      expect(out.isError).toBe(false);
      expect(out.text).toContain(REFILED);
      expect(mailLinks(opts, id)).toEqual([
        { provider: "apple_mail", externalId: MID, threadId: null },
      ]);
    }
  });

  test("with the right apple_mail link beside it, in either order, the card has one link", async () => {
    for (const links of [
      [apple(MID), gmail(`rfc822msgid:<${MID}>`, MID)],
      [gmail(MID, MID), apple(MID)],
    ]) {
      const opts = setup();
      const { id } = await card(opts);
      const out = await add(opts, id, links);
      expect(out.isError).toBe(false);
      expect(mailLinks(opts, id)).toEqual([
        { provider: "apple_mail", externalId: MID, threadId: null },
      ]);
    }
  });

  test("the card already has the Message-ID: nothing is added, and the rest of the call is kept", async () => {
    const opts = setup();
    const { id } = await card(opts, [apple(MID)]);
    const out = await executeTodoUpdate(
      {
        ids: [id],
        set: { title: "Follow the order, again" },
        add_links: [
          gmail(MID),
          { kind: "url", url: "https://shop.example/order/41", title: "Order" },
        ],
      },
      context,
      opts,
    );
    expect(out.isError).toBe(false);
    expect(String(out.content)).toContain(REFILED);
    const detail = getTaskDetail(id, opts);
    expect(detail.task.title).toBe("Follow the order, again");
    expect(mailLinks(opts, id)).toHaveLength(1);
    expect(detail.links.map((l) => l.kind).sort()).toEqual(["email", "url"]);
    // The same right link given twice is not doubled either, and is said.
    expect((await add(opts, id, [apple(`<${MID}>`)])).text).toContain(
      "already on the card",
    );
    expect(mailLinks(opts, id)).toHaveLength(1);
  });

  test("a real Gmail id is stored unchanged, with its thread id", async () => {
    const opts = setup();
    const { id, text } = await card(opts, [
      gmail("18c5f3a2b9d04e71", "18c5f3a2b9d04e70"),
    ]);
    expect(text).not.toContain("Message-ID");
    expect(mailLinks(opts, id)).toEqual([
      {
        provider: "gmail",
        externalId: "18c5f3a2b9d04e71",
        threadId: "18c5f3a2b9d04e70",
      },
    ]);
    // Two different mails on one card stay two links.
    await add(opts, id, [
      gmail("18c5f3a2b9d04e99"),
      apple(MID),
      apple("other.77@mail.shop.example"),
    ]);
    expect(mailLinks(opts, id)).toHaveLength(4);
  });

  test("at creation too, and an id that is neither a Gmail id nor has an @ is not sent to Gmail", async () => {
    const opts = setup();
    const made = await card(opts, [
      gmail(`rfc822msgid:${MID}`, MID),
      apple(MID),
    ]);
    expect(made.isError).toBe(false);
    expect(made.text).toContain(REFILED);
    expect(mailLinks(opts, made.id)).toEqual([
      { provider: "apple_mail", externalId: MID, threadId: null },
    ]);
    const odd = await card(opts, [gmail("not a gmail id")]);
    expect(mailLinks(opts, odd.id)).toEqual([
      { provider: "apple_mail", externalId: "not a gmail id", threadId: null },
    ]);
    // Other kinds of link and other providers are left as given.
    const other = await card(opts, [
      {
        kind: "email",
        provider: "outlook",
        external_id: "AAMkAGI2@x",
        thread_id: "t1",
      },
      { kind: "url", url: "https://a.example/b@c" },
    ]);
    expect(mailLinks(opts, other.id)).toEqual([
      { provider: "outlook", externalId: "AAMkAGI2@x", threadId: "t1" },
    ]);
  });
});
