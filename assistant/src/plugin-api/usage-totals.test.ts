/**
 * `getUsageTotals`: the plugin's read of the usage ledger.
 *
 * Runs against the real test database, so what is covered is the range a
 * plugin passes, the totals it gets back, and the ranges it is refused.
 */
import { beforeEach, describe, expect, test } from "bun:test";

import { getSqlite } from "../persistence/db-connection.js";
import { initializeDb } from "../persistence/db-init.js";
import { getUsageTotals } from "./usage-totals.js";

await initializeDb();

function recordCall(at: number, costUsd: number | null): void {
  getSqlite().run(
    `INSERT INTO llm_usage_events
       (id, created_at, conversation_id, actor, provider, model,
        input_tokens, output_tokens, cache_creation_input_tokens,
        cache_read_input_tokens, estimated_cost_usd, pricing_status)
     VALUES (?, ?, NULL, 'main_agent', 'test', 'test-model', 100, 20, 5, 7, ?, ?)`,
    [
      crypto.randomUUID(),
      at,
      costUsd,
      costUsd === null ? "unpriced" : "priced",
    ],
  );
}

beforeEach(() => {
  getSqlite().run("DELETE FROM llm_usage_events");
});

describe("getUsageTotals", () => {
  test("sums the calls inside the range and leaves the rest out", () => {
    // GIVEN two priced calls and one unpriced call inside the range, and one
    // call after it
    recordCall(1_000, 1.25);
    recordCall(2_000, 0.5);
    recordCall(3_000, null);
    recordCall(9_000, 40);

    // WHEN a plugin reads the range
    const totals = getUsageTotals({ from: 1_000, to: 3_000 });

    // THEN it gets the three calls inside, with the unpriced one counted apart
    expect(totals).toEqual({
      estimatedCostUsd: 1.75,
      inputTokens: 300,
      outputTokens: 60,
      cacheCreationTokens: 15,
      cacheReadTokens: 21,
      callCount: 3,
      unpricedCallCount: 1,
    });
  });

  test("an empty range adds up to nothing", () => {
    recordCall(5_000, 3);

    expect(getUsageTotals({ from: 0, to: 1_000 })).toMatchObject({
      estimatedCostUsd: 0,
      callCount: 0,
    });
  });

  test("refuses a range that is reversed or not finite", () => {
    expect(() => getUsageTotals({ from: 2, to: 1 })).toThrow(RangeError);
    expect(() => getUsageTotals({ from: Number.NaN, to: 1 })).toThrow(
      RangeError,
    );
    expect(() => getUsageTotals({ from: 0, to: Infinity })).toThrow(RangeError);
  });
});
