// Fane Tasks phone — the app.
//
// Offline-first: every view Fane last sent is kept in IndexedDB and shown at
// once; changes (add, tick, edit) go into an outbox that is sent in order
// whenever Fane can be reached. A create carries its outbox id as an
// Idempotency-Key, so a create sent twice makes one task; a tick sent twice
// is harmless (completing a done task does nothing).

import { filterOutline } from "./search.js";

const VIEWS = [
  { key: "today", label: "Today", icon: "sun", query: "?limit=500" },
  { key: "upcoming", label: "Next 7", icon: "calendar", query: "?days=7&limit=500" },
  { key: "inbox", label: "Inbox", icon: "inbox", query: "?limit=500" },
  { key: "someday", label: "Someday", icon: "moon", query: "?limit=500" },
];
/** The tabs: the views above, then the boards. */
const NAV = [...VIEWS, { key: "boards", label: "Boards", icon: "columns" }];
/**
 * The Outline: every open card under its project, sub-tasks nested, with a
 * search. Not a tab: it opens from the top bar (and from #/outline). Fane
 * sends at most 500 cards for a view.
 */
const OUTLINE = { key: "outline", label: "Outline", icon: "search", query: "?limit=500" };
/** Every view kept on the phone: the tabs' lists, then the outline. */
const SAVED_VIEWS = [...VIEWS, OUTLINE];
const BOARD_WINDOWS = [
  { key: "", label: "All dates" },
  { key: "next7", label: "Next 7 days" },
  { key: "unplanned", label: "No date" },
];
/** What a board's columns are: Fane's status columns, or the priority levels. */
const BOARD_GROUPS = [
  { key: "status", label: "Status" },
  { key: "priority", label: "Priority" },
];
const DURATIONS = [15, 30, 60, 120];
const POLL_MS = 30_000;
/** How long a tick waits before it is sent: as long as its Undo is offered. */
const UNDO_MS = 4500;

const ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  pause: '<circle cx="12" cy="12" r="10"/><path d="M10 15V9M14 15V9"/>',
  circle: '<circle cx="12" cy="12" r="9"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  play: '<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4Z"/>',
};
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const $ = (sel) => document.querySelector(sel);

// ---------- links ----------
// Only addresses that open a page or a mail become tappable (as in Fane).
const SAFE_URL = /^(https?:\/\/|mailto:)/i;
const URL_IN_TEXT = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"]+)/g;

/** A long address shown short: its site and the start of its path. */
function shortUrl(url) {
  try {
    const u = new URL(url);
    const rest = (u.pathname === "/" ? "" : u.pathname) + u.search;
    return u.host.replace(/^www\./, "") + (rest.length > 28 ? `${rest.slice(0, 27)}…` : rest);
  } catch {
    return url;
  }
}

function anchor(url, label) {
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
}

/** Notes as text with tappable links: bare addresses and [label](address). */
function linkify(text) {
  let html = "";
  let at = 0;
  for (const m of String(text ?? "").matchAll(URL_IN_TEXT)) {
    html += esc(text.slice(at, m.index));
    if (m[2]) {
      html += anchor(m[2], m[1]);
    } else {
      // Punctuation that ends the sentence is not part of the address.
      const url = m[3].replace(/[.,;:!?)\]]+$/, "");
      html += anchor(url, shortUrl(url)) + esc(m[3].slice(url.length));
    }
    at = m.index + m[0].length;
  }
  return html + esc(String(text ?? "").slice(at));
}

/** Where a stored link opens, or null when it has nowhere to go from the phone. */
function linkTarget(link) {
  if (link.url && SAFE_URL.test(link.url.trim())) return link.url.trim();
  // A message known by its Message-ID opens in the Mail app (iPhone or Mac).
  if (link.kind === "email" && link.provider === "apple_mail" && link.externalId) {
    return `message://%3C${encodeURIComponent(link.externalId.replace(/^<|>$/g, ""))}%3E`;
  }
  return null;
}

function linksHtml(links) {
  const items = links
    .map((l) => ({ l, to: linkTarget(l) }))
    .filter((x) => x.to)
    .map(
      ({ l, to }) =>
        `<a class="chip link-chip" href="${esc(to)}" ${to.startsWith("message:") ? "" : 'target="_blank" rel="noopener noreferrer"'}>${icon(l.kind === "email" ? "mail" : "link")}<span>${esc(l.title && l.title !== "Source email" ? l.title : l.kind === "email" ? "Open in Mail" : shortUrl(to))}</span></a>`,
    );
  return items.length ? `<span class="label">Links</span><div class="chips links">${items.join("")}</div>` : "";
}

