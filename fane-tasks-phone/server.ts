/**
 * Fane Tasks phone — server.
 *
 * Serves the phone app (web/) and forwards its calls to Fane's Tasks API on
 * the gateway, with the server's own paired-device credential. Bound to
 * 127.0.0.1 only: Tailscale (`tailscale serve --https=8443`) is the way in,
 * and it stamps `Tailscale-User-Login` on every request, which must name an
 * allowed account.
 *
 * Only the calls the app makes are forwarded (see ROUTES): it is not a
 * general proxy to the assistant. A create carries an Idempotency-Key, so a
 * create replayed from the phone's offline queue is answered from memory
 * instead of making the task twice.
 *
 * State lives in ~/.local/share/fane-tasks-phone (FANE_TASKS_PHONE_STATE):
 * config.json, credential.json (0600, rotated in place) and
 * idempotency.json. See README.md for setup.
 */

import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";

export interface Config {
  /** Tailscale logins allowed to use the app. */
  allowedLogins: string[];
  assistantId: string;
  /**
   * Names this server answers to besides 127.0.0.1 and localhost: the Mac's
   * tailnet name, e.g. "my-mac.tail1234.ts.net". Without it the app only
   * works on the Mac itself.
   */
  allowedHosts?: string[];
  /** Gateway base, e.g. http://127.0.0.1:7830 */
  gateway: string;
  port: number;
}

export interface Credential {
  accessToken: string;
  refreshToken: string;
  deviceId: string;
  refreshAfter: string;
  [key: string]: unknown;
}

interface IdempotentAnswer {
  at: number;
  status: number;
  body: string;
}

export interface ServerDeps {
  config: Config;
  stateDir: string;
  distDir: string;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (message: string) => void;
}

/** How long a create's answer is kept for replays. */
const IDEMPOTENCY_TTL_MS = 7 * 24 * 3600 * 1000;
const ID = "[A-Za-z0-9_-]{1,80}";

/**
 * The forwarded calls: method, app path, and the Tasks path it maps to.
 * Anything else is refused before it reaches Fane.
 */
const ROUTES: { method: string; path: RegExp; to: (m: RegExpMatchArray) => string }[] = [
  // "outline": every project with its open cards as a tree (the Outline screen and its search).
  { method: "GET", path: /^\/api\/views\/(today|upcoming|inbox|someday|outline)$/, to: (m) => `views/${m[1]}` },
  { method: "GET", path: /^\/api\/projects$/, to: () => "projects" },
  { method: "GET", path: new RegExp(`^/api/projects/(${ID})/board$`), to: (m) => `projects/${m[1]}/board` },
  { method: "GET", path: /^\/api\/priority-levels$/, to: () => "priority-levels" },
  { method: "GET", path: new RegExp(`^/api/tasks/(${ID})$`), to: (m) => `tasks/${m[1]}` },
  { method: "PATCH", path: new RegExp(`^/api/tasks/(${ID})$`), to: (m) => `tasks/${m[1]}` },
  { method: "POST", path: /^\/api\/tasks$/, to: () => "tasks" },
  { method: "POST", path: /^\/api\/tasks\/batch$/, to: () => "tasks/batch" },
  { method: "POST", path: /^\/api\/tasks\/move$/, to: () => "tasks/move" },
];

/** Query parameters passed through to the views. */
const VIEW_PARAMS = new Set(["days", "limit", "includeDone", "window"]);
/** Batch operations the app may send, and the fields each may carry. */
const BATCH_OPS: Record<string, Set<string>> = {
  complete: new Set(["op", "ids"]),
  reopen: new Set(["op", "ids"]),
  // "Not doing this": the task is kept, struck out, and can be reopened.
  // A card made from a mail may say why: "wont_do" or "not_important".
  cancel: new Set(["op", "ids", "reason"]),
  update: new Set(["op", "ids", "set"]),
  // Board column changes only: no reparenting or project moves from the phone.
  move: new Set(["op", "ids", "column"]),
};
/** A board drop: column, priority band and position. No project or parent changes. */
const MOVE_FIELDS = new Set(["ids", "column", "priority", "before_id", "after_id"]);

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
};

/**
 * What the app's pages may do: load and call this server only. If task text
 * ever reached the page as markup, it could neither run a script from
 * elsewhere nor send the tasks anywhere. (Inline styles stay allowed: the
 * app sets colours with them.)
 */
