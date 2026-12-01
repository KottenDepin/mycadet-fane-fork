/**
 * Default `tasks` conversation-deleted hook: tasks created from a deleted
 * conversation keep existing but drop their `origin_conversation_id`, so no
 * task points at a conversation that is gone (design Q12).
 */

import type {
  ConversationDeletedContext,
  HookFunction,
} from "@mycadet/plugin-api";

import { getLogger } from "../../../../util/logger.js";
import { clearOriginConversation } from "../src/store.js";

const log = getLogger("default-tasks");

const conversationDeleted: HookFunction<ConversationDeletedContext> = async (
  ctx,
) => {
  try {
    clearOriginConversation(ctx.conversationId);
  } catch (err) {
    log.warn(
      { err, conversationId: ctx.conversationId },
      "Failed to clear task origin links",
    );
  }
};

export default conversationDeleted;