// ---------- dates ----------
function isoDay(offset = 0, from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const todayIso = () => state.views.today?.today ?? isoDay(0);
const asDate = (iso) => new Date(`${iso}T12:00:00`);
const daysFrom = (iso) => Math.round((asDate(iso) - asDate(todayIso())) / 86_400_000);
const fmt = (iso, opts) => asDate(iso).toLocaleDateString("en-GB", opts);
function relDay(iso) {
  const n = daysFrom(iso);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  if (n > 1 && n < 7) return fmt(iso, { weekday: "long" });
  return fmt(iso, { weekday: "short", day: "numeric", month: "short" });
}
function minutes(m) {
  if (!m) return "";
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? (r ? `${h} h ${r}` : `${h} h`) : `${r} min`;
}

// ---------- storage ----------
let dbPromise;
function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("fane-tasks-phone", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("cache");
      req.result.createObjectStore("outbox", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
async function tx(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}
const idb = {
  get: (s, k) => tx(s, "readonly", (st) => st.get(k)),
  put: (s, v, k) => tx(s, "readwrite", (st) => (k === undefined ? st.put(v) : st.put(v, k))),
  del: (s, k) => tx(s, "readwrite", (st) => st.delete(k)),
  all: (s) => tx(s, "readonly", (st) => st.getAll()),
};

// ---------- state ----------
const state = {
  view: "today",
  /** The tab shown before the outline was opened: where its "Back" goes. */
  backTo: "today",
  /** The outline's search text, kept while a card is open and between visits. */
  outlineQuery: "",
  /** The server in front of Fane is older than this page and has no outline to give. */
  outlineMissing: false,
  views: {},
  /** Boards seen, by "projectId|window"; the one shown is state.board. */
  boards: {},
  board: { project: localStorage.getItem("board.project") || "all", window: localStorage.getItem("board.window") || "",
    group: localStorage.getItem("board.group") === "priority" ? "priority" : "status",
  },
  projects: [],
  levels: [],
  outbox: [],
  /** taskId → "done" | "open": ticks made here, shown until Fane's answer replaces them. */
  marks: new Map(),
  online: true,
  syncing: false,
  syncedAt: null,
  forbidden: false,
  loaded: false,
};
let seq = 0;

async function loadCache() {
  for (const v of SAVED_VIEWS) state.views[v.key] = (await idb.get("cache", `view:${v.key}`)) ?? null;
  state.projects = (await idb.get("cache", "projects")) ?? [];
  state.levels = (await idb.get("cache", "levels")) ?? [];
  state.syncedAt = (await idb.get("cache", "syncedAt")) ?? null;
  state.boards = (await idb.get("cache", "boards")) ?? {};
  await loadOutbox();
  state.loaded = true;
}
async function loadOutbox() {
  state.outbox = ((await idb.all("outbox")) ?? []).sort((a, b) => a.seq - b.seq);
}

// ---------- network ----------
class HttpError extends Error {
  constructor(status, body) {
    super(`HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}
/** Sent with each request, so the Mac's log shows which copy a phone runs. Keep in step with sw.js. */
// Shown at the top of the app; the same number as the cache name in sw.js
// (server.test.ts checks they match). Raise both with every phone change.
const APP_VERSION = "28";
async function api(path, init = {}) {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "X-App-Version": APP_VERSION, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new HttpError(res.status, body);
  return body;
}
/** A 4xx Fane will never accept: drop the change rather than block the queue. */
const isRejected = (err) => err instanceof HttpError && [400, 404, 409, 422].includes(err.status);

async function sendOp(op) {
  if (op.kind === "create") {
    return api("/tasks", { method: "POST", headers: { "Idempotency-Key": op.id }, body: JSON.stringify(op.body) });
  }
  if (op.kind === "complete" || op.kind === "reopen" || op.kind === "cancel") {
    return api("/tasks/batch", {
      method: "POST",
      // A cancelled card made from a mail says why (see cancelTask).
      body: JSON.stringify({ ops: [{ op: op.kind, ids: [op.taskId], ...(op.kind === "cancel" && op.reason ? { reason: op.reason } : {}) }], skip_missing: true }),
    });
  }
  if (op.kind === "move") {
    return api("/tasks/batch", {
      method: "POST",
      body: JSON.stringify({ ops: [{ op: "move", ids: [op.taskId], column: op.column }], skip_missing: true }),
    });
  }
  if (op.kind === "boardmove") {
    const body = { ids: [op.taskId], column: op.column };
    if ("priority" in op) body.priority = op.priority;
    if (op.before_id) body.before_id = op.before_id;
    if (op.after_id) body.after_id = op.after_id;
    return api("/tasks/move", { method: "POST", body: JSON.stringify(body) });
  }
  if (op.kind === "update") {
    return api(`/tasks/${encodeURIComponent(op.taskId)}`, { method: "PATCH", body: JSON.stringify({ set: op.set }) });
  }
  throw new Error(`unknown op ${op.kind}`);
}

let draining = null;
function drain() {
  draining ??= (async () => {
    try {
      await loadOutbox();
      while (state.outbox.length) {
        const op = state.outbox[0];
        try {
          await sendOp(op);
        } catch (err) {
          if (!isRejected(err)) throw err;
          toast(`Fane refused a change${op.label ? ` (${op.label})` : ""}; it was dropped.`);
        }
        await idb.del("outbox", op.id);
        state.outbox.shift();
      }
    } finally {
      draining = null;
    }
  })();
  return draining;
}

let syncPromise = null;
let syncAgain = false;
/** Sends waiting changes, then reloads the views. A call made mid-sync runs once more after it. */
function sync() {
  if (syncPromise) {
    syncAgain = true;
    return syncPromise;
  }
  syncPromise = (async () => {
    state.syncing = true;
    renderTop();
    try {
      await drain();
      const [views, outline, projects, levels] = await Promise.all([
        Promise.all(VIEWS.map((v) => api(`/views/${v.key}${v.query}`))),
        fetchOutline(),
        api("/projects"),
        api("/priority-levels"),
        fetchBoard(),
      ]);
      VIEWS.forEach((v, i) => (state.views[v.key] = views[i]));
      state.views.outline = outline;
      state.projects = projects.projects.filter((p) => !p.archivedAt);
      state.levels = levels.levels.slice().sort((a, b) => a.rank - b.rank);
      state.syncedAt = Date.now();
      state.online = true;
      state.forbidden = false;
      settleMarks();
      for (const v of SAVED_VIEWS) await idb.put("cache", state.views[v.key], `view:${v.key}`);
      await idb.put("cache", state.projects, "projects");
      await idb.put("cache", state.levels, "levels");
      await idb.put("cache", state.syncedAt, "syncedAt");
      await idb.put("cache", state.boards, "boards");
    } catch (err) {
      state.forbidden = err instanceof HttpError && err.status === 403;
      state.online = false;
    } finally {
      state.syncing = false;
      syncPromise = null;
      await loadOutbox();
      render();
    }
    if (syncAgain && state.online) {
      syncAgain = false;
      await sync();
    }
    syncAgain = false;
  })();
  return syncPromise;
}

/** Forget ticks Fane now reflects; keep those still waiting in the outbox. */
function settleMarks() {
  const waiting = new Set(state.outbox.filter((o) => o.kind === "complete" || o.kind === "reopen" || o.kind === "cancel").map((o) => o.taskId));
  for (const id of [...state.marks.keys()]) if (!waiting.has(id)) state.marks.delete(id);
}

/**
 * Loads the outline. A server started before this page was installed refuses
 * the call (404): the rest of the app must keep working, so the saved copy,
 * if any, stays and the Outline screen says what is wrong.
 */
async function fetchOutline() {
  try {
    const outline = await api(`/views/${OUTLINE.key}${OUTLINE.query}`);
    state.outlineMissing = false;
    return outline;
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 404) throw err;
    state.outlineMissing = true;
    return state.views.outline ?? null;
  }
}

const boardKey = () => `${state.board.project}|${state.board.window}`;

/** Loads the board shown; a project that no longer exists falls back to all projects. */
async function fetchBoard() {
  const { project, window } = state.board;
  try {
    state.boards[boardKey()] = await api(
      `/projects/${encodeURIComponent(project)}/board${window ? `?window=${window}` : ""}`,
    );
  } catch (err) {
    if (err instanceof HttpError && err.status === 404 && project !== "all") {
      setBoard({ project: "all" });
      return fetchBoard();
    }
    throw err;
  }
}

function setBoard(change) {
  Object.assign(state.board, change);
  localStorage.setItem("board.project", state.board.project);
  localStorage.setItem("board.window", state.board.window);
  localStorage.setItem("board.group", state.board.group);
}

let syncTimer = null;
function syncSoon(ms = 300) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, ms);
}

async function enqueue(op) {
  const full = { id: crypto.randomUUID(), seq: Date.now() * 1000 + (seq++ % 1000), ...op };
  await idb.put("outbox", full);
  await loadOutbox();
  return full;
}

// ---------- actions ----------
async function tick(taskId) {
  const pendingCreate = state.outbox.find((o) => o.kind === "create" && o.id === taskId);
  if (pendingCreate) {
    await idb.del("outbox", pendingCreate.id);
    await loadOutbox();
    toast("Removed before it reached Fane.");
    render();
    return;
  }
  const done = isDone(taskId);
  const opposite = state.outbox.find((o) => o.taskId === taskId && o.kind === (done ? "complete" : "reopen"));
  state.marks.set(taskId, done ? "open" : "done");
  if (opposite) {
    await idb.del("outbox", opposite.id);
    await loadOutbox();
  } else {
    await enqueue({ kind: done ? "reopen" : "complete", taskId, label: findTask(taskId)?.title });
  }
  render();
  if (!done) toast("Done", { undo: () => reopen(taskId) });
  syncSoon(UNDO_MS);
}

/**
 * "Not doing this": the task is cancelled in Fane (kept, not deleted) and leaves the lists.
 * A card made from a mail carries a reason: "wont_do" (the mail mattered) or
 * "not_important" (it did not, after all). The mail plugin reads it.
 */
async function cancelTask(taskId, reason) {
  const pendingCreate = state.outbox.find((o) => o.kind === "create" && o.id === taskId);
  if (pendingCreate) return tick(taskId);
  for (const o of state.outbox.filter((x) => x.taskId === taskId && (x.kind === "complete" || x.kind === "reopen"))) {
    await idb.del("outbox", o.id);
  }
  await loadOutbox();
  state.marks.set(taskId, "done");
  await enqueue({ kind: "cancel", taskId, label: findTask(taskId)?.title, ...(reason ? { reason } : {}) });
  render();
  toast("Cancelled", { undo: () => reopen(taskId) });
  syncSoon(UNDO_MS);
}

/** Undo of a tick or a cancel: drop it if not yet sent, otherwise reopen the task in Fane. */
async function reopen(taskId) {
  const pending = state.outbox.find((o) => o.taskId === taskId && (o.kind === "complete" || o.kind === "cancel"));
  state.marks.set(taskId, "open");
  if (pending) {
    await idb.del("outbox", pending.id);
    await loadOutbox();
  } else {
    await enqueue({ kind: "reopen", taskId, label: findTask(taskId)?.title });
  }
  render();
  syncSoon(300);
}

function isDone(taskId) {
  const mark = state.marks.get(taskId);
  if (mark) return mark === "done";
  const t = findTask(taskId);
  return !!t && (t.status === "done" || t.status === "cancelled");
}

function findSummary(taskId) {
  for (const v of SAVED_VIEWS) {
    for (const g of state.views[v.key]?.groups ?? []) {
      const hit = g.items.find((i) => i.task.id === taskId);
      if (hit) return hit;
    }
  }
  for (const b of [state.boards[boardKey()], ...Object.values(state.boards)]) {
    for (const c of b?.columns ?? []) {
      const hit = c.items.find((i) => i.task.id === taskId);
      if (hit) return hit;
    }
  }
  return null;
}

/** The board column a task is in, counting a move still waiting to be sent. */
function columnOf(taskId) {
  const moves = state.outbox.filter((o) => (o.kind === "move" || o.kind === "boardmove") && o.taskId === taskId);
  if (moves.length) return moves.at(-1).column;
  const board = state.boards[boardKey()];
  return board?.columns.find((c) => c.items.some((i) => i.task.id === taskId))?.key ?? null;
}
const findTask = (taskId) => withEdits(findSummary(taskId)?.task) ?? null;

/** A task with the edits still waiting in the outbox applied. */
function withEdits(task) {
  if (!task) return task;
  let t = task;
  for (const op of state.outbox) {
    if (op.kind !== "update" || op.taskId !== task.id) continue;
    const s = op.set;
    t = {
      ...t,
      ...("title" in s ? { title: s.title } : {}),
      ...("notes" in s ? { notes: s.notes } : {}),
      ...("do_on" in s ? { doOn: s.do_on } : {}),
      ...("due_on" in s ? { dueOn: s.due_on } : {}),
      ...("someday" in s ? { someday: s.someday ? 1 : 0 } : {}),
      ...("estimate_minutes" in s ? { estimateMinutes: s.estimate_minutes } : {}),
      ...("status" in s ? { status: s.status } : {}),
    };
  }
  return t;
}

// ---------- rendering ----------
let renderLater = false;
function render() {
  if (drag) {
    // A re-render would replace the card being dragged.
    renderLater = true;
    return;
  }
  renderTop();
  renderMain();
  renderNav();
}

function renderTop() {
  const waiting = state.outbox.length;
  let cls = "";
  let text = "Up to date";
  if (state.syncing) {
    cls = "busy";
    text = "Syncing…";
  } else if (!state.online) {
    cls = "offline";
    text = waiting ? `Offline · ${waiting} waiting` : "Offline";
  } else if (waiting) {
    cls = "waiting";
    text = `${waiting} waiting`;
  }
  if (state.syncing && !state.online) cls = "offline busy";
  $("#top").innerHTML = `
    <div class="brand"><span class="brand-icon">${icon("check")}</span><span class="brand-name">Fane Tasks</span><span class="brand-version">v${APP_VERSION}</span></div>
    <div class="top-actions">
      <button class="top-btn" data-action="outline" type="button" aria-label="Search and outline: every open card" ${state.view === "outline" ? 'aria-current="page"' : ""}>${icon("search")}</button>
      <button class="sync ${cls}" data-action="sync" type="button" aria-label="Sync now: ${esc(text)}"><span class="dot"></span>${esc(text)}</button>
    </div>`;

  const banner = $("#banner");
  if (state.forbidden) {
    banner.className = "banner error";
    banner.textContent = "This app only opens for your own Tailscale account.";
    banner.hidden = false;
  } else if (!state.online && !state.syncing) {
    banner.className = "banner";
    banner.textContent = state.syncedAt
      ? `Fane can't be reached. Showing your saved copy from ${new Date(state.syncedAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}. Changes are kept and sent later.`
      : "Fane can't be reached and nothing is saved on this phone yet.";
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
  // The outline's search bar sticks below the top bar and this banner.
  document.documentElement.style.setProperty("--banner-h", `${banner.hidden ? 0 : banner.offsetHeight}px`);
}

function openCount(viewKey) {
  const v = state.views[viewKey];
  if (!v) return 0;
  let n = 0;
  for (const g of v.groups) {
    // Waiting tasks are not "to do": the Today badge leaves them out.
    if (viewKey === "today" && g.key === "waiting") continue;
    for (const i of g.items) if (!isDone(i.task.id)) n++;
  }
  return n + pendingCreates(viewKey).length;
}

function renderNav() {
  $("#nav").innerHTML = NAV.map((v) => {
    const n = v.key === "today" || v.key === "inbox" ? openCount(v.key) : 0;
    return `<button class="nav-btn" type="button" data-action="view" data-view="${v.key}" ${state.view === v.key ? 'aria-current="page"' : ""}>
      ${icon(v.icon)}<span>${v.label}</span>${n ? `<span class="n">${n}</span>` : ""}</button>`;
  }).join("");
  $("#fab").innerHTML = icon("plus");
}

function projectOf(id) {
  return state.projects.find((p) => p.id === id);
}

/** The open statuses, as the guardian names them. */
const STATUS_LABELS = { todo: "To do", in_progress: "Doing", waiting: "Waiting" };
const STATUS_ICONS = { todo: "circle", in_progress: "play", waiting: "pause" };

function rowHtml(item, opts = {}) {
  const t = withEdits(item.task);
  const done = isDone(t.id);
  const meta = [];
  // In the outline a card shows its number (the search finds it by it) and
  // sits under its parent, so the parent is not named again.
  if (opts.outline && t.number != null) meta.push(`<span class="row-no">#${esc(String(t.number))}</span>`);
  if (item.pending) meta.push(`<span class="pending">${icon("clock")}Waiting to reach Fane</span>`);
  if (item.parentTitle && !opts.outline) meta.push(`<span>↳ ${esc(item.parentTitle)}</span>`);
  if (!opts.hideProject && item.project && !item.project.isInbox) {
    meta.push(`<span><i class="pdot" style="background:${esc(item.project.color ?? "#b9ae9b")}"></i>${esc(item.project.name)}</span>`);
  }
  if (t.dueOn) {
    const n = daysFrom(t.dueOn);
    const cls = n <= 0 ? "hot" : n <= 2 ? "soon" : "";
    const label =
      n < 0 ? `Overdue · ${fmt(t.dueOn, { day: "numeric", month: "short" })}`
      : n <= 1 ? `Due ${relDay(t.dueOn).toLowerCase()}`
      : `Due ${relDay(t.dueOn)}`;
    meta.push(`<span class="due ${cls}">${label}</span>`);
  }
  if (opts.showDo && t.doOn && !t.someday) meta.push(`<span>${icon("calendar")}${esc(relDay(t.doOn))}</span>`);
  if (opts.sticker) meta.unshift(`<span class="badge sticker" style="--c:${esc(opts.sticker.color)}">${esc(opts.sticker.name)}</span>`);
  else if (item.priority) meta.push(`<span class="badge" style="color:${esc(item.priority.color)}">${esc(item.priority.name)}</span>`);
  // Every open task shows its status, To do included, except on a board,
  // where the column or the card's sticker already says it.
  if (!opts.board && !done && STATUS_LABELS[t.status]) {
    meta.push(`<span class="status st-${esc(t.status)}">${icon(STATUS_ICONS[t.status])}${STATUS_LABELS[t.status]}</span>`);
  }
  if (t.estimateMinutes) meta.push(`<span>${icon("clock")}${minutes(t.estimateMinutes)}</span>`);
  if (item.recurring) meta.push(`<span>${icon("repeat")}</span>`);
  if (item.progress) meta.push(`<span>${icon("list")}${item.progress.done}/${item.progress.total}</span>`);
  if (item.hasEmailLink) meta.push(`<span>${icon("mail")}</span>`);
  // Fane refuses to close a task whose sub-tasks are open: in the outline,
  // where those tasks show, their tick is off rather than a change that is
  // sent and dropped. The card (tap the title) still opens.
  const locked = !!opts.outline && !done && item.openDescendants > 0;
  const depth = opts.outline ? Math.min(Math.max(item.depth ?? 0, 0), 5) : 0;
  return `<li class="task ${done ? "done" : ""} ${item.depth ? "child" : ""} ${item.context ? "context" : ""}" data-id="${esc(t.id)}" ${depth ? `style="--depth:${depth}"` : ""}>
    <button class="check" type="button" data-action="tick" data-id="${esc(t.id)}" aria-pressed="${done}" ${locked ? "disabled" : ""} aria-label="${locked ? "Has open sub-tasks, finish them first" : done ? "Mark not done" : "Mark done"}: ${esc(t.title)}" ${item.priority?.color ? `style="--prio:${esc(item.priority.color)}"` : ""}>
      <span class="ring">${icon("check")}</span></button>
    <button class="task-body" type="button" data-action="open" data-id="${esc(t.id)}" ${item.pending ? "disabled" : ""}>
      <span class="task-title">${esc(t.title)}</span><span class="task-meta">${meta.join("")}</span></button>
  </li>`;
}

function card(title, items, { accent = "", headClass = "", dot = null, hideProject = false, showDo = false } = {}) {
  if (!items.length) return "";
  return `<section class="card ${accent}">
    <h2 class="card-header ${headClass}">${dot ? `<i class="pdot" style="background:${esc(dot)}"></i>` : ""}${esc(title)}<span class="count">${items.length}</span></h2>
    <ul class="tasks">${items.map((i) => rowHtml(i, { hideProject, showDo })).join("")}</ul></section>`;
}

/**
 * Tasks added here that Fane hasn't confirmed yet, shown where they will
 * land: those of a view, or all of them (no view given) for the outline.
 */
function pendingCreates(viewKey) {
  return state.outbox
    .filter((o) => o.kind === "create" && (viewKey === undefined || o.view === viewKey))
    .map((o) => ({
      pending: true,
      task: { id: o.id, title: o.body.tasks[0].title, doOn: o.body.tasks[0].do_on ?? null, dueOn: null, someday: o.body.tasks[0].someday ? 1 : 0, status: "todo" },
      project: projectOf(o.body.project) ?? null,
      priority: state.levels.find((l) => l.key === o.body.tasks[0].priority) ?? null,
    }));
}

function header(eyebrow, title, subtitle) {
  return `<div class="page-header"><div class="eyebrow">${esc(eyebrow)}</div><h1 class="page-title">${esc(title)}</h1>${subtitle ? `<p class="page-subtitle">${esc(subtitle)}</p>` : ""}</div>`;
}

function empty(iconName, big, text) {
  return `<div class="empty-state">${icon(iconName)}<span class="big">${esc(big)}</span>${esc(text)}</div>`;
}

function renderMain() {
  const main = $("#main");
  if (!state.loaded) {
    main.innerHTML = "";
    return;
  }
  const today = todayIso();
  const eyebrow = fmt(today, { weekday: "long", day: "numeric", month: "long" });
  if (state.view === "outline") {
    renderOutline(main);
    return;
  }
  if (state.view === "boards") {
    const left = main.querySelector(".board")?.scrollLeft ?? 0;
    const shown = `${boardKey()}|${state.board.group}`;
    const sameBoard = main.dataset.board === shown;
    main.innerHTML = boardHtml();
    main.dataset.board = shown;
    if (sameBoard) main.querySelector(".board")?.scrollTo({ left });
    // Keep the chosen date chip in sight when the row is wider than the screen.
    const active = main.querySelector('.chip-scroll [data-action="board-window"][aria-pressed="true"]');
    const row = active?.parentElement;
    if (row && active.offsetLeft + active.offsetWidth > row.clientWidth) row.scrollTo({ left: row.scrollWidth });
    return;
  }
  const v = state.views[state.view];
  const pend = pendingCreates(state.view);
  if (!v && !pend.length) {
    main.innerHTML =
      header(eyebrow, VIEWS.find((x) => x.key === state.view).label, "") +
      empty("clock", state.online ? "Loading…" : "Nothing saved yet", state.online ? "" : "Open the app once while connected to Tailscale.");
    return;
  }
  const groups = v?.groups ?? [];
  let html = "";

  if (state.view === "today") {
    const all = groups.flatMap((g) => g.items);
    // Waiting tasks (blocked on someone else) are shown apart and are not "to do".
    const open = groups
      .filter((g) => g.key !== "waiting")
      .flatMap((g) => g.items)
      .filter((i) => !isDone(i.task.id));
    const waitingCount = (groups.find((g) => g.key === "waiting")?.items ?? []).length;
    const planned = open.reduce((n, i) => n + (i.task.estimateMinutes ?? 0), 0);
    const sub = `${open.length + pend.length} to do${waitingCount ? ` · ${waitingCount} waiting` : ""}${planned ? ` · ${minutes(planned)} planned` : ""}`;
    html += header(eyebrow, "Today", sub);
    html += card("Just added", pend, { accent: "accent-gold" });
    const by = Object.fromEntries(groups.map((g) => [g.key, g.items]));
    html += card("Overdue", by.overdue ?? [], { accent: "accent-coral", headClass: "coral" });
    html += card("Today", by.today ?? [], { accent: "accent-sage" });
    html += card("Waiting", by.waiting ?? [], { accent: "accent-muted", showDo: true });
    html += card("Carried over", by.rolled_over ?? [], { accent: "accent-gold" });
    if (!all.length && !pend.length) html += empty("sun", "All clear", "Nothing planned for today. Enjoy it.");
  } else if (state.view === "upcoming") {
    html += header(eyebrow, "Next 7 days", `${openCount("upcoming")} planned`);
    html += card("Just added", pend, { accent: "accent-gold" });
    for (const g of groups) {
      const date = g.date ?? g.key;
      const n = daysFrom(date);
      html += `<div class="day-label ${n === 0 ? "today" : ""}">${esc(relDay(date))}<small>${esc(fmt(date, { day: "numeric", month: "short" }))}</small></div>`;
      html += g.items.length
        ? card(n === 0 ? "Today" : relDay(date), g.items, { accent: n === 0 ? "accent-coral" : "" }).replace(/<h2[\s\S]*?<\/h2>/, "")
        : `<div class="day-empty">Nothing planned</div>`;
    }
  } else if (state.view === "inbox") {
    const items = groups.flatMap((g) => g.items);
    html += header(eyebrow, "Inbox", items.length ? "Give each one a project or a day" : "");
    html += card("Just added", pend, { accent: "accent-gold" });
    html += card("To sort", items, { accent: "accent-coral", hideProject: true, showDo: true });
    if (!items.length && !pend.length) html += empty("inbox", "Inbox zero", "Everything has a home.");
  } else if (state.view === "someday") {
    html += header(eyebrow, "Someday", "Ideas and later, by project");
    html += card("Just added", pend, { accent: "accent-gold" });
    for (const g of groups) {
      const p = projectOf(g.key);
      html += card(g.title, g.items, { dot: p?.color ?? "#b9ae9b", hideProject: true });
    }
    if (!groups.length && !pend.length) html += empty("moon", "Nothing for someday", "Ideas you park will gather here.");
  }
  main.innerHTML = html;
}

// ---------- outline and search ----------
/**
 * The outline as shown: Fane's groups (one per project, cards in tree
 * order) with the edits waiting in the outbox applied, so the search reads
 * the titles as the lists show them, and the tasks added here that Fane has
 * not confirmed yet at the end of their project.
 */
function outlineGroups() {
  const groups = (state.views.outline?.groups ?? []).map((g) => ({
    ...g,
    items: g.items.map((i) => ({ ...i, task: withEdits(i.task) })),
  }));
  const inbox = state.projects.find((p) => p.isInbox);
  for (const item of pendingCreates()) {
    const p = item.project ?? inbox;
    const key = p?.id ?? "";
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, title: !p || p.isInbox ? "No project" : p.name, items: [] };
      groups.push(g);
    }
    g.items.push({ ...item, depth: 0 });
  }
  return groups;
}

function outlineCard(title, items, { dot = null, count = items.length, showProject = false } = {}) {
  return `<section class="card">
    <h2 class="card-header">${dot ? `<i class="pdot" style="background:${esc(dot)}"></i>` : ""}${esc(title)}<span class="count">${count}</span></h2>
    <ul class="tasks">${items.map((i) => rowHtml(i, { outline: true, hideProject: !showProject, showDo: true })).join("")}</ul></section>`;
}

/**
 * The Outline screen. Its heading and search field are built once and left
 * alone afterwards (a sync or a closing card re-renders the page: the field
 * must keep its text, its caret and the keyboard); only the results change.
 */
function renderOutline(main) {
  if (!main.querySelector("#outline-q")) {
    const back = NAV.find((v) => v.key === state.backTo) ?? NAV[0];
    main.innerHTML = `<div class="page-header outline-head">
        <button type="button" class="eyebrow back-link" data-action="view" data-view="${back.key}">${icon("left")}Back to ${esc(back.label)}</button>
        <h1 class="page-title">Outline</h1>
        <p class="page-subtitle" id="outline-sub" role="status"></p>
      </div>
      <div class="outline-search" role="search">
        <label class="search-box">${icon("search")}
          <input id="outline-q" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false"
            placeholder="Title or card number" aria-label="Search open cards by title or card number" aria-controls="outline-results" value="${esc(state.outlineQuery)}">
        </label>
        <button type="button" class="search-clear" data-action="outline-clear" aria-label="Clear the search" hidden>${icon("x")}</button>
      </div>
      <div id="outline-results" aria-live="off"></div>`;
  }
  renderOutlineResults();
}

function renderOutlineResults() {
  const box = $("#outline-results");
  if (!box) return;
  const query = state.outlineQuery;
  const searching = !!query.trim();
  $(".search-clear").hidden = !query;
  const v = state.views.outline;
  const all = outlineGroups();
  const total = all.reduce((n, g) => n + g.items.length, 0);
  if (!v && !total) {
    $("#outline-sub").textContent = "";
    box.innerHTML = state.outlineMissing
      ? empty("clock", "Not available yet", "The Tasks phone server on the Mac must be restarted before it can send the outline.")
      : empty("clock", state.online ? "Loading…" : "Nothing saved yet", state.online ? "" : "Open the app once while connected to Tailscale.");
    return;
  }
  const found = filterOutline(all, query);
  const shownProjects = found.groups.length;
  $("#outline-sub").textContent = searching
    ? `${found.matches} of ${total} open ${total === 1 ? "card" : "cards"}`
    : `${total} open ${total === 1 ? "card" : "cards"} in ${shownProjects} ${shownProjects === 1 ? "project" : "projects"}`;
  let html = "";
  if (found.exact) {
    html += outlineCard(`Card #${found.exact.item.task.number}`, [{ ...found.exact.item, depth: 0 }], { showProject: true });
  }
  for (const g of found.groups) {
    const p = projectOf(g.key);
    html += outlineCard(g.title, g.items, { dot: p?.isInbox ? null : (p?.color ?? "#b9ae9b"), count: g.matched ?? g.items.length });
  }
  if (!found.matches) {
    html += searching
      ? empty("search", "No card found", `No open card has “${query.trim()}” in its title or as its number.`)
      : empty("list", "Nothing open", "Every card is done. Add one with +.");
  }
  if (v?.truncated > 0) {
    html += `<p class="hint outline-hint">Showing the first ${v.total - v.truncated} of ${v.total} open cards: the others are not on this phone.</p>`;
  }
  if (state.outlineMissing) {
    html += `<p class="hint outline-hint">This is the copy saved earlier: the Tasks phone server on the Mac must be restarted to refresh it.</p>`;
  }
  box.innerHTML = html;
}

/** Opens the outline with the caret in its search field (the top bar's button). */
function openOutline() {
  if (state.view !== "outline") {
    state.backTo = state.view;
    state.view = "outline";
    // Shown before the address changes: on iPhone the keyboard only comes
    // up when the field is focused during the tap itself.
    render();
    window.scrollTo(0, 0);
    location.hash = "#/outline";
  }
  const q = $("#outline-q");
  if (!q) return;
  q.focus();
  q.select();
}

function setOutlineQuery(text) {
  state.outlineQuery = text;
  window.scrollTo(0, 0);
  renderOutlineResults();
}

function boardHtml() {
  const { project, window } = state.board;
  const p = project === "all" ? null : projectOf(project);
  const board = state.boards[boardKey()];
  const list = boardList();
  const at = Math.max(0, list.findIndex((b) => b.id === project));
  let html = `<div class="page-header board-head">
      <div class="eyebrow">Boards · ${at + 1} of ${list.length}</div>
      <div class="board-switch">
        <button type="button" class="step" data-action="board-step" data-step="-1" aria-label="Previous board">${icon("left")}</button>
        <button type="button" class="board-title" data-action="board-menu" aria-haspopup="dialog" aria-label="Choose a board: ${esc(p?.name ?? "All projects")}">
          ${p ? `<i class="pdot" style="background:${esc(p.color ?? "#b9ae9b")}"></i>` : ""}<h1 class="page-title">${esc(p?.name ?? "All projects")}</h1>${icon("down")}</button>
        <button type="button" class="step" data-action="board-step" data-step="1" aria-label="Next board">${icon("right")}</button>
      </div>
    </div>
    <div class="chip-scroll small board-filters">
      <div class="seg" role="group" aria-label="Columns by">
        ${BOARD_GROUPS.map((g) => `<button type="button" class="chip" data-action="board-group" data-group="${g.key}" aria-pressed="${g.key === state.board.group}">${g.label}</button>`).join("")}
      </div>
      <i class="chip-sep" aria-hidden="true"></i>
      ${BOARD_WINDOWS.map((w) => `<button type="button" class="chip" data-action="board-window" data-window="${w.key}" aria-pressed="${w.key === window}">${w.label}</button>`).join("")}
    </div>`;
  if (!board) {
    return html + empty("columns", state.online ? "Loading…" : "Not saved on this phone", state.online ? "" : "Open this board once while connected.");
  }
  const cols = boardLayout(board);
  const accent = (c) => (c.status === "done" ? "accent-sage" : c.status === "in_progress" ? "accent-coral" : c.status === "waiting" ? "accent-gold" : "");
  const rows = (items, sticker) => items.map((i) => rowHtml(i, { hideProject: !!p, showDo: true, sticker, board: true })).join("");
  if (state.board.group === "priority") return html + priorityBoardHtml(cols, rows);
  html += `<div class="board">${cols
    .map((c) => {
      const open = c.status !== "done" && c.status !== "cancelled";
      const body = open
        ? bands()
            .map((b) => {
              const items = c.items.filter((i) => bandOf(i) === b.key);
              return `<div class="band ${items.length ? "" : "empty"}">
                <div class="band-label" style="--c:${esc(b.color)}">${esc(b.name)}<span>${items.length}</span></div>
                <ul class="tasks" data-col="${esc(c.key)}" data-band="${esc(b.key)}">${rows(items)}</ul></div>`;
            })
            .join("")
        : `<ul class="tasks" data-col="${esc(c.key)}" data-band="">${rows(c.items)}</ul>`;
      return `<section class="board-col card ${accent(c)}" data-col="${esc(c.key)}" aria-label="${esc(c.name)}">
        <h2 class="card-header">${esc(c.name)}<span class="count">${c.items.length}</span></h2>
        ${c.items.length || open ? "" : '<div class="col-empty">Empty</div>'}${body}
      </section>`;
    })
    .join("")}</div>
    <p class="hint board-hint">Press and hold a card to drag it: up or down to reorder, into another priority, or to the screen edge for the next column.</p>`;
  return html;
}

/**
 * The same board turned a quarter: one column per priority level, holding its
 * open tasks in Fane's board order whatever their status, each card with a
 * sticker for its status. Done tasks gather in a last column, for information.
 * A list stands for a level only: a card dropped on it keeps its status, and
 * its place among the level's cards is the relative priority.
 */
function priorityBoardHtml(cols, rows) {
  const open = cols.filter((c) => c.status !== "done" && c.status !== "cancelled");
  const tone = { in_progress: "var(--coral)", waiting: "var(--gold)" };
  const keyOf = (i) => i.task.boardSortKey ?? i.task.sortKey ?? "";
  const cards = open
    .flatMap((c) => c.items.map((item) => ({ item, col: c })))
    .sort((x, y) => (keyOf(x.item) < keyOf(y.item) ? -1 : keyOf(x.item) > keyOf(y.item) ? 1 : 0));
  // Drops still waiting to be sent: put each card where it was dropped.
  for (const op of state.outbox) {
    const ref = op.before_id ?? op.after_id;
    if (op.kind !== "boardmove" || !ref) continue;
    const at = cards.findIndex((x) => x.item.task.id === op.taskId);
    if (at < 0) continue;
    const [card] = cards.splice(at, 1);
    const to = cards.findIndex((x) => x.item.task.id === ref);
    cards.splice(to < 0 ? at : op.after_id ? to + 1 : to, 0, card);
  }
  const doneCols = cols
    .filter((c) => c.status === "done")
    .map(
      (c) => `<section class="board-col card accent-sage" data-col="${esc(c.key)}" aria-label="${esc(c.name)}">
        <h2 class="card-header">${esc(c.name)}<span class="count">${c.items.length}</span></h2>
        ${c.items.length ? "" : '<div class="col-empty">Empty</div>'}<ul class="tasks" data-col="${esc(c.key)}" data-band="">${rows(c.items)}</ul>
      </section>`,
    )
    .join("");
  return `<div class="board">${bands()
    .map((b) => {
      const mine = cards.filter((x) => bandOf(x.item) === b.key);
      const total = mine.length;
      const body = mine.map((x) => rows([x.item], { name: x.col.name, color: tone[x.col.status] ?? "var(--muted)" })).join("");
      return `<section class="board-col card" data-prio="${esc(b.key)}" aria-label="${esc(b.name)}">
        <h2 class="card-header" style="color:${esc(b.color)}"><i class="pdot" style="background:${esc(b.color)}"></i>${esc(b.name)}<span class="count">${total}</span></h2>
        ${total ? "" : '<div class="col-empty">Empty</div>'}<ul class="tasks" data-col="" data-band="${esc(b.key)}">${body}</ul>
      </section>`;
    })
    .join("")}${doneCols}</div>
    <p class="hint board-hint">Press and hold a card to drag it: up or down to order a priority, or to the screen edge for the next priority.</p>`;
}

/** Priority bands of an open column, top to bottom: each level by rank, then none. */
function bands() {
  return [
    ...state.levels.map((l) => ({ key: l.key, name: l.name, color: l.color })),
    { key: "none", name: "No priority", color: "#8b8d98" },
  ];
}
const bandOf = (item) => item.priority?.key ?? "none";

function levelRef(key) {
  const l = state.levels.find((x) => x.key === key);
  return l ? { key: l.key, name: l.name, color: l.color, rank: l.rank, inherited: false } : null;
}

/**
 * The board's columns in Fane's order, with the changes still waiting in the
 * outbox applied: column moves, drops (position and priority) and priority edits.
 */
function boardLayout(board) {
  const cols = board.columns.map((c) => ({ ...c, items: c.items.map((i) => ({ ...i })) }));
  const find = (id) => {
    for (const c of cols) {
      const at = c.items.findIndex((i) => i.task.id === id);
      if (at >= 0) return { c, at };
    }
    return null;
  };
  for (const op of state.outbox) {
    const hit = find(op.taskId);
    if (!hit) continue;
    if (op.kind === "update" && "priority" in op.set) {
      hit.c.items[hit.at].priority = levelRef(op.set.priority);
      continue;
    }
    if (op.kind !== "move" && op.kind !== "boardmove") continue;
    const target = cols.find((c) => c.key === op.column);
    if (!target) continue;
    const [item] = hit.c.items.splice(hit.at, 1);
    if (op.kind === "boardmove" && "priority" in op) item.priority = levelRef(op.priority);
    const ref = op.before_id ?? op.after_id;
    const at = ref ? target.items.findIndex((i) => i.task.id === ref) : -1;
    if (at < 0) target.items.push(item);
    else target.items.splice(op.after_id ? at + 1 : at, 0, item);
  }
  return cols;
}

/** The boards to cycle through: each project in Fane's order, then all projects. */
function boardList() {
  return [
    ...state.projects.filter((x) => !x.isInbox).map((x) => ({ id: x.id, name: x.name, color: x.color ?? "#b9ae9b" })),
    { id: "all", name: "All projects", color: null },
  ];
}

async function showBoard(change) {
  setBoard(change);
  render();
  try {
    await fetchBoard();
    await idb.put("cache", state.boards, "boards");
  } catch {
    /* offline: the saved copy, if any, stays */
  }
  render();
  prefetchNeighbours();
}

/** Loads the boards either side in the background, so cycling shows them at once. */
async function prefetchNeighbours() {
  const list = boardList();
  const at = list.findIndex((b) => b.id === state.board.project);
  const { window } = state.board;
  for (const step of [1, -1]) {
    const b = list[(at + step + list.length) % list.length];
    const key = `${b.id}|${window}`;
    if (!b || state.boards[key]) continue;
    try {
      state.boards[key] = await api(`/projects/${encodeURIComponent(b.id)}/board${window ? `?window=${window}` : ""}`);
    } catch {
      return;
    }
  }
  await idb.put("cache", state.boards, "boards");
}

function stepBoard(step) {
  const list = boardList();
  const at = Math.max(0, list.findIndex((b) => b.id === state.board.project));
  showBoard({ project: list[(at + step + list.length) % list.length].id });
}

function openBoardMenu() {
  const current = state.board.project;
  openSheet(`
    <div class="grabber"></div>
    <div class="sheet-head"><div><div class="eyebrow">Boards</div><h2>Choose a board</h2></div>
      <button class="close-btn" type="button" data-action="close-sheet" aria-label="Close">${icon("x")}</button></div>
    <ul class="board-menu">${boardList()
      .map(
        (b) => `<li><button type="button" data-action="board-project" data-project="${esc(b.id)}" aria-current="${b.id === current}">
          ${b.color ? `<i class="pdot" style="background:${esc(b.color)}"></i>` : icon("columns")}<span>${esc(b.name)}</span>${b.id === current ? icon("check") : ""}</button></li>`,
      )
      .join("")}</ul>`);
}

function durationField(id, value) {
  return `<div class="field"><span class="label">Duration</span><div class="chips" id="${id}">
    ${DURATIONS.map((m) => `<button type="button" class="chip" data-min="${m}" aria-pressed="${m === value}">${minutes(m)}</button>`).join("")}
    <label class="chip min-input"><input type="number" inputmode="numeric" min="1" max="1440" step="5" placeholder="min" aria-label="Minutes" value="${value && !DURATIONS.includes(value) ? value : ""}"></label>
  </div></div>`;
}

/** Wires a duration field; get() gives minutes or null. */
function wireDuration(root, initial) {
  let value = initial;
  const input = root.querySelector("input");
  const paint = () =>
    root.querySelectorAll("[data-min]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.min) === value)));
  root.onclick = (e) => {
    const b = e.target.closest("[data-min]");
    if (!b) return;
    value = value === Number(b.dataset.min) ? null : Number(b.dataset.min);
    input.value = "";
    paint();
  };
  input.oninput = () => {
    const n = Math.round(Number(input.value));
    value = input.value && n >= 1 ? Math.min(n, 1440) : null;
    paint();
  };
  return { get: () => value };
}

// ---------- toast ----------
let toastTimer;
function toast(text, { undo } = {}) {
  const el = $("#toast");
  el.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button" data-action="undo">Undo</button>' : ""}`;
  el.hidden = false;
  el.onclick = (e) => {
    if (e.target.closest("[data-action=undo]")) {
      el.hidden = true;
      undo();
    }
  };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), undo ? UNDO_MS - 300 : 2600);
}

// ---------- sheets ----------
// Track the visible part of the screen. On iPhone the on-screen keyboard
// covers the page instead of shrinking it, so sheets size themselves from
// these variables (see .sheet-root in app.css) to stay above the keyboard.
function trackVisualViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement.style;
  const update = () => {
    root.setProperty("--vv-h", `${Math.round(vv.height)}px`);
    root.setProperty("--vv-top", `${Math.round(vv.offsetTop)}px`);
    keepCaretInView();
  };
  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);
  update();
}

