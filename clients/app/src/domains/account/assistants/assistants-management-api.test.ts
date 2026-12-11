import { expect, spyOn, test } from "bun:test";

import {
  createUpgrade,
  fetchReleases,
  fetchRuntimeVersion,
  latestRelease,
  restartAssistant,
} from "./assistants-management-api";

test("reads the runtime version from self-hosted resolution and cloud detail", async () => {
  const fetchMock = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      Response.json({
        status: "ready",
        assistant: { id: "a", version: "0.14.2-dev.1" },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ current_release_version: "0.14.1" }),
    );
  try {
    expect(await fetchRuntimeVersion("a")).toBe("0.14.2-dev.1");
    expect(await fetchRuntimeVersion("a")).toBe("0.14.1");
  } finally {
    fetchMock.mockRestore();
  }
});

test("selects the newest release returned by the backend and submits the exact version shown", async () => {
  const releases = [
    { version: "0.14.2-dev.2", is_stable: false },
    { version: "0.14.2-dev.10", is_stable: false },
  ];
  const fetchMock = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(releases))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  try {
    const rows = await fetchReleases();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/v1/releases/");
    const target = latestRelease(rows)?.version;
    expect(target).toBe("0.14.2-dev.10");
    if (!target) throw new Error("Missing dev release");
    await createUpgrade("a", target);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({ version: target }),
    );
  } finally {
    fetchMock.mockRestore();
  }
});

test("restarts the selected assistant through its scoped POST route", async () => {
  const fetchMock = spyOn(globalThis, "fetch").mockResolvedValueOnce(
    new Response(null, { status: 204 }),
  );
  try {
    expect(await restartAssistant("my-assistant")).toMatchObject({ ok: true });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/v1/assistants/my-assistant/restart/",
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
  } finally {
    fetchMock.mockRestore();
  }
});
