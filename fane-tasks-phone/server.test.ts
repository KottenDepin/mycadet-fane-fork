import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFakeGateway } from "./dev/fake-gateway";
import { createServer, type Config } from "./server";

const LOGIN = "me@example.com";

let fake: ReturnType<typeof createFakeGateway>;
let stateDir: string;
let distDir: string;
let handle: (req: Request) => Promise<Response>;
let now = Date.now();

function setup(credential: Record<string, unknown> = {}, allowedHosts?: string[]) {
  fake = createFakeGateway();
  stateDir = mkdtempSync(join(tmpdir(), "ftp-state-"));
  distDir = mkdtempSync(join(tmpdir(), "ftp-dist-"));
  writeFileSync(join(distDir, "index.html"), "<!doctype html><title>app</title>");
  mkdirSync(join(distDir, "sub"));
  writeFileSync(join(stateDir, "secret.txt"), "do not serve");
  writeFileSync(
    join(stateDir, "credential.json"),
    JSON.stringify({
      accessToken: "access-1",
      refreshToken: "refresh-1",
      deviceId: "fane-tasks-phone-server",
      refreshAfter: new Date(now + 3600_000).toISOString(),
      ...credential,
    }),
  );
  const config: Config = {
    allowedLogins: [LOGIN],
    ...(allowedHosts ? { allowedHosts } : {}),
    assistantId: "Fane-Cadet",
    gateway: "http://gateway.test",
    port: 0,
  };
  const fakeFetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    fake.handle(new Request(String(input), init))) as typeof fetch;
  handle = createServer({ config, stateDir, distDir, fetch: fakeFetch, now: () => now, log: () => {} });
}

function call(path: string, init: RequestInit & { login?: string | null } = {}) {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (init.login !== null) headers.set("tailscale-user-login", init.login ?? LOGIN);
  return handle(new Request(`http://127.0.0.1${path}`, { ...init, headers }));
}

beforeEach(() => {
  now = Date.now();
  setup();
});

test("the app's version and the name of its cache on the phone are the same number", () => {
  const app = readFileSync(join(import.meta.dir, "web", "app.js"), "utf8").match(/const APP_VERSION = "(\d+)"/)?.[1];
  const cache = readFileSync(join(import.meta.dir, "web", "sw.js"), "utf8").match(/fane-tasks-phone-v(\d+)/)?.[1];
  expect(app).toBeDefined();
  expect(cache).toBe(app);
});

describe("access", () => {
  test("refuses a request without a Tailscale login", async () => {
    expect((await call("/api/views/today", { login: null })).status).toBe(403);
    expect((await call("/", { login: null })).status).toBe(403);
  });

  test("refuses another Tailscale account", async () => {
    expect((await call("/api/views/today", { login: "someone@else.com" })).status).toBe(403);
  });

  test("health needs no login", async () => {
    expect((await call("/healthz", { login: null })).status).toBe(200);
  });
});

describe("address", () => {
  const at = (host: string, headers: Record<string, string> = {}) =>
    handle(
      new Request(`http://${host}/api/views/today`, {
        headers: { "tailscale-user-login": LOGIN, ...headers },
      }),
    );

  test("refuses a request addressed to another name, even with the login (DNS rebinding)", async () => {
    expect((await at("evil.example:7850")).status).toBe(421);
    expect((await at("127.0.0.1", { host: "evil.example:7850" })).status).toBe(421);
  });

  test("answers on the loopback names and on a configured tailnet name", async () => {
    expect((await at("127.0.0.1:7850")).status).toBe(200);
    expect((await at("localhost:7850")).status).toBe(200);
    expect((await at("My-Mac.tail1234.ts.net:8443")).status).toBe(421);
    setup({}, ["my-mac.tail1234.ts.net"]);
    expect((await at("My-Mac.tail1234.ts.net:8443")).status).toBe(200);
  });
});