/**
 * When the caret sits at the end of a growing text box in a sheet (typing at
 * the bottom of the notes), scroll the sheet so the end of the box is visible.
 */
function keepCaretInView() {
  const el = document.activeElement;
  if (!(el instanceof HTMLTextAreaElement)) return;
  const sheet = el.closest(".sheet");
  if (!sheet || el.selectionEnd < el.value.length) return;
  const gap = el.getBoundingClientRect().bottom - sheet.getBoundingClientRect().bottom + 24;
  if (gap > 0) sheet.scrollTop += gap;
}

let sheetClose = null;
function openSheet(html, onClose) {
  const root = $("#sheet");
  root.innerHTML = `<div class="scrim" data-action="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  root.hidden = false;
  document.body.style.overflow = "hidden";
  sheetClose = onClose ?? null;
  return root.querySelector(".sheet");
}
async function closeSheet() {
  const root = $("#sheet");
  if (root.hidden) return;
  const cb = sheetClose;
  sheetClose = null;
  if (cb) await cb();
  root.hidden = true;
  root.innerHTML = "";
  document.body.style.overflow = "";
  render();
}

function autoGrow(el) {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}

const DATE_CHOICES = [
  { key: "today", label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "none", label: "No date" },
  { key: "someday", label: "Someday" },
];

function openQuickAdd() {
  const defaults = { today: "today", upcoming: "tomorrow", inbox: "none", someday: "someday", boards: "none", outline: "none" };
  const preset = state.view === "boards" && state.board.project !== "all" ? state.board.project : null;
  let when = defaults[state.view];
  let priority = null;
  const inbox = state.projects.find((p) => p.isInbox);
  const projects = state.projects.slice().sort((a, b) => (b.isInbox ? 1 : 0) - (a.isInbox ? 1 : 0));
  const sheet = openSheet(`
    <div class="grabber"></div>
    <div class="sheet-head"><div><div class="eyebrow">Quick add</div><h2>New task</h2></div>
      <button class="close-btn" type="button" data-action="close-sheet" aria-label="Close">${icon("x")}</button></div>
    <form id="qa">
      <input class="input" id="qa-title" name="title" placeholder="What needs doing?" autocomplete="off" enterkeyhint="done" required>
      <div class="field"><span class="label">When</span><div class="chips" id="qa-when">
        ${DATE_CHOICES.map((c) => `<button type="button" class="chip" data-when="${c.key}" aria-pressed="${c.key === when}">${c.label}</button>`).join("")}
      </div></div>
      <div class="field"><span class="label">Priority</span><div class="chips" id="qa-prio">
        ${state.levels.map((l) => `<button type="button" class="chip prio" style="--c:${esc(l.color)}" data-prio="${esc(l.key)}" aria-pressed="false">${esc(l.name)}</button>`).join("")}
      </div></div>
      <label class="field"><span class="label">Project</span><select id="qa-project">
        ${projects.map((p) => `<option value="${esc(p.id)}" ${p.id === (preset ?? inbox?.id) ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
      </select></label>
      ${durationField("qa-dur", null)}
      <div class="actions"><button class="btn" type="submit">${icon("plus")}Add task</button></div>
    </form>`);
  const title = sheet.querySelector("#qa-title");
  title.focus();
  const duration = wireDuration(sheet.querySelector("#qa-dur"), null);
  sheet.querySelector("#qa-when").onclick = (e) => {
    const b = e.target.closest("[data-when]");
    if (!b) return;
    when = b.dataset.when;
    sheet.querySelectorAll("[data-when]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  };
  sheet.querySelector("#qa-prio").onclick = (e) => {
    const b = e.target.closest("[data-prio]");
    if (!b) return;
    priority = priority === b.dataset.prio ? null : b.dataset.prio;
    sheet.querySelectorAll("[data-prio]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.prio === priority)));
  };
  sheet.querySelector("#qa").onsubmit = async (e) => {
    e.preventDefault();
    const text = title.value.trim();
    if (!text) return;
    const projectId = sheet.querySelector("#qa-project").value;
    const task = { title: text };
    if (when === "today") task.do_on = isoDay(0);
    if (when === "tomorrow") task.do_on = isoDay(1);
    if (when === "someday") task.someday = true;
    if (priority) task.priority = priority;
    if (duration.get()) task.estimate_minutes = duration.get();
    const isInbox = !projectId || projectId === inbox?.id;
    const view = when === "today" ? "today" : when === "tomorrow" ? "upcoming" : when === "someday" ? "someday" : isInbox ? "inbox" : null;
    await enqueue({ kind: "create", body: { tasks: [task], ...(isInbox ? {} : { project: projectId }) }, view, label: text });
    await closeSheet();
    const where = view ? VIEWS.find((x) => x.key === view).label : projectOf(projectId)?.name;
    if (state.view === "boards") syncSoon(100);
    toast(`Added to ${where}`);
    syncSoon(100);
  };
}

async function openTask(taskId) {
  const summary = findSummary(taskId);
  if (!summary) return;
  const base = withEdits(summary.task);
  const draft = {
    title: base.title,
    notes: base.notes ?? "",
    doOn: base.doOn ?? "",
    dueOn: base.dueOn ?? "",
    someday: !!base.someday,
    projectId: base.projectId,
    priority: summary.priority?.inherited ? null : (summary.priority?.key ?? null),
    column: columnOf(taskId),
    status: base.status,
  };
  const board = state.boards[boardKey()];
  // The status always shows (Status row). A board's columns only add a row
  // of their own when they are custom columns; status or priority columns
  // would repeat the Status or Priority rows.
  const customColumns = board?.columns.some((c) => c.key !== c.status && !String(c.key).startsWith("priority:"));
  const columns = draft.column && board && customColumns ? board.columns : [];
  const statusOpen = !!STATUS_LABELS[draft.status];
  const initial = { ...draft };
  const project = summary.project ?? projectOf(base.projectId);
  const sheet = openSheet(
    `<div class="grabber"></div>
    <div class="sheet-head"><div><div class="eyebrow">${esc(project?.isInbox ? "Inbox" : (project?.name ?? "Task"))}${base.number != null ? `<span class="card-no" title="Card number">#${esc(String(base.number))}</span>` : ""}</div>
      ${summary.parentTitle ? `<div class="crumbs">↳ ${esc(summary.parentTitle)}</div>` : ""}</div>
      <button class="close-btn" type="button" data-action="close-sheet" aria-label="Close">${icon("x")}</button></div>
    <textarea class="input title-input" id="t-title" rows="1" enterkeyhint="done" aria-label="Title">${esc(draft.title)}</textarea>
    ${statusOpen ? `<div class="field"><span class="label">Status</span><div class="chips" id="t-status">
      ${Object.entries(STATUS_LABELS).map(([key, label]) => `<button type="button" class="chip" data-status="${key}" aria-pressed="${key === draft.status}">${label}</button>`).join("")}
    </div></div>` : ""}
    ${columns.length ? `<div class="field"><span class="label">Column</span><div class="chips" id="t-col">
      ${columns.map((c) => `<button type="button" class="chip" data-col="${esc(c.key)}" aria-pressed="${c.key === draft.column}">${esc(c.name)}</button>`).join("")}
    </div></div>` : ""}
    <div class="row2">
      <label class="field"><span class="label">Do on</span><input type="date" id="t-do" value="${esc(draft.doOn)}"></label>
      <label class="field"><span class="label">Due</span><input type="date" id="t-due" value="${esc(draft.dueOn)}"></label>
    </div>
    <div class="field"><span class="label">Priority</span><div class="chips" id="t-prio">
      ${state.levels.map((l) => `<button type="button" class="chip prio" style="--c:${esc(l.color)}" data-prio="${esc(l.key)}" aria-pressed="${l.key === draft.priority}">${esc(l.name)}</button>`).join("")}
    </div></div>
    ${durationField("t-dur", base.estimateMinutes ?? null)}
    <label class="field"><span class="label">Project</span><select id="t-project">
      ${state.projects.map((p) => `<option value="${esc(p.id)}" ${p.id === draft.projectId ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
    </select></label>
    <label class="switch"><span>Someday</span><input type="checkbox" id="t-someday" ${draft.someday ? "checked" : ""}></label>
    <div id="t-links" class="field"></div>
    <div class="field" id="t-notes-field"><div class="label-row"><label class="label" for="t-notes">Notes</label><button type="button" class="link-btn" id="t-notes-edit" ${draft.notes ? "" : "hidden"}>Edit</button></div>
      <div class="notes-view" id="t-notes-view" ${draft.notes ? "" : "hidden"}>${linkify(draft.notes)}</div>
      <textarea class="notes" id="t-notes" rows="4" ${draft.notes ? "hidden" : ""}>${esc(draft.notes)}</textarea></div>
    <div id="t-subtasks"></div>
    <div class="actions">
      <button class="btn" type="button" id="t-done">${icon("check")}${isDone(taskId) ? "Mark not done" : "Mark done"}</button>
      <button class="btn secondary" type="button" data-action="close-sheet">Close</button>
    </div>
    ${
      isDone(taskId)
        ? ""
        : findSummary(taskId)?.hasEmailLink
          ? `<button class="btn quiet" type="button" data-cancel="wont_do">Cancel: will not do, the mail was important</button>
    <button class="btn quiet" type="button" data-cancel="not_important">Cancel: the mail was not important</button>`
          : `<button class="btn quiet" type="button" id="t-cancel">Cancel task (not doing it)</button>`
    }`,
    async () => {
      draft.title = sheet.querySelector("#t-title").value.replace(/\s*\n\s*/g, " ").trim() || initial.title;
      draft.notes = sheet.querySelector("#t-notes").value;
      draft.doOn = sheet.querySelector("#t-do").value;
      draft.dueOn = sheet.querySelector("#t-due").value;
      draft.someday = sheet.querySelector("#t-someday").checked;
      draft.projectId = sheet.querySelector("#t-project").value;
      const set = {};
      if (draft.title !== initial.title) set.title = draft.title;
      if (draft.notes !== initial.notes) set.notes = draft.notes || null;
      if (draft.doOn !== initial.doOn) set.do_on = draft.doOn || null;
      if (draft.dueOn !== initial.dueOn) set.due_on = draft.dueOn || null;
      if (draft.someday !== initial.someday) set.someday = draft.someday;
      if (draft.projectId !== initial.projectId) set.project = draft.projectId;
      if (draft.priority !== initial.priority) set.priority = draft.priority;
      // On a status board the status is the card's column: move it there (it
      // shows in its new column at once). Elsewhere it is a plain edit. A
      // custom column change decides the status itself.
      const onStatusBoard = !!initial.column && board && !customColumns;
      if (draft.status !== initial.status && draft.column === initial.column) {
        if (onStatusBoard) draft.column = draft.status;
        else set.status = draft.status;
      }
      const est = duration.get();
      if (est !== (base.estimateMinutes ?? null)) set.estimate_minutes = est;
      let changed = false;
      if (Object.keys(set).length) {
        await enqueue({ kind: "update", taskId, set, label: draft.title });
        changed = true;
      }
      if (draft.column !== initial.column) {
        await enqueue({ kind: "move", taskId, column: draft.column, label: draft.title });
        const target = (board?.columns ?? []).find((c) => c.key === draft.column);
        state.marks.set(taskId, target?.status === "done" ? "done" : "open");
        changed = true;
      }
      if (changed) {
        toast("Saved");
        syncSoon(100);
      }
    },
  );
  const duration = wireDuration(sheet.querySelector("#t-dur"), base.estimateMinutes ?? null);
  // Notes are read with tappable links; "Edit" (or an empty note) shows the
  // text box, which grows with the text and goes back to reading on leave.
  const notesView = sheet.querySelector("#t-notes-view");
  const notesBox = sheet.querySelector("#t-notes");
  const notesEdit = sheet.querySelector("#t-notes-edit");
  // The box grows to its full text, so the sheet is the only thing that
  // scrolls (a box that scrolls inside a scrolling sheet hides its end behind
  // the keyboard), and typing at the end keeps the end in view.
  const growNotes = () => {
    notesBox.style.height = "auto";
    notesBox.style.height = `${notesBox.scrollHeight + 2}px`;
    keepCaretInView();
  };
  notesEdit.onclick = () => {
    notesView.hidden = notesEdit.hidden = true;
    notesBox.hidden = false;
    growNotes();
    notesBox.focus();
  };
  notesBox.oninput = growNotes;
  notesBox.onfocus = () => setTimeout(keepCaretInView, 300);
  notesBox.onblur = () => {
    if (!notesBox.value.trim()) return;
    notesView.innerHTML = linkify(notesBox.value);
    notesView.hidden = notesEdit.hidden = false;
    notesBox.hidden = true;
  };
  const statusChips = sheet.querySelector("#t-status");
  if (statusChips) {
    statusChips.onclick = (e) => {
      const b = e.target.closest("[data-status]");
      if (!b) return;
      draft.status = b.dataset.status;
      statusChips.querySelectorAll("[data-status]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    };
  }
  const colChips = sheet.querySelector("#t-col");
  if (colChips) {
    colChips.onclick = (e) => {
      const b = e.target.closest("[data-col]");
      if (!b) return;
      draft.column = b.dataset.col;
      colChips.querySelectorAll("[data-col]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    };
  }
  const title = sheet.querySelector("#t-title");
  autoGrow(title);
  title.oninput = () => autoGrow(title);
  title.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      title.blur();
    }
  };
  sheet.querySelector("#t-prio").onclick = (e) => {
    const b = e.target.closest("[data-prio]");
    if (!b) return;
    draft.priority = draft.priority === b.dataset.prio ? null : b.dataset.prio;
    sheet.querySelectorAll("[data-prio]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.prio === draft.priority)));
  };
  sheet.querySelector("#t-done").onclick = async () => {
    await closeSheet();
    await tick(taskId);
  };
  for (const b of sheet.querySelectorAll("[data-cancel]")) {
    b.onclick = async () => {
      await closeSheet();
      await cancelTask(taskId, b.dataset.cancel);
    };
  }
  const cancelBtn = sheet.querySelector("#t-cancel");
  if (cancelBtn) {
    cancelBtn.onclick = async () => {
      await closeSheet();
      await cancelTask(taskId);
    };
  }

  // Subtasks come from Fane when it can be reached; the card works without them.
  try {
    const detail = await api(`/tasks/${encodeURIComponent(taskId)}`);
    const linkBox = sheet.querySelector("#t-links");
    if (linkBox) linkBox.innerHTML = linksHtml([...(detail.links ?? []), ...(detail.series?.links ?? [])]);
    const subs = (detail.subtree ?? []).filter((s) => s.task.id !== taskId);
    const box = sheet.querySelector("#t-subtasks");
    if (box && subs.length) {
      box.innerHTML = `<span class="label">Subtasks</span><ul class="tasks subtasks">${subs
        .map((s) => rowHtml({ task: s.task, depth: 0 }, { hideProject: true }))
        .join("")
        .replaceAll('data-action="open"', 'data-action="noop"')}</ul>`;
    }
  } catch {
    /* offline: no subtasks */
  }
}

// ---------- drag and drop on boards ----------
// Press and hold a card (touch) to lift it; a quick swipe still scrolls and a
// tap still opens the card. Dropped on a band it takes that priority; its
// position among the band's cards is kept: Fane holds one order for all
// projects, so this works on "All projects" too.
const LONG_PRESS_MS = 320;
let press = null;
let drag = null;
let suppressClickUntil = 0;

function cancelPress() {
  if (press) clearTimeout(press.timer);
  press = null;
}

document.addEventListener(
  "touchstart",
  (e) => {
    if (state.view !== "boards" || e.touches.length !== 1 || drag) return;
    const li = e.target.closest(".board .task");
    if (!li || e.target.closest(".check") || li.querySelector(".task-body[disabled]")) return;
    const t = e.touches[0];
    cancelPress();
    press = { li, x: t.clientX, y: t.clientY };
    press.timer = setTimeout(() => startDrag(press.li, press.x, press.y), LONG_PRESS_MS);
  },
  { passive: true },
);

document.addEventListener(
  "touchmove",
  (e) => {
    const t = e.touches[0];
    if (press && !drag) {
      if (Math.hypot(t.clientX - press.x, t.clientY - press.y) > 10) cancelPress();
      return;
    }
    if (!drag) return;
    e.preventDefault();
    drag.x = t.clientX;
    drag.y = t.clientY;
    if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > 24) drag.moved = true;
    placeGhost();
  },
  { passive: false },
);

document.addEventListener("touchend", () => (drag ? endDrag(true) : cancelPress()));
document.addEventListener("touchcancel", () => (drag ? endDrag(false) : cancelPress()));

function startDrag(li, x, y) {
  press = null;
  if (!li.isConnected) return;
  const r = li.getBoundingClientRect();
  const list = li.parentElement;
  const siblings = [...list.querySelectorAll(":scope > .task")];
  const at = siblings.indexOf(li);
  const ghost = li.cloneNode(true);
  ghost.classList.add("ghost");
  ghost.style.width = `${r.width}px`;
  document.body.appendChild(ghost);
  const line = document.createElement("li");
  line.className = "drop-line";
  line.setAttribute("aria-hidden", "true");
  drag = {
    id: li.dataset.id,
    li,
    ghost,
    line,
    offX: x - r.left,
    offY: y - r.top,
    x,
    y,
    startX: x,
    startY: y,
    moved: false,
    from: { column: list.dataset.col || columnOf(li.dataset.id), band: list.dataset.band, before: siblings[at + 1]?.dataset.id, after: siblings[at - 1]?.dataset.id },
    target: null,
    raf: 0,
  };
  li.classList.add("lifted");
  document.body.classList.add("dragging");
  const board = $(".board");
  if (board) board.style.scrollSnapType = "none";
  navigator.vibrate?.(12);
  suppressClickUntil = Infinity;
  placeGhost();
  drag.raf = requestAnimationFrame(autoScroll);
}

function placeGhost() {
  drag.ghost.style.left = `${drag.x - drag.offX}px`;
  drag.ghost.style.top = `${drag.y - drag.offY}px`;
}

/** Scrolls near the edges: sideways to reach other columns, up and down for long ones. */
function autoScroll() {
  if (!drag) return;
  const board = $(".board");
  if (!drag.moved) {
    drag.raf = requestAnimationFrame(autoScroll);
    return;
  }
  if (board) {
    if (drag.x < 40) board.scrollLeft -= 9;
    else if (drag.x > innerWidth - 40) board.scrollLeft += 9;
  }
  if (drag.y < 130) scrollBy(0, -8);
  else if (drag.y > innerHeight - 150) scrollBy(0, 8);
  findTarget();
  drag.raf = requestAnimationFrame(autoScroll);
}

function findTarget() {
  const el = document.elementFromPoint(drag.x, drag.y);
  let list = el?.closest("ul.tasks[data-col]") ?? el?.closest(".band")?.querySelector("ul.tasks");
  if (!list) {
    // Over a column's header or below its last card: the column under the finger's x.
    const col =
      el?.closest(".board-col") ??
      [...document.querySelectorAll(".board-col")].find((c) => {
        const r = c.getBoundingClientRect();
        return drag.x >= r.left && drag.x <= r.right;
      });
    if (!col) return;
    list =
      col.querySelector(`ul.tasks[data-col="${drag.from.column}"][data-band="${drag.from.band}"]`) ??
      col.querySelector(`ul.tasks[data-band="${drag.from.band}"]`) ??
      col.querySelector(`ul.tasks[data-col="${drag.from.column}"]`) ??
      col.querySelector("ul.tasks");
  }
  if (!list?.closest(".board")) return;
  const cards = [...list.querySelectorAll(":scope > .task")].filter((c) => c !== drag.li);
  const before = cards.find((c) => {
    const r = c.getBoundingClientRect();
    return drag.y < r.top + r.height / 2;
  });
  if (drag.line.parentNode !== list || drag.line.nextSibling !== (before ?? null)) {
    list.insertBefore(drag.line, before ?? null);
  }
  drag.target = {
    column: list.dataset.col || drag.from.column,
    band: list.dataset.band,
    before: before?.dataset.id,
    after: before ? undefined : cards.at(-1)?.dataset.id,
  };
}

async function endDrag(drop) {
  const d = drag;
  cancelAnimationFrame(d.raf);
  d.ghost.remove();
  d.line.remove();
  d.li.classList.remove("lifted");
  document.body.classList.remove("dragging");
  drag = null;
  suppressClickUntil = Date.now() + 450;
  if (drop && d.target) await dropTask(d);
  renderLater = false;
  render();
}

async function dropTask(d) {
  const t = d.target;
  const f = d.from;
  const sameSpot =
    t.column === f.column && t.band === f.band && (t.before ? t.before === f.before : t.after === f.after);
  if (sameSpot) return;
  const op = { kind: "boardmove", taskId: d.id, column: t.column, label: findTask(d.id)?.title };
  if (t.band && t.band !== f.band) op.priority = t.band === "none" ? null : t.band;
  if (t.before) op.before_id = t.before;
  else if (t.after) op.after_id = t.after;
  const board = state.boards[boardKey()];
  const target = board?.columns.find((c) => c.key === t.column);
  if (target && t.column !== f.column) state.marks.set(d.id, target.status === "done" ? "done" : "open");
  await enqueue(op);
  syncSoon(300);
}

// ---------- events ----------
document.addEventListener("click", async (e) => {
  if (Date.now() < suppressClickUntil) {
    e.preventDefault();
    return;
  }
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  if (action === "view") {
    location.hash = `#/${el.dataset.view}`;
  } else if (action === "tick") {
    if (el.closest(".subtasks")) {
      const li = el.closest(".task");
      const now = li.classList.toggle("done");
      el.setAttribute("aria-pressed", String(now));
      state.marks.set(el.dataset.id, now ? "done" : "open");
      await enqueue({ kind: now ? "complete" : "reopen", taskId: el.dataset.id });
      syncSoon(UNDO_MS);
      return;
    }
    await tick(el.dataset.id);
  } else if (action === "open") {
    openTask(el.dataset.id);
  } else if (action === "add") {
    openQuickAdd();
  } else if (action === "close-sheet") {
    closeSheet();
  } else if (action === "sync") {
    sync();
  } else if (action === "outline") {
    openOutline();
  } else if (action === "outline-clear") {
    const q = $("#outline-q");
    q.value = "";
    setOutlineQuery("");
    q.focus();
  } else if (action === "board-project") {
    if (!$("#sheet").hidden) await closeSheet();
    showBoard({ project: el.dataset.project });
  } else if (action === "board-step") {
    stepBoard(Number(el.dataset.step));
  } else if (action === "board-menu") {
    openBoardMenu();
  } else if (action === "board-group") {
    setBoard({ group: el.dataset.group });
    render();
  } else if (action === "board-window") {
    showBoard({ window: el.dataset.window });
  }
});

// The search filters as it is typed; Enter only puts the keyboard away.
document.addEventListener("input", (e) => {
  if (e.target.id === "outline-q") setOutlineQuery(e.target.value);
});
document.addEventListener("keydown", (e) => {
  if (e.target.id !== "outline-q") return;
  if (e.key === "Enter") {
    e.preventDefault();
    e.target.blur();
  } else if (e.key === "Escape" && e.target.value) {
    e.target.value = "";
    setOutlineQuery("");
  }
});

function readHash() {
  const key = location.hash.replace(/^#\/?/, "");
  const view = key === OUTLINE.key || NAV.some((v) => v.key === key) ? key : "today";
  if (view === state.view) return false;
  if (view === OUTLINE.key) state.backTo = state.view;
  state.view = view;
  return true;
}
window.addEventListener("hashchange", () => {
  // The top bar's button shows the outline itself, then sets the address:
  // nothing to do then, and the page must not jump under the search field.
  if (!readHash()) return;
  window.scrollTo(0, 0);
  render();
});
window.addEventListener("online", () => sync());
window.addEventListener("offline", () => {
  state.online = false;
  render();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") sync();
});
setInterval(() => {
  if (document.visibilityState === "visible" && $("#sheet").hidden) sync();
}, POLL_MS);

// ---------- start ----------
trackVisualViewport();
readHash();
loadCache().then(() => {
  render();
  sync();
});
// A new version: the phone checks for one each time the app comes back to the
// front, and reloads once the new files are saved (not while a card is open).
if ("serviceWorker" in navigator) {
  const hadOne = !!navigator.serviceWorker.controller;
  let stale = false;
  const reloadIfStale = () => {
    if (stale && $("#sheet").hidden && !drag) location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    stale = hadOne;
    reloadIfStale();
  });
  navigator.serviceWorker
    .register("/sw.js")
    .then((reg) => {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible") return;
        reloadIfStale();
        reg.update().catch(() => {});
      });
    })
    .catch(() => {});
}