const PAGE_HEADERS: Record<string, string> = {
  "Content-Security-Policy": [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Writes a file readable by its owner only, via a rename so a crash never leaves half a file. */
function writePrivate(path: string, content: string): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, content, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

export function createServer(deps: ServerDeps) {
  const { config, stateDir, distDir } = deps;
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m: string) => console.log(`[${new Date().toISOString()}] ${m}`));
  const credentialPath = join(stateDir, "credential.json");
  const idempotencyPath = join(stateDir, "idempotency.json");
  const distRoot = resolve(distDir);

  let credential: Credential = JSON.parse(readFileSync(credentialPath, "utf8"));
  let refreshing: Promise<void> | null = null;

  let answers: Record<string, IdempotentAnswer> = existsSync(idempotencyPath)
    ? JSON.parse(readFileSync(idempotencyPath, "utf8"))
    : {};
  /** Names a request may be addressed to (lower case, without the port). */
  const hosts = new Set(
    ["127.0.0.1", "localhost", ...(config.allowedHosts ?? [])].map((h) => h.toLowerCase()),
  );

  function saveAnswers(): void {
    const cutoff = now() - IDEMPOTENCY_TTL_MS;
    answers = Object.fromEntries(Object.entries(answers).filter(([, a]) => a.at >= cutoff));
    writePrivate(idempotencyPath, JSON.stringify(answers));
  }

  /** Rotates the credential with the gateway; one rotation at a time. */
  function refresh(): Promise<void> {
    refreshing ??= (async () => {
      try {
        const res = await doFetch(`${config.gateway}/v1/guardian/refresh`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${credential.accessToken}`,
          },
          body: JSON.stringify({
            refreshToken: credential.refreshToken,
            deviceId: credential.deviceId,
          }),
        });
        if (!res.ok) {
          throw new Error(`refresh answered ${res.status}`);
        }
        const rotated = (await res.json()) as Partial<Credential>;
        credential = { ...credential, ...rotated };
        writePrivate(credentialPath, JSON.stringify(credential));
        log("credential refreshed");
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  async function forward(method: string, path: string, query: string, body: string | null): Promise<Response> {
    if (now() >= Date.parse(credential.refreshAfter)) {
      await refresh().catch((err) => log(`refresh failed: ${String(err)}`));
    }
    const url = `${config.gateway}/v1/assistants/${encodeURIComponent(config.assistantId)}/todo/${path}${query}`;
    const send = () =>
      doFetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${credential.accessToken}`,
          ...(body !== null ? { "Content-Type": "application/json" } : {}),
        },
        body,
      });
    let res = await send();
    if (res.status === 401) {
      await refresh();
      res = await send();
    }
    return res;
  }

  async function api(req: Request, url: URL): Promise<Response> {
    const route = ROUTES.find((r) => r.method === req.method && r.path.test(url.pathname));
    if (!route) {
      return json({ error: "not_allowed" }, 404);
    }
    const match = url.pathname.match(route.path)!;
    const params = new URLSearchParams();
    for (const [k, v] of url.searchParams) {
      if (VIEW_PARAMS.has(k)) params.set(k, v);
    }
    const query = params.size ? `?${params}` : "";
    const body = req.method === "GET" ? null : await req.text();

    let sent: unknown = null;
    if (body !== null) {
      try {
        sent = JSON.parse(body);
      } catch {
        return json({ error: "bad_json" }, 400);
      }
      if (typeof sent !== "object" || sent === null || Array.isArray(sent)) {
        return json({ error: "bad_json" }, 400);
      }
    }

    if (route.to(match) === "tasks/batch" && body !== null) {
      const ops = (sent as { ops?: Record<string, unknown>[] }).ops ?? [];
      if (!Array.isArray(ops) || !ops.every((o) => typeof o === "object" && o !== null)) {
        return json({ error: "op_not_allowed" }, 400);
      }
      const allowed = (o: Record<string, unknown>) => {
        const fields = Object.hasOwn(BATCH_OPS, String(o.op)) ? BATCH_OPS[String(o.op)] : undefined;
        return !!fields && Object.keys(o).every((k) => fields.has(k));
      };
      if (!ops.every(allowed)) {
        return json({ error: "op_not_allowed" }, 400);
      }
    }

    if (route.to(match) === "tasks/move" && body !== null) {
      const move = sent as Record<string, unknown>;
      if (!Object.keys(move).every((k) => MOVE_FIELDS.has(k)) || typeof move.column !== "string") {
        return json({ error: "move_not_allowed" }, 400);
      }
    }

    const key = req.method === "POST" ? req.headers.get("idempotency-key") : null;
    if (key && Object.hasOwn(answers, key)) {
      const a = answers[key]!;
      return new Response(a.body, {
        status: a.status,
        headers: { "Content-Type": "application/json", "Idempotent-Replay": "true" },
      });
    }

    let res: Response;
    try {
      res = await forward(req.method, route.to(match), query, body);
    } catch (err) {
      log(`Fane unreachable: ${String(err)}`);
      return json({ error: "fane_unreachable" }, 503);
    }
    const text = await res.text();
    if (key && res.ok && key !== "__proto__") {
      answers[key] = { at: now(), status: res.status, body: text };
      saveAnswers();
    }
    return new Response(text, {
      status: res.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  async function file(url: URL): Promise<Response> {
    let rel: string;
    try {
      rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
    } catch {
      return new Response("Not found", { status: 404 });
    }
    const full = resolve(distRoot, normalize(rel));
    if (full !== distRoot && !full.startsWith(distRoot + sep)) {
      return new Response("Not found", { status: 404 });
    }
    const f = Bun.file(full);
    if (!(await f.exists())) {
      return new Response("Not found", { status: 404 });
    }
    return new Response(f, {
      headers: {
        "Content-Type": TYPES[extname(full)] ?? "application/octet-stream",
        "Cache-Control": "no-cache",
        ...PAGE_HEADERS,
      },
    });
  }

  const lastSeen = new Map<string, { what: string; at: number }>();

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/healthz") {
      return json({ ok: true });
    }
    // The address the request was sent to must be this server's. A web page
    // elsewhere can point its own name at 127.0.0.1 (DNS rebinding) and would
    // then be free to add the login header below; its name is not ours.
    const host = (req.headers.get("host") ?? url.host).toLowerCase().replace(/:\d+$/, "");
    if (!hosts.has(host)) {
      log(`refused a request addressed to "${host.slice(0, 80)}"`);
      return json({ error: "wrong_host" }, 421);
    }
    const login = req.headers.get("tailscale-user-login");
    if (!login || !config.allowedLogins.includes(login)) {
      return json({ error: "forbidden" }, 403);
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      // Another site's page open on the phone could post here: the browser
      // would add Tailscale's login. A JSON body forces a CORS preflight,
      // which this server never answers, and Sec-Fetch-Site names the origin.
      const site = req.headers.get("sec-fetch-site");
      if (site && site !== "same-origin") {
        return json({ error: "cross_site" }, 403);
      }
      if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
        return json({ error: "json_only" }, 415);
      }
    }
    // Which copy of the app each device runs: the phone keeps its own copy,
    // so a new version only shows once the phone has fetched it.
    const ua = req.headers.get("user-agent") ?? "";
    const device = /iPhone|iPad/.test(ua) ? "iPhone" : /Macintosh/.test(ua) ? "Mac" : "other";
    if (url.pathname.startsWith("/api/")) {
      const seen = `${device} runs app ${req.headers.get("x-app-version") ?? "before v13"}`;
      if (lastSeen.get(device)?.what !== seen || Date.now() - lastSeen.get(device)!.at > 600_000) {
        lastSeen.set(device, { what: seen, at: Date.now() });
        log(seen);
      }
      return api(req, url);
    }
    if (req.method !== "GET") {
      return json({ error: "not_allowed" }, 405);
    }
    log(`${device} fetched ${url.pathname}`);
    return file(url);
  };
}

export function defaultStateDir(): string {
  return process.env.FANE_TASKS_PHONE_STATE ?? join(homedir(), ".local/share/fane-tasks-phone");
}

if (import.meta.main) {
  const stateDir = defaultStateDir();
  const config: Config = JSON.parse(readFileSync(join(stateDir, "config.json"), "utf8"));
  const handle = createServer({
    config,
    stateDir,
    distDir: join(import.meta.dir, "web"),
  });
  const server = Bun.serve({ hostname: "127.0.0.1", port: config.port, fetch: handle });
  console.log(`Fane Tasks phone on http://127.0.0.1:${server.port}`);
}
