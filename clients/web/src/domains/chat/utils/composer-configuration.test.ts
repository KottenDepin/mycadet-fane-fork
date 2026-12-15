import { expect, test } from "bun:test";
import {
  effectiveModelProfiles,
  favoriteModelProfiles,
  isBuiltinModelProfile,
  modelProfiles,
  serializeComposerWrite,
} from "./composer-configuration";
import { profilePickerLabel } from "@/assistant/profile-pickers";
const entries = [
  "auto",
  "balanced",
  "quality-optimized",
  "latency-optimized",
  "cost-optimized",
  "custom-1",
  "custom-2",
].map((name) => ({ name }));
test("favorites remove stale duplicates and keep the current mode in five slots", () => {
  const favorites = favoriteModelProfiles(
    ["deleted", "custom-1", "custom-1"],
    entries,
    "custom-2",
  );
  expect(favorites.map((entry) => entry.name)).toEqual([
    "auto",
    "balanced",
    "quality-optimized",
    "latency-optimized",
    "custom-2",
  ]);
});

test("choosing a visible mode preserves the button order", () => {
  let ids = favoriteModelProfiles([], entries, "balanced").map(
    (entry) => entry.name,
  );
  const initial = [...ids];
  for (const selected of [
    "latency-optimized",
    "cost-optimized",
    "quality-optimized",
    "auto",
    "balanced",
  ]) {
    ids = favoriteModelProfiles(ids, entries, selected).map(
      (entry) => entry.name,
    );
    expect(ids).toEqual(initial);
  }
});
test("saved recent-use ordering normalizes before replacing the last visible slot", () => {
  const saved = [
    "cost-optimized",
    "latency-optimized",
    "quality-optimized",
    "balanced",
    "auto",
  ];
  const ids = favoriteModelProfiles(saved, entries, "custom-1").map(
    (entry) => entry.name,
  );
  expect(ids).toEqual([
    "auto",
    "balanced",
    "quality-optimized",
    "latency-optimized",
    "custom-1",
  ]);
  expect(
    favoriteModelProfiles(ids, entries, "balanced").map((entry) => entry.name),
  ).toEqual(ids);
});

test("custom labels are preserved", () => {
  expect(
    profilePickerLabel({
      name: "os-beta",
      provider: "cadet",
      label: "My experiment",
    }),
  ).toBe("My experiment");
  expect(
    profilePickerLabel({
      name: "os-beta",
      provider: "cadet",
      label: "OS Beta",
    }),
  ).toBe("OS Beta");
});
test("writes are ordered, independent between chats, and recover after rejection", async () => {
  const calls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = serializeComposerWrite("chat-a", async () => {
    calls.push("first");
    await gate;
    throw new Error("failed");
  });
  const caught = first.catch(() => undefined);
  const second = serializeComposerWrite("chat-a", async () => {
    calls.push("second");
  });
  await serializeComposerWrite("chat-b", async () => {
    calls.push("other");
  });
  expect(calls).toEqual(["first", "other"]);
  release();
  await Promise.all([caught, second]);
  expect(calls).toEqual(["first", "other", "second"]);
});

// Fane fork: an own-key install stores only custom profiles; the defaults
// come from the assistant's effective catalog.
test("the effective catalog puts own-key defaults ahead of stored custom profiles", () => {
  const stored = {
    "mistral-large": {
      provider: "openai-compatible",
      model: "mistral-large-2512",
      label: "Mistral Large",
      description: "Mistral notes",
    },
    "ollama-titles": {
      provider: "openai-compatible",
      model: "qwen2.5:3b-instruct",
    },
  } as const;
  const summary = (
    name: string,
    provider: string,
    model: string,
    label: string | null = null,
  ) => ({
    name,
    label,
    provider,
    model,
    status: "active" as const,
    availability: null,
  });
  const profiles = effectiveModelProfiles(
    stored,
    ["balanced"],
    [
      summary("balanced", "anthropic", "claude-sonnet-4-6", "Balanced"),
      summary("quality-optimized", "anthropic", "claude-fable-5-1", "Quality"),
      summary("cost-optimized", "anthropic", "claude-haiku-4-5", "Budget"),
      summary("latency-optimized", "anthropic", "claude-haiku-4-5", "Fast"),
      summary("mistral-large", "openai-compatible", "mistral-large-2512"),
      summary("ollama-titles", "openai-compatible", "qwen2.5:3b-instruct"),
    ],
  );
  expect(profiles.map((entry) => entry.name)).toEqual([
    "balanced",
    "quality-optimized",
    "cost-optimized",
    "latency-optimized",
    "mistral-large",
    "ollama-titles",
  ]);
  expect(profiles.filter(isBuiltinModelProfile).map((e) => e.name)).toEqual([
    "balanced",
    "quality-optimized",
    "cost-optimized",
    "latency-optimized",
  ]);
  expect(profiles[4]).toMatchObject({
    label: "Mistral Large",
    description: "Mistral notes",
    managed: false,
  });
  // No saved favorites: the four defaults lead, one custom fills the fifth slot.
  expect(
    favoriteModelProfiles([], profiles, "balanced").map((e) => e.name),
  ).toEqual([
    "balanced",
    "quality-optimized",
    "latency-optimized",
    "cost-optimized",
    "mistral-large",
  ]);
});

test("without a catalog the list falls back to the stored profile map", () => {
  const stored = { custom: { provider: "anthropic", model: "claude-x" } };
  expect(effectiveModelProfiles(stored, [], undefined)).toEqual(
    modelProfiles(stored, []),
  );
});