describe("bad requests", () => {
  test("a body that is not a JSON object is refused, not a crash", async () => {
    for (const body of ["{not json", "[]", '"text"']) {
      expect((await call("/api/tasks/batch", { method: "POST", body })).status).toBe(400);
    }
    expect((await call("/api/tasks/batch", { method: "POST", body: '{"ops":[{"op":"constructor","ids":["a"]}]}' })).status).toBe(400);
  });

  test("an Idempotency-Key named like a built-in is just a key", async () => {
    const res = await call("/api/tasks", {
      method: "POST",
      headers: { "Idempotency-Key": "constructor" },
      body: JSON.stringify({ tasks: [{ title: "x" }] }),
    });
    expect(res.status).toBeLessThan(500);
  });
});

describe("cross-site writes", () => {
  test("refuses a write without a JSON body (a form or no-cors post from another site)", async () => {
    const res = await call("/api/tasks", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ tasks: [{ title: "injected" }] }),
    });
    expect(res.status).toBe(415);
    expect(fake.calls.length).toBe(0);
  });

  test("refuses a write another site started", async () => {
    const res = await call("/api/tasks/batch", {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site" },
      body: JSON.stringify({ ops: [{ op: "complete", ids: ["t_renew"] }] }),
    });
    expect(res.status).toBe(403);
    expect(fake.calls.length).toBe(0);
  });

  test("accepts the app's own writes", async () => {
    const res = await call("/api/tasks/batch", {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ ops: [{ op: "complete", ids: ["t_renew"] }] }),
    });
    expect(res.status).toBe(200);
  });
});

