/**
 * Plugin-facing read of the assistant's recorded LLM usage.
 *
 * Every LLM call the assistant makes (conversation turns, schedules, the
 * heartbeat, background work) lands in the usage ledger with an estimated cost.
 * This sums the ledger over a time range so a plugin can act on what the
 * assistant has spent, for example alerting the guardian once a day's spend
 * passes a budget. It is a read only: a plugin cannot change the ledger.
 *
 * The returned shape is the plugin contract, kept separate from the ledger's
 * own row types so the store can change without breaking plugins.
 */

import { getUsageTotals as readLedgerTotals } from "../persistence/llm-usage-store.js";

/** A time range in epoch milliseconds, inclusive at both ends. */
export interface UsageTotalsRange {
  from: number;
  to: number;
}

/** What the assistant's LLM calls in a range added up to. */
export interface UsageTotals {
  /**
   * Estimated spend in US dollars. Calls whose model has no known price add
   * nothing; {@link unpricedCallCount} says how many there were.
   */
  estimatedCostUsd: number;
  /** Direct input tokens; prompt-cache traffic is reported separately. */
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  /** LLM calls recorded in the range. */
  callCount: number;
  /** Calls with no price, so {@link estimatedCostUsd} leaves them out. */
  unpricedCallCount: number;
}

/**
 * Sum the assistant's recorded LLM usage between `from` and `to` (epoch ms,
 * inclusive). Throws a `RangeError` when either bound is not a finite number
 * or `from` is after `to`.
 */
export function getUsageTotals(range: UsageTotalsRange): UsageTotals {
  const { from, to } = range;
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    throw new RangeError("getUsageTotals: from and to must be finite numbers");
  }
  if (from > to) {
    throw new RangeError("getUsageTotals: from must not be after to");
  }
  const totals = readLedgerTotals({ from, to });
  return {
    estimatedCostUsd: totals.totalEstimatedCostUsd,
    inputTokens: totals.totalInputTokens,
    outputTokens: totals.totalOutputTokens,
    cacheCreationTokens: totals.totalCacheCreationTokens,
    cacheReadTokens: totals.totalCacheReadTokens,
    callCount: totals.eventCount,
    unpricedCallCount: totals.unpricedEventCount,
  };
}
