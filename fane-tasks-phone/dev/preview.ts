/**
 * Local preview with invented tasks: the real server in front of the fake
 * gateway, with a fixed test login added to each request (in real use
 * Tailscale adds it).
 *
 *   bun dev/preview.ts [port]     # default 7898, http://127.0.0.1:7898
 *
 * GET /__down and /__up switch the fake Fane off and on, to try offline mode;
 * /__reset puts the invented tasks back.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createServer } from "../server";
import { createFakeGateway } from "./fake-gateway";

const LOGIN = "preview@example.com";
const port = Number(process.argv[2] ?? 7898);
const fake = createFakeGateway();
const stateDir = mkdtempSync(join(tmpdir(), "fane-tasks-phone-preview-"));
mkdirSync(stateDir, { recursive: true });
writeFileSync(
  join(stateDir, "credential.json"),
  JSON.stringify({ accessToken: "access-1", refreshToken: "refresh-1", deviceId: "preview", refreshAfter: "2999-01-01T00:00:00Z" }),
);
const handle = createServer({
  config: { allowedLogins: [LOGIN], assistantId: "Fane-Cadet", gateway: "http://fake.gateway", port },
  stateDir,
  distDir: join(import.meta.dir, "../web"),
  fetch: ((input: RequestInfo | URL, init?: RequestInit) => fake.handle(new Request(String(input), init))) as typeof fetch,
  log: () => {},
});

Bun.serve({
  hostname: "127.0.0.1",
  port,
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/__down") { fake.setDown(true); return new Response("down"); }
    if (path === "/__up") { fake.setDown(false); return new Response("up"); }
    if (path === "/__reset") { fake.reset(); fake.setDown(false); return new Response("reset"); }
    if (path === "/__tasks") return Response.json(fake.tasks);
    const headers = new Headers(req.headers);
    headers.set("tailscale-user-login", LOGIN);
    return handle(new Request(req, { headers }));
  },
});
console.log(`Preview on http://127.0.0.1:${port}`);
