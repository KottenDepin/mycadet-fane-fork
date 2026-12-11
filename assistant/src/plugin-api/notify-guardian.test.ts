/**
 * `notifyGuardian`: a plugin telling the guardian something.
 *
 * Runs the real notification pipeline against the test database, so what is
 * covered is what lands in the notification store: the message as written,
 * the plugin it came from, the per-plugin dedupe key, and what is refused.
 */
import { beforeEach, describe, expect, test } from "bun:test";

import { z } from "zod";

import { listEvents } from "../notifications/events-store.js";
import { getSqlite } from "../persistence/db-connection.js";
import { initializeDb } from "../persistence/db-init.js";
import { runInPluginContext } from "../plugins/plugin-execution-context.js";
import {
  GuardianNotificationError,
  notifyGuardian,
} from "./notify-guardian.js";

await initializeDb();

const payloadSchema = z.object({
  requestedMessage: z.string(),
  requestedTitle: z.string().optional(),
  requestedBySource: z.string(),
});

function sharedEvents() {
  return listEvents({ sourceEventName: "assistant.share" });
}

beforeEach(() => {
  getSqlite().run("DELETE FROM notification_events");
});

describe("notifyGuardian", () => {
  test("delivers the plugin's message as written, tagged with the plugin", async () => {
    // WHEN a plugin sends a titled message
    const result = await runInPluginContext("spend-alert", () =>
      notifyGuardian({
        title: "Daily spending alert",
        message: "  Your assistant has spent $12.40 today.  ",
        urgency: "medium",
      }),
    );

    // THEN one event carries the trimmed message, its title, and its source
    expect(result.deduplicated).toBe(false);
    const events = sharedEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.sourceChannel).toBe("assistant_tool");
    expect(events[0]?.sourceContextId).toBe("plugin:spend-alert");
    expect(
      z
        .object({ urgency: z.string() })
        .parse(JSON.parse(events[0]!.attentionHintsJson)).urgency,
    ).toBe("medium");
    expect(payloadSchema.parse(JSON.parse(events[0]!.payloadJson))).toEqual({
      requestedMessage: "Your assistant has spent $12.40 today.",
      requestedTitle: "Daily spending alert",
      requestedBySource: "plugin:spend-alert",
    });
  });

  test("a dedupe key sends the message once", async () => {
    const send = () =>
      runInPluginContext("spend-alert", () =>
        notifyGuardian({
          message: "Over budget today.",
          dedupeKey: "daily-spend:2026-12-07",
        }),
      );

    const first = await send();
    const second = await send();

    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
    const events = sharedEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.dedupeKey).toBe(
      "plugin:spend-alert:daily-spend:2026-12-07",
    );
  });

  test("dedupe keys are namespaced, so plugins never suppress each other", async () => {
    for (const plugin of ["spend-alert", "other-plugin"]) {
      await runInPluginContext(plugin, () =>
        notifyGuardian({ message: "Hello.", dedupeKey: "same-key" }),
      );
    }

    expect(
      sharedEvents()
        .map((e) => e.dedupeKey)
        .sort(),
    ).toEqual(["plugin:other-plugin:same-key", "plugin:spend-alert:same-key"]);
  });

  test("refuses to send with no plugin in context", async () => {
    await expect(notifyGuardian({ message: "Hello." })).rejects.toThrow(
      GuardianNotificationError,
    );
    expect(sharedEvents()).toHaveLength(0);
  });

  test("refuses an empty message", async () => {
    await expect(
      runInPluginContext("spend-alert", () =>
        notifyGuardian({ message: "   " }),
      ),
    ).rejects.toThrow(GuardianNotificationError);
    expect(sharedEvents()).toHaveLength(0);
  });
});