describe("forwarding", () => {
  test("forwards an allowed view with the server's token", async () => {
    const res = await call("/api/views/today");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { view: string };
    expect(body.view).toBe("today");
  });

  test("refuses calls outside the allowed list", async () => {
    for (const path of [
      "/api/views/search",
      "/api/views/completed",
      "/api/views/outline/x",
      "/api/settings",
      "/api/../conversations",
      "/api/tasks/x/restore",
      "/api/export",
    ]) {
      expect((await call(path)).status).toBe(404);
    }
    expect((await call("/api/tasks/t_renew", { method: "DELETE", body: "{}" })).status).toBe(404);
    expect(fake.calls.length).toBe(0);
  });

  test("forwards the outline: every project with its open cards as a tree", async () => {
    const res = await call("/api/views/outline?limit=500&query=x&project=secret");
    expect(res.status).toBe(200);
    expect(fake.calls[0]!.path).toBe("/v1/assistants/Fane-Cadet/todo/views/outline?limit=500");
    const body = (await res.json()) as {
      view: string;
      truncated: number;
      groups: { key: string; title: string; items: { depth: number; task: { id: string; number: number; status: string; parentId: string | null } }[] }[];
    };
    expect(body.view).toBe("outline");
    expect(body.truncated).toBe(0);
    // The tasks with no project first, then the projects in their order.
    expect(body.groups.map((g) => g.key).slice(0, 2)).toEqual(["prj_inbox", "prj_home"]);
    const items = body.groups.flatMap((g) => g.items);
    expect(items.every((i) => i.task.status !== "done" && i.task.status !== "cancelled")).toBe(true);
    expect(items.every((i) => typeof i.task.number === "number")).toBe(true);
    // A sub-task follows its parent, one level deeper.
    const work = body.groups.find((g) => g.key === "prj_work")!.items;
    const parent = work.findIndex((i) => i.task.id === "t_deck");
    expect(work[parent]!.depth).toBe(0);
    expect(work[parent + 1]!.task.parentId).toBe("t_deck");
    expect(work[parent + 1]!.depth).toBe(1);
    expect(Math.max(...items.map((i) => i.depth))).toBeGreaterThanOrEqual(2);
  });

  test("passes only known query parameters", async () => {
    await call("/api/views/upcoming?days=7&project=secret&limit=500");
    expect(fake.calls[0]!.path).toBe("/v1/assistants/Fane-Cadet/todo/views/upcoming?days=7&limit=500");
  });

  test("forwards a cancel", async () => {
    const res = await call("/api/tasks/batch", {
      method: "POST",
      body: JSON.stringify({ ops: [{ op: "cancel", ids: ["t_renew"] }], skip_missing: true }),
    });
    expect(res.status).toBe(200);
    expect(fake.calls.length).toBe(1);
  });

  test("forwards the reason of a cancel, and refuses a field it does not know", async () => {
    const res = await call("/api/tasks/batch", {
      method: "POST",
      body: JSON.stringify({ ops: [{ op: "cancel", ids: ["t_renew"], reason: "not_important" }], skip_missing: true }),
    });
    expect(res.status).toBe(200);
    expect(fake.calls.length).toBe(1);
    const bad = await call("/api/tasks/batch", {
      method: "POST",
      body: JSON.stringify({ ops: [{ op: "cancel", ids: ["t_renew"], cascade: true }], skip_missing: true }),
    });
    expect(bad.status).toBe(400);
    expect(fake.calls.length).toBe(1);
  });

  test("refuses batch operations other than complete, reopen, cancel, update and move", async () => {
    const res = await call("/api/tasks/batch", {
      method: "POST",
      body: JSON.stringify({ ops: [{ op: "delete", ids: ["t_renew"] }] }),
    });
    expect(res.status).toBe(400);
    expect(fake.calls.length).toBe(0);
  });

  test("allows a board column move, but not a project or parent move", async () => {
    const ok = await call("/api/tasks/batch", {
      method: "POST",
      body: JSON.stringify({ ops: [{ op: "move", ids: ["t_call"], column: "in_progress" }] }),
    });
    expect(ok.status).toBe(200);
    expect(fake.tasks.find((t) => t.id === "t_call")!.status).toBe("in_progress");
    for (const extra of [{ project: "prj_work" }, { parent_id: "t_deck" }]) {
      const res = await call("/api/tasks/batch", {
        method: "POST",
        body: JSON.stringify({ ops: [{ op: "move", ids: ["t_call"], column: "todo", ...extra }] }),
      });
      expect(res.status).toBe(400);
    }
  });

  test("forwards a board drop, refusing project or parent changes", async () => {
    const ok = await call("/api/tasks/move", {
      method: "POST",
      body: JSON.stringify({ ids: ["t_invoice"], column: "todo", priority: "asap", before_id: "t_late" }),
    });
    expect(ok.status).toBe(200);
    expect(fake.tasks.find((t) => t.id === "t_invoice")!.priorityLevelId).toBe("pl_asap");
    for (const extra of [{ project: "prj_work" }, { parent_id: "t_deck" }]) {
      const res = await call("/api/tasks/move", {
        method: "POST",
        body: JSON.stringify({ ids: ["t_invoice"], column: "todo", ...extra }),
      });
      expect(res.status).toBe(400);
    }
    const noColumn = await call("/api/tasks/move", { method: "POST", body: JSON.stringify({ ids: ["t_invoice"] }) });
    expect(noColumn.status).toBe(400);
  });

  test("forwards a board with its filter", async () => {
    const res = await call("/api/projects/all/board?window=next7&secret=1");
    expect(res.status).toBe(200);
    expect(fake.calls.at(-1)!.path).toBe("/v1/assistants/Fane-Cadet/todo/projects/all/board?window=next7");
  });

  test("answers 503 when Fane is unreachable", async () => {
    const failing = createServer({
      config: { allowedLogins: [LOGIN], assistantId: "Fane-Cadet", gateway: "http://x", port: 0 },
      stateDir,
      distDir,
      fetch: (() => Promise.reject(new Error("ECONNREFUSED"))) as unknown as typeof fetch,
      log: () => {},
    });
    const res = await failing(
      new Request("http://127.0.0.1/api/views/today", { headers: { "tailscale-user-login": LOGIN } }),
    );
    expect(res.status).toBe(503);
  });
});

