/**
 * A stand-in for Fane's gateway, for tests and local development: the Tasks
 * routes the phone app uses, over an in-memory list of invented tasks, plus
 * the credential refresh. Nothing here touches a real assistant.
 *
 *   bun dev/fake-gateway.ts [port]     # default 7899
 */

export interface FakeTask {
  id: string;
  number?: number;
  title: string;
  notes: string | null;
  projectId: string;
  parentId: string | null;
  status: "todo" | "in_progress" | "waiting" | "done" | "cancelled";
  priorityLevelId: string | null;
  doOn: string | null;
  dueOn: string | null;
  someday: number;
  estimateMinutes: number | null;
  seriesId: string | null;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
  sortKey: string;
}

export function isoDay(offset: number, from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const PROJECTS = [
  { id: "prj_inbox", name: "Inbox", color: null, icon: null, isInbox: 1, boardMode: "status", archivedAt: null, sortKey: "a", columns: [] },
  { id: "prj_home", name: "Maison", color: "#30A46C", icon: null, isInbox: 0, boardMode: "status", archivedAt: null, sortKey: "b", columns: [] },
  { id: "prj_work", name: "Dossier client", color: "#5B7CFA", icon: null, isInbox: 0, boardMode: "status", archivedAt: null, sortKey: "c", columns: [] },
  { id: "prj_ideas", name: "Idées & Long terme", color: "#8E4EC6", icon: null, isInbox: 0, boardMode: "status", archivedAt: null, sortKey: "d", columns: [] },
];

const LEVELS = [
  { id: "pl_asap", key: "asap", name: "ASAP", rank: 1, color: "#E5484D", isDefault: 0 },
  { id: "pl_next", key: "next", name: "NEXT", rank: 2, color: "#F5A524", isDefault: 0 },
  { id: "pl_norm", key: "norm", name: "NORM", rank: 3, color: "#5B7CFA", isDefault: 1 },
];

export function seedTasks(): FakeTask[] {
  let n = 0;
  const t = (o: Partial<FakeTask>): FakeTask => {
    n += 1;
    return {
      id: `tsk_${n}`, number: 140 + n, title: `Task ${n}`, notes: null, projectId: "prj_home", parentId: null,
      status: "todo", priorityLevelId: null, doOn: null, dueOn: null, someday: 0,
      estimateMinutes: null, seriesId: null, completedAt: null, createdAt: 0, updatedAt: 0,
      sortKey: `k${String(n).padStart(3, "0")}`, ...o,
    };
  };
  return [
    t({ id: "t_late", title: "Envoyer le formulaire de la mutuelle", projectId: "prj_home", doOn: isoDay(-2), dueOn: isoDay(-1), priorityLevelId: "pl_asap" }),
    t({ id: "t_renew", title: "Renouveler l'adhésion avant vendredi", projectId: "prj_home", doOn: isoDay(0), dueOn: isoDay(2), priorityLevelId: "pl_asap", estimateMinutes: 15 }),
    t({ id: "t_shoes", title: "Déposer les chaussures chez le cordonnier", projectId: "prj_home", doOn: isoDay(0), priorityLevelId: "pl_next", estimateMinutes: 30, notes: "Horaires: https://cordonnier.example.com/horaires-et-tarifs/atelier-centre-ville.\nVoir aussi [le devis](https://example.com/devis?id=42) <b>pas du html</b>" }),
    t({ id: "t_deck", title: "Préparer la note de synthèse pour le comité de pilotage de jeudi", projectId: "prj_work", doOn: isoDay(0), dueOn: isoDay(3), priorityLevelId: "pl_asap", estimateMinutes: 120 }),
    t({ id: "t_deck_1", title: "Rassembler les chiffres", projectId: "prj_work", parentId: "t_deck", doOn: isoDay(0), estimateMinutes: 45 }),
    t({ id: "t_deck_2", title: "Rédiger le plan", projectId: "prj_work", parentId: "t_deck", status: "done", completedAt: 1 }),
    t({ id: "t_run", title: "Course à pied", projectId: "prj_home", doOn: isoDay(0), seriesId: "ser_run", estimateMinutes: 45 }),
    t({ id: "t_call", title: "Rappeler le fournisseur", projectId: "prj_work", doOn: isoDay(1), status: "waiting", priorityLevelId: "pl_next" }),
    t({ id: "t_invoice", title: "Vérifier la facture d'électricité", projectId: "prj_home", doOn: isoDay(4), estimateMinutes: 20 }),
    t({ id: "t_tickets", title: "Réserver les billets de train", projectId: "prj_inbox" }),
    t({ id: "t_gift", title: "Idée cadeau pour Noël", projectId: "prj_inbox" }),
    t({ id: "t_screen", title: "Écran e-paper du frigo", projectId: "prj_ideas", someday: 1 }),
    t({ id: "t_piano", title: "Apprendre le piano", projectId: "prj_ideas", someday: 1 }),
    t({ id: "t_shelf", title: "Fixer l'étagère du salon", projectId: "prj_home", someday: 1 }),
    // Undated cards, some nested two levels deep: they fill the Outline and
    // give its search something to find (accents, a number inside a title).
    // None in "Maison": dev/phone-checks.mjs counts the cards of its board.
    t({ id: "t_kitchen", title: "Refaire la cuisine", projectId: "prj_ideas", priorityLevelId: "pl_norm" }),
    t({ id: "t_kitchen_tiles", title: "Choisir le carrelage", projectId: "prj_ideas", parentId: "t_kitchen" }),
    t({ id: "t_kitchen_sample", title: "Demander un échantillon à l'atelier", projectId: "prj_ideas", parentId: "t_kitchen_tiles", estimateMinutes: 15 }),
    t({ id: "t_kitchen_quotes", title: "Comparer les devis des artisans", projectId: "prj_ideas", parentId: "t_kitchen_tiles" }),
    t({ id: "t_kitchen_bill", title: "Payer la facture 142 du plombier", projectId: "prj_ideas", parentId: "t_kitchen", estimateMinutes: 15 }),
    t({ id: "t_hedge", title: "Tailler la haie du jardin", projectId: "prj_ideas", estimateMinutes: 60 }),
    t({ id: "t_audit", title: "Audit annuel 2026", projectId: "prj_work", priorityLevelId: "pl_next" }),
    t({ id: "t_audit_docs", title: "Réunir les pièces justificatives", projectId: "prj_work", parentId: "t_audit" }),
    t({ id: "t_audit_meeting", title: "Fixer la réunion de clôture", projectId: "prj_work", parentId: "t_audit", estimateMinutes: 30 }),
    t({ id: "t_tender", title: "Répondre à l'appel d'offres", projectId: "prj_work" }),
    t({ id: "t_contract", title: "Relire le bail du local", projectId: "prj_work", estimateMinutes: 45 }),
    t({ id: "t_trip", title: "Préparer le voyage à vélo", projectId: "prj_ideas" }),
    t({ id: "t_trip_route", title: "Tracer l'itinéraire", projectId: "prj_ideas", parentId: "t_trip" }),
    t({ id: "t_garden_post", title: "Écrire un article sur le potager", projectId: "prj_ideas" }),
  ];
}

export function createFakeGateway(opts: { assistantId?: string; today?: () => string } = {}) {
  const assistantId = opts.assistantId ?? "Fane-Cadet";
  const today = opts.today ?? (() => isoDay(0));
  let tasks = seedTasks();
  let seq = 100;
  const validTokens = new Set<string>(["access-1"]);
  const refreshTokens = new Set<string>(["refresh-1"]);
  const calls: { method: string; path: string; body: unknown }[] = [];
  let down = false;

  const open = (t: FakeTask) => t.status !== "done" && t.status !== "cancelled";
  const project = (id: string) => PROJECTS.find((p) => p.id === id)!;

  function summary(task: FakeTask) {
    const p = project(task.projectId);
    const level = LEVELS.find((l) => l.id === task.priorityLevelId) ?? null;
    const children = tasks.filter((c) => c.parentId === task.id);
    const t0 = today();
    return {
      task,
      depth: task.parentId ? 1 : 0,
      project: { id: p.id, name: p.name, color: p.color, icon: null, isInbox: !!p.isInbox },
      priority: level ? { key: level.key, name: level.name, color: level.color, rank: level.rank, inherited: false } : null,
      labels: [],
      progress: children.length ? { done: children.filter((c) => !open(c)).length, total: children.length } : null,
      recurring: task.seriesId ? "FREQ=DAILY" : null,
      isOverdue: !!task.dueOn && task.dueOn < t0 && open(task),
      isPreview: false,
      previewOn: null,
      parentTitle: task.parentId ? (tasks.find((x) => x.id === task.parentId)?.title ?? null) : null,
      hasEmailLink: task.id === "t_call",
      hasChildren: children.length > 0,
      openDescendants: children.filter(open).length,
      missing: p.isInbox ? ["project"] : [],
    };
  }

  function view(name: string, days: number, includeDone = false) {
    const t0 = today();
    const live = tasks.filter(open);
    let groups: { key: string; title: string; date?: string; items: unknown[] }[] = [];
    if (name === "today") {
      // As in the Tasks plugin: waiting tasks dated up to today + 6 have their
      // own section and never count as overdue or today.
      const weekLast = isoDay(6, new Date(`${t0}T12:00:00`));
      const acting = live.filter((t) => t.status !== "waiting");
      groups = [
        { key: "overdue", title: "Overdue", items: acting.filter((t) => t.doOn && t.doOn < t0 && t.dueOn && t.dueOn < t0).map(summary) },
        { key: "today", title: "Today", items: acting.filter((t) => t.doOn === t0).map(summary) },
        {
          key: "waiting",
          title: "Waiting",
          items: live
            .filter((t) => t.status === "waiting" && ((t.doOn && t.doOn <= weekLast) || (t.dueOn && t.dueOn <= weekLast)))
            .map(summary),
        },
        { key: "rolled_over", title: "Rolled over", items: acting.filter((t) => t.doOn && t.doOn < t0 && !(t.dueOn && t.dueOn < t0)).map(summary) },
      ];
    } else if (name === "upcoming") {
      groups = Array.from({ length: days }, (_, i) => {
        const date = isoDay(i, new Date(`${t0}T12:00:00`));
        return { key: date, title: date, date, items: live.filter((t) => t.doOn === date).map(summary) };
      });
    } else if (name === "inbox") {
      groups = [{ key: "inbox", title: "Inbox", items: live.filter((t) => t.projectId === "prj_inbox").map(summary) }];
    } else if (name === "someday") {
      groups = PROJECTS.map((p) => ({
        key: p.id,
        title: p.name,
        items: live.filter((t) => t.someday && t.projectId === p.id).map(summary),
      })).filter((g) => g.items.length);
    } else if (name === "outline") {
      // As in the Tasks plugin: every project (the tasks with no project
      // first) with its open tasks in tree order, each with its depth.
      const keep = (t: FakeTask) => includeDone || open(t);
      const walk = (projectId: string, parentId: string | null, depth: number): unknown[] =>
        tasks
          .filter((t) => t.projectId === projectId && t.parentId === parentId && keep(t))
          .flatMap((t) => [{ ...summary(t), depth }, ...walk(projectId, t.id, depth + 1)]);
      groups = [...PROJECTS]
        .sort((a, b) => b.isInbox - a.isInbox)
        .map((p) => ({ key: p.id, title: p.isInbox ? "No project" : p.name, items: walk(p.id, null, 0) }));
    }
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    return { view: name, today: t0, groups, total, truncated: 0 };
  }

  function respond(body: unknown, status = 200) {
    return Response.json(body, { status });
  }

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const text = req.method === "GET" ? "" : await req.text();
    const body = text ? JSON.parse(text) : null;
    calls.push({ method: req.method, path: url.pathname + url.search, body });
    if (url.pathname === "/__calls") return respond(calls);
    if (down) return respond({ error: "down" }, 502);
    const auth = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";

    if (url.pathname === "/v1/guardian/refresh" && req.method === "POST") {
      if (!validTokens.has(auth) && !auth.startsWith("access-")) return respond({ error: "Unauthorized" }, 401);
      if (!refreshTokens.has(body?.refreshToken)) return respond({ error: "bad refresh" }, 401);
      refreshTokens.delete(body.refreshToken);
      seq += 1;
      const access = `access-${seq}`;
      const refresh = `refresh-${seq}`;
      validTokens.add(access);
      refreshTokens.add(refresh);
      return respond({
        accessToken: access,
        refreshToken: refresh,
        refreshAfter: new Date(Date.now() + 3600_000).toISOString(),
        deviceId: body.deviceId,
      });
    }

    const prefix = `/v1/assistants/${assistantId}/todo/`;
    if (!url.pathname.startsWith(prefix)) return respond({ error: "not found" }, 404);
    if (!validTokens.has(auth)) return respond({ error: "Unauthorized" }, 401);
    const route = url.pathname.slice(prefix.length);
    let m: RegExpMatchArray | null;

    if (req.method === "GET" && (m = route.match(/^views\/(\w+)$/))) {
      return respond(view(m[1]!, Number(url.searchParams.get("days") ?? 7), url.searchParams.get("includeDone") === "true"));
    }
    if (req.method === "GET" && route === "projects") return respond({ projects: PROJECTS });
    if (req.method === "GET" && (m = route.match(/^projects\/([\w-]+)\/board$/))) {
      const ref = m[1]!;
      const p = ref === "all" ? null : PROJECTS.find((x) => x.id === ref || x.name === ref);
      if (ref !== "all" && !p) return respond({ error: { message: "Project not found" } }, 404);
      const w = url.searchParams.get("window");
      const t0 = today();
      const in7 = isoDay(6, new Date(`${t0}T12:00:00`));
      const leaves = tasks.filter(
        (t) =>
          (!p || t.projectId === p.id) &&
          !t.someday &&
          !tasks.some((c) => c.parentId === t.id) &&
          t.status !== "cancelled" &&
          (w !== "next7" || (t.doOn && t.doOn <= in7)) &&
          (w !== "unplanned" || !t.doOn),
      );
      const columns = [
        { key: "todo", name: "To do", status: "todo" },
        { key: "in_progress", name: "Doing", status: "in_progress" },
        { key: "waiting", name: "Waiting", status: "waiting" },
        { key: "done", name: "Done", status: "done" },
      ].map((c) => ({ ...c, items: leaves
          .filter((t) => t.status === c.status)
          // Fane's board order is one key per card across the project's columns.
          .map((t) => ({ ...summary(t), task: { ...t, boardSortKey: String(tasks.indexOf(t)).padStart(4, "0") } })),
      }));
      return respond({ project: p, columns });
    }
    if (req.method === "GET" && route === "priority-levels") return respond({ levels: LEVELS });
    if ((m = route.match(/^tasks\/([\w-]+)$/)) && m[1] !== "batch" && m[1] !== "move") {
      const task = tasks.find((t) => t.id === m![1]);
      if (!task) return respond({ error: { message: "Task not found" } }, 404);
      if (req.method === "GET") {
        return respond({
          task,
          project: project(task.projectId),
          priority: LEVELS.find((l) => l.id === task.priorityLevelId) ?? null,
          inheritedPriority: null,
          labels: [],
          parentChain: task.parentId ? [tasks.find((t) => t.id === task.parentId)] : [],
          subtree: tasks.filter((t) => t.parentId === task.id).map((t) => ({ task: t, depth: 1 })),
          links: task.id === "t_shoes"
            ? [
                { kind: "url", url: "https://example.com/booking", title: "Booking page" },
                { kind: "email", provider: "gmail", externalId: "18c0ffee", title: null },
                { kind: "email", provider: "apple_mail", externalId: "abc.123@mail.example", title: "Source email" },
                { kind: "url", url: "javascript:alert(1)", title: "Bad" },
              ]
            : [],
          series: null,
          previousSessions: [],
          history: [],
        });
      }
      if (req.method === "PATCH") {
        applySet(task, body?.set ?? {});
        return respond({ ok: true });
      }
    }
    if (req.method === "POST" && route === "tasks") {
      const ids: string[] = [];
      for (const input of body?.tasks ?? []) {
        seq += 1;
        const task: FakeTask = {
          id: `tsk_new_${seq}`, title: input.title, notes: input.notes ?? null,
          projectId: body.project ? (PROJECTS.find((p) => p.name === body.project || p.id === body.project)?.id ?? "prj_inbox") : "prj_inbox",
          parentId: null, status: "todo", priorityLevelId: LEVELS.find((l) => l.key === input.priority)?.id ?? null,
          doOn: input.do_on ?? null, dueOn: input.due_on ?? null, someday: input.someday ? 1 : 0,
          estimateMinutes: input.estimate_minutes ?? null, seriesId: null, completedAt: null,
          createdAt: Date.now(), updatedAt: Date.now(), sortKey: `z${seq}`,
        };
        tasks.push(task);
        ids.push(task.id);
      }
      return respond({ created: ids.length, ids }, 201);
    }
    if (req.method === "POST" && route === "tasks/move") {
      for (const id of body?.ids ?? []) {
        const at = tasks.findIndex((t) => t.id === id);
        if (at < 0) return respond({ error: { message: "Task not found" } }, 404);
        const [task] = tasks.splice(at, 1) as [FakeTask];
        if (body.column) {
          task.status = body.column;
          task.completedAt = body.column === "done" ? Date.now() : null;
        }
        if ("priority" in body) task.priorityLevelId = LEVELS.find((l) => l.key === body.priority)?.id ?? null;
        const ref = tasks.findIndex((t) => t.id === (body.before_id ?? body.after_id));
        if (ref < 0) tasks.push(task);
        else tasks.splice(body.before_id ? ref : ref + 1, 0, task);
      }
      return respond({ moved: body?.ids ?? [] });
    }
    if (req.method === "POST" && route === "tasks/batch") {
      const results: unknown[] = [];
      for (const op of body?.ops ?? []) {
        for (const id of op.ids ?? []) {
          const task = tasks.find((t) => t.id === id);
          if (!task) {
            if (body.skip_missing) { results.push({ op: op.op, ok: false, skipped: true }); continue; }
            return respond({ error: { message: "Task not found" } }, 404);
          }
          if (op.op === "complete" && open(task)) {
            task.status = "done";
            task.completedAt = Date.now();
            if (task.seriesId) {
              seq += 1;
              tasks.push({ ...task, id: `tsk_next_${seq}`, status: "todo", completedAt: null, doOn: isoDay(1, new Date(`${task.doOn ?? today()}T12:00:00`)) });
            }
          } else if (op.op === "cancel" && open(task)) {
            task.status = "cancelled";
            task.completedAt = null;
          } else if (op.op === "reopen" && !open(task)) {
            task.status = "todo";
            task.completedAt = null;
          } else if (op.op === "update") {
            applySet(task, op.set ?? {});
          } else if (op.op === "move" && op.column) {
            task.status = op.column;
            task.completedAt = op.column === "done" ? Date.now() : null;
          }
        }
        results.push({ op: op.op, ok: true });
      }
      return respond({ results });
    }
    return respond({ error: "not found" }, 404);
  }

  function applySet(task: FakeTask, set: Record<string, unknown>) {
    if (typeof set.title === "string") task.title = set.title;
    if ("notes" in set) task.notes = (set.notes as string | null) ?? null;
    if ("do_on" in set) task.doOn = (set.do_on as string | null) ?? null;
    if ("due_on" in set) task.dueOn = (set.due_on as string | null) ?? null;
    if ("someday" in set) task.someday = set.someday ? 1 : 0;
    if (set.status === "todo" || set.status === "in_progress" || set.status === "waiting") task.status = set.status;
    if ("estimate_minutes" in set) task.estimateMinutes = (set.estimate_minutes as number | null) ?? null;
    if ("priority" in set) task.priorityLevelId = LEVELS.find((l) => l.key === set.priority)?.id ?? null;
    if (typeof set.project === "string") task.projectId = PROJECTS.find((p) => p.id === set.project || p.name === set.project)?.id ?? task.projectId;
    task.updatedAt = Date.now();
  }

  return {
    handle,
    calls,
    get tasks() { return tasks; },
    reset() { tasks = seedTasks(); calls.length = 0; },
    setDown(value: boolean) { down = value; },
    expireToken(token: string) { validTokens.delete(token); },
  };
}

if (import.meta.main) {
  const port = Number(process.argv[2] ?? 7899);
  const fake = createFakeGateway();
  Bun.serve({ hostname: "127.0.0.1", port, fetch: fake.handle });
  console.log(`Fake gateway on http://127.0.0.1:${port} (token access-1 / refresh-1)`);
}
