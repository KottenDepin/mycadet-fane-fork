/**
 * Storybook only. The resolved-assistant store reads the host's injected
 * config when its module loads, before any decorator runs, and a story has
 * no host to stamp it. Imported first by the Tasks page stories.
 */
window.__CADET_CONFIG__ ??= { assistantId: "assistant-tasks-story" };

export {};