describe("idempotent creates", () => {
  test("a replayed create is answered from memory, the task is made once", async () => {
    const init = {
      method: "POST",
      headers: { "Idempotency-Key": "k-1" },
      body: JSON.stringify({ tasks: [{ title: "Acheter du pain" }] }),
    };
    const first = await call("/api/tasks", init);
    const second = await call("/api/tasks", init);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.headers.get("idempotent-replay")).toBe("true");
    expect(await second.json()).toEqual(await first.json());
    expect(fake.tasks.filter((t) => t.title === "Acheter du pain").length).toBe(1);
  });

  test("the memory survives a restart and is private", async () => {
    await call("/api/tasks", {
      method: "POST",
      headers: { "Idempotency-Key": "k-2" },
      body: JSON.stringify({ tasks: [{ title: "Une fois" }] }),
    });
    const mode = statSync(join(stateDir, "idempotency.json")).mode & 0o777;
    expect(mode).toBe(0o600);
    const again = createServer({
      config: { allowedLogins: [LOGIN], assistantId: "Fane-Cadet", gateway: "http://gateway.test", port: 0 },
      stateDir,
      distDir,
      fetch: ((i: RequestInfo | URL, init?: RequestInit) => fake.handle(new Request(String(i), init))) as typeof fetch,
      log: () => {},
    });
    await again(
      new Request("http://127.0.0.1/api/tasks", {
        method: "POST",
        headers: { "tailscale-user-login": LOGIN, "Idempotency-Key": "k-2" },
        body: JSON.stringify({ tasks: [{ title: "Une fois" }] }),
      }),
    );
    expect(fake.tasks.filter((t) => t.title === "Une fois").length).toBe(1);
  });

  test("a ticked task ticked again stays one completion", async () => {
    const tick = () =>
      call("/api/tasks/batch", {
        method: "POST",
        body: JSON.stringify({ ops: [{ op: "complete", ids: ["t_run"] }], skip_missing: true }),
      });
    await tick();
    await tick();
    expect(fake.tasks.filter((t) => t.title === "Course à pied" && t.status === "todo").length).toBe(1);
  });
});

describe("credential", () => {
  test("refreshes on a 401 and retries, saving the new tokens privately", async () => {
    fake.expireToken("access-1");
    const res = await call("/api/views/today");
    expect(res.status).toBe(200);
    const saved = JSON.parse(readFileSync(join(stateDir, "credential.json"), "utf8"));
    expect(saved.accessToken).not.toBe("access-1");
    expect(saved.refreshToken).not.toBe("refresh-1");
    expect(statSync(join(stateDir, "credential.json")).mode & 0o777).toBe(0o600);
  });

  test("refreshes ahead of time once refreshAfter has passed", async () => {
    setup({ refreshAfter: new Date(now - 1000).toISOString() });
    await call("/api/projects");
    expect(fake.calls[0]!.path).toBe("/v1/guardian/refresh");
  });
});

describe("static files", () => {
  test("serves the app", async () => {
    const res = await call("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
  });

  test("pages carry a policy: scripts and calls to this server only", async () => {
    const policy = (await call("/")).headers.get("content-security-policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  test("never serves outside the build folder", async () => {
    for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/sub/../../etc/passwd"]) {
      expect((await call(path)).status).toBe(404);
    }
  });
});

test("the version shown in the app is the one in the cache name", async () => {
  const web = new URL("./web/", import.meta.url);
  const app = await Bun.file(new URL("app.js", web)).text();
  const sw = await Bun.file(new URL("sw.js", web)).text();
  const shown = /const APP_VERSION = "(\d+)";/.exec(app)?.[1];
  // Every script the app loads is kept on the phone, or it would not open offline.
  for (const m of app.matchAll(/from "\.(\/[\w.-]+\.js)"/g)) expect(sw).toContain(`"${m[1]}"`);
  const cached = /fane-tasks-phone-v(\d+)/.exec(sw)?.[1];
  expect(shown).toBeDefined();
  expect(shown).toBe(cached);
});

afterEach(() => {});
