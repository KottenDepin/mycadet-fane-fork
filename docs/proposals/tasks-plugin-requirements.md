# Tasks for Cadet: requirements for a packaged Tasks plugin

> **History.** Tasks left this fork in January 2027: it is a plugin in the owner's private plugins repository. This document is kept as it was; the code and scripts it names are no longer here.

Status: proposal for discussion, 20 December 2026.
Source: branch `Fane-Work-tasks` of `KottenDepin/mycadet-fane-fork` (Cadet 0.14.2).
All screenshots use invented data.

## 1. Summary

Tasks gives a Cadet assistant its own task store. The guardian manages tasks in a Tasks view (Mac and phone); the assistant reads and writes the same store from chat, from schedules and from its briefings.

- **It exists and is in daily use.** It has run on one production assistant since 6 December 2026, through two Cadet releases (0.14.1 and 0.14.2).
- **Today it is compiled into Cadet from a fork.** It is a first-party default plugin (`default-tasks`) plus a web domain, because an installed plugin could not ship a screen when the work started.
- **We would like it to be an installable plugin package.** Cadet's plugin system now covers most of what Tasks needs (hooks, skills, tools, routes, apps). This document lists what Tasks requires and the gaps we see, so maintainers can say which are acceptable, which already exist, and which are out of scope.
- **We are also open to the other route:** contributing it upstream as a default plugin.

What we ask from maintainers: a read of sections 6 and 7, and an answer on the preferred path (section 8).

## 2. What Tasks is

### Goals

1. One task list owned by the assistant's workspace, with no dependency on an outside task service.
2. The guardian and the assistant work on the same data: a change made in chat shows in the Tasks view at once, and the reverse.
3. Enough structure for real planning: projects, nested tasks, priorities, a "do" date separate from the deadline, durations, repeating tasks, a waiting state, links to the mail or conversation a task came from.
4. The assistant helps but does not reorganise by itself: creating a project or a label needs the guardian's approval.
5. Task data is safe across Cadet upgrades and can be exported.

### Out of scope

- Syncing with other task applications.
- Team features (assignees, sharing).
- A native mobile application; the phone surface is a web app.

### Vocabulary

| Term | Meaning |
|---|---|
| Guardian | The person the assistant works for |
| Project | A container of tasks, with a colour; the Inbox is the container of unfiled tasks |
| Summary task | A task that has subtasks; it cannot be ticked off while subtasks are open |
| Do date / due date | The day the guardian plans to work on it / the deadline |
| Priority scale | An ordered list of levels the guardian defines (default: ASAP, NEXT, NORM) |
| Card | The detail view of one task |
| Card number | A short number (#142) shown on the card, usable when talking to the assistant |

## 3. How it was designed

### 3.1 Principles

- **The store is the single source of truth.** Tools, REST routes, both web surfaces and the briefing all go through one module (`store.ts`); nothing else touches the tables.
- **Views are computed on the server.** Today, Next 7 days, Inbox, Outline, boards and search are built once (`views.ts`) and shared by the tools, the routes and the screens, so the assistant and the guardian always see the same grouping and ordering.
- **Dates are local dates.** "Do on" and "due on" are stored as `YYYY-MM-DD` in the guardian's timezone; a task due Friday does not move when the guardian travels.
- **The assistant's tools are named `todo_*`,** so the model does not confuse the guardian's tasks with its own progress cards.
- **Tools load on demand.** They ship as a skill, loaded when the conversation is about tasks, so they do not sit in every prompt.
- **One order of open cards, everywhere** (decided, being built, see 3.6). The guardian's hand-set order is the same in every list and board.
- **Structure needs approval.** Status changes, moves and reordering are free; new projects and new labels are approval-gated.
- **Stored text is treated as data.** Task titles and notes can come from mail, so tool results are fenced as external content.

### 3.2 Architecture

```mermaid
flowchart LR
  G[Guardian] --> MAC[Tasks view, Mac]
  G --> PH[Tasks phone app]
  G --> CH[Chat, Discord, iMessage]
  CH --> A[Assistant]
  A -->|todo_* tools| S[(Task store, SQLite)]
  MAC -->|REST routes| S
  PH -->|REST routes through the gateway| S
  SCH[Schedules and briefing] --> A
  S -->|tasks_changed event| MAC
  S -->|short summary each turn| A
```

### 3.3 Data model

One SQLite file owned by the plugin (`plugins-data/default-tasks/tasks.sqlite`, WAL mode), schema version 3.

| Table | Holds |
|---|---|
| `todo_projects` | Projects, colour, board mode, calendar and hours settings |
| `todo_tasks` | Tasks: title, notes, status, priority, do and due dates, duration, parent, order keys, card number, soft delete |
| `todo_series` | Repeating rules (RFC 5545 subset) and the notes kept across occurrences |
| `todo_task_links` | Links to a mail, a conversation, a URL or a document |
| `todo_labels`, `todo_task_labels` | Labels across projects |
| `todo_priority_levels` | The guardian's priority scale |
| `todo_board_columns` | Custom board columns per project |
| `todo_time_blocks`, `todo_calendars`, `todo_time_maps` | Planned time blocks, the calendars Tasks may use, and working hours |
| `todo_events` | Append-only history (who changed what, for undo and audit) |
| `todo_settings` | Day-start hour and other settings |

Design choices worth noting:

- **Ordering** uses fractional sort keys, so moving one task rewrites one row. Besides the order of a task among its siblings (Outline), one ranking of all open cards across projects is kept; 3.6 makes it the order of every list.
- **Deletes are soft** and can be undone for 30 days.
- **Schema upgrades** are numbered steps applied with `PRAGMA user_version`. Before an upgrade the plugin keeps a copy of the file. A store written by a newer version is refused and left untouched.
- **Daily backups** of the store, last seven kept, and a full JSON export.

### 3.4 What the assistant can do

Thirteen tools, shipped as the `tasks` skill:

| Tool | Purpose |
|---|---|
| `todo_list` | Read a view: today, upcoming, inbox, outline, project, search, waiting, someday, completed, brief |
| `todo_get` | One task with its subtree, links, series memory and history |
| `todo_create` | Create one or several tasks, with subtasks, links and a repeat rule |
| `todo_update` | Change fields, labels, links, notes |
| `todo_complete` | Complete, cancel, reopen, or skip an occurrence |
| `todo_move` | Change parent, project, board column or order |
| `todo_delete` | Soft delete |
| `todo_project_list`, `todo_project_upsert` | Read projects; create, rename or archive one (approval required) |
| `todo_label_create` | Create a label (approval required) |
| `todo_priority_scale` | Read or change the priority scale |
| `todo_timebox_settings` | Read the calendars and hours the guardian chose |
| `todo_plan_day` | Place today's tasks in the free time left around calendar events |

Search takes text (titles and notes), a card number (`#142`), a mail id (the provider's id, the thread id or the Message-ID finds the cards linked to that mail) or `has:mail` (every card made from a mail). The mail's ids live in the card's links, not in its notes; the notes end with a plain line saying which mail the card comes from.

Two hooks complete the picture: a short summary of what is due is added to the turn when relevant, and a tool-use hook tells the model to load the skill and retry when it calls a `todo_*` tool before the skill is loaded.

### 3.5 REST routes

Twenty-eight routes under `todo/…`, used by both web surfaces: views (`todo/views/:view`), tasks (`todo/tasks`, `todo/tasks/:id`, batch, complete, move, restore, convert to project), projects and boards, priority levels, calendars and working hours, day plan, settings, export, and a snapshot for a future home-screen widget.

A change through any route or tool emits a `tasks_changed` event; open screens refresh from it.

### 3.6 One global order of open cards (decided, being built)

The guardian sets the order of their open cards once, by hand, and every list uses it. This is where Tasks is going; it is not built yet, and the packaged plugin must have it.

- **One ranking for every open card**, across all projects. It already exists in the store (the board order, since December 2026) and needs no schema change.
- **It is the main sort everywhere:** Today, Next 7 days, the boards and the phone app list cards in this order inside each of their sections (Overdue, Today, Waiting; one day; one column).
- **A drag in any list writes the same order.** Reordering two cards in Today reorders them on the boards too, and the other way round. Today, only the boards can be reordered, and every list sorts by priority and due date first.
- **Priority places, it does not sort.** A new card, or a card whose priority changes, is placed after the last card of its priority level. After that, the guardian's drag wins.
- **A drag does not change dates, status or priority.** It reorders inside a section. On a board by priority, a drag to another column still changes the priority, as today.
- **The assistant sees the same order:** `todo_list` returns cards in it, and the day planner follows it.

## 4. The Tasks view on the Mac, screen by screen

The Tasks view is a full-width page of the Cadet web app (`/assistant/tasks`), opened from a shortcut at the top of the conversation list. It has six sections and two utilities.

### 4.1 Today

![Today](tasks-plugin-assets/mac-today.png)

- **Left:** the section menu.
- **Centre:** today's tasks, overdue first, each group in the global order of 3.6 (once built). Each row shows the title, project, priority, do date, deadline, and subtask progress for a summary task. A waiting task sits in its own group.
- **Top:** a quick-add field (type and press Enter) and search.
- **Right:** today's calendar, read from the calendars the guardian ticked, so tasks are seen next to meetings.

### 4.2 The card

![Task card](tasks-plugin-assets/mac-card.png)

Clicking a row opens the card on the right.

- **Header:** project, title, tick box, and the card number.
- **Property chips:** priority, do date, deadline, duration, project, status. Each chip opens its own small editor. "More" adds repeat, labels and Someday.
- **Body:** notes, subtasks (add inline), links, history.
- **Actions:** cancel the task, turn it into a project, delete it.

### 4.3 Inbox

![Inbox](tasks-plugin-assets/mac-inbox.png)

The Inbox is a triage list: open tasks still missing a project, a duration, a deadline or a priority. Each row says what is missing, and the missing chips are outlined on the card. A task leaves the Inbox when it is complete enough to plan.

### 4.4 Next 7 days

![Next 7 days](tasks-plugin-assets/mac-next7.png)

One group per day. Each day shows the time planned against the free time left after meetings, and counts tasks that have no duration yet. Three layouts: by day, a week grid, and by project.

### 4.5 Outline

![Outline](tasks-plugin-assets/mac-outline.png)

Every project as a first-level node, tasks nested below. Tasks can be dragged to reorder, nest or change project; a field at the end of each project adds a task there. Summary tasks show progress and have no tick box while subtasks are open.

### 4.6 Boards

![Boards](tasks-plugin-assets/mac-boards.png)

One board across all projects, or one per project. Columns are either the priority scale or the status (To do, Doing, Waiting, Done); a project can also define its own columns. Cards are dragged between columns and ordered by hand; that order is one ranking across all projects. Today it breaks ties after priority and due date; with 3.6 it becomes the order of every list. Filters limit the board to the next 7 days, this week, or unplanned tasks.

### 4.7 Someday

![Someday](tasks-plugin-assets/mac-someday.png)

Parked ideas by project. A Someday task leaves every other list; its dates and priority are paused, not erased.

### 4.8 Calendars and hours

![Calendars and hours](tasks-plugin-assets/mac-calendars.png)

The guardian chooses which calendars show beside tasks and count as busy time, which may receive time blocks, and the working hours per day. A project can have its own hours.

### 4.9 How the page works

| Aspect | Implementation |
|---|---|
| Code | `clients/web/src/domains/tasks/` (about 8,100 lines, 11 test files) |
| Routing | `/assistant/tasks/:section`, `?task=` for the open card, `?board=`, `?q=` |
| Data | Query cache keyed by view; optimistic updates; refresh on `tasks_changed` |
| Components | Cadet's design library (buttons, popovers, inputs) |
| Text | Own translation namespace `tasks` in five languages |
| Narrow screens | The same page has a phone layout (menu as a pill, full-width controls, board columns that snap) |
| Review without an assistant | A Storybook story renders the whole page against an in-memory backend; the screenshots above come from it |

## 5. The phone app

A separate, small web app for one-handed use, installed on the phone's home screen. It is not part of Cadet's web bundle.

| Today | Card | Boards | Outline with search |
|---|---|---|---|
| ![Phone, Today](tasks-plugin-assets/phone-today.png) | ![Phone, card](tasks-plugin-assets/phone-card.png) | ![Phone, boards](tasks-plugin-assets/phone-boards.png) | ![Phone, outline with search](tasks-plugin-assets/phone-outline-search.png) |

- **Tabs:** Today, Next 7, Inbox, Someday, Boards.
- **Outline with search:** opened from the magnifier in the top bar, not from the tabs. Every open card grouped by project, sub-tasks nested. The search filters as you type on the title or the card number (`142` or `#142`), ignores accents and capitals, shows a matching sub-task with its parents, and works offline on the last copy.
- **Card:** title, status, dates, priority, duration, project, notes with tappable links, subtasks, links (a mail link opens the Mail app), cancel.
- **Works offline:** the app keeps its files and the last data on the phone; changes made offline are queued and sent on reconnect.
- **How it reaches the assistant:** a tiny server (about 3,400 lines with the page, no dependencies) holds its own paired device credential and forwards a fixed list of `todo/…` calls to the gateway. It is published only on the guardian's private network, checks the caller's identity and host, and serves the page with a strict content policy.
- **Version:** shown in the header, so the guardian knows which build is running.

## 6. How it works today: a built-in plugin on a fork

This is the alternative that works well right now.

### 6.1 Shape

| Part | Where | Size |
|---|---|---|
| Plugin `default-tasks`: store, views, tools, routes, hooks | `assistant/src/plugins/defaults/tasks/` | about 13,000 lines, 14 test files |
| Skill `tasks`: instructions and tool manifest | `assistant/src/config/bundled-skills/tasks/` | small |
| Tasks view | `clients/web/src/domains/tasks/` | about 8,100 lines, 11 test files |
| Phone app | `fane-tasks-phone/` (outside Cadet's workspaces) | about 3,400 lines |

### 6.2 The seam with Cadet

Everything above is new files. The only existing Cadet files changed are eleven one-line registrations:

- `assistant/src/api/index.ts` and `assistant/src/api/events/` (the `tasks_changed` event)
- `assistant/src/plugins/defaults/index.ts` (plugin registration)
- `assistant/src/runtime/routes/index.ts` (route registration)
- `clients/web/src/routes.tsx` and `clients/web/src/utils/routes.ts` (page route)
- `clients/web/src/domains/chat/components/assistant-side-menu.tsx` (shortcut)
- `clients/web/src/domains/chat/hooks/use-stream-event-handler.ts` and `clients/web/src/domains/chat/utils/chat.ts` (event lists)
- `clients/web/src/i18n/{catalogs.ts,i18next.d.ts,namespaces.ts}` (translation namespace)

The plugin also imports about fifteen internal Cadet modules (routes, auth policy, OAuth, config, event hub, timezone).

### 6.3 Keeping up with Cadet

- **Release tags only.** Each Cadet release tag is merged into the branch; upstream `main` is not followed.
- **One check script** type-checks, lints, format-checks and tests the Tasks files, regenerates the web API client and runs the dead-code check. It runs on every push.
- **Early warning.** A daily workflow trial-merges the newest release into a throwaway copy of the branch and runs the check.
- **Deployment** is scripted: it refuses unpushed commits, copies the task store, moves a pinned checkout, restarts, and verifies. A store upgrade needs an explicit flag.

### 6.4 What this costs

- Every Cadet release needs a merge. The two so far merged cleanly, but each needed fixes for new lint rules.
- A refactor of any of the fifteen internal modules breaks the build until fixed.
- The assistant cannot use Cadet's own upgrade command; running it silently removes Tasks.
- Nobody else can install Tasks without running a fork.

### 6.5 What this proves

- The design holds in daily use: 94 tasks, three store versions, no data loss.
- The tool set is sufficient for the assistant to run a morning briefing, create tasks from mail, and plan a day.
- The seam is small enough to be replaced by registration points.

## 7. How we would like it integrated: an installable plugin

### 7.1 Target shape

```
tasks/                         installed in <workspace>/plugins/tasks/
  package.json                 name "tasks", peer dependency on the plugin API
  hooks/                       init, shutdown, conversation-deleted, user-prompt-submit, post-tool-use
  skills/tasks/                SKILL.md
  tools/                       todo_*.ts
  routes/                      views, tasks, projects, boards, calendars, export
  apps/tasks/                  the Tasks view (React)
  data/                        tasks.sqlite, backups
```

### 7.2 Mapping to plugin surfaces

Status is our reading of the current Extensibility documentation on `main`; please correct it where it is wrong.

| # | Tasks needs | Plugin surface | Status as we read it |
|---|---|---|---|
| 1 | Open and close the store, purge on conversation delete | Lifecycle hooks | Available |
| 2 | A short task summary added to the turn | `user-prompt-submit` hook | Available (we use it today) |
| 3 | Tools the model calls | `tools/` | Available |
| 4 | Instructions loaded on demand | `skills/` | Available |
| 5 | HTTP endpoints for the screens | `routes/` under `/x/plugins/tasks/…` | Available |
| 6 | A screen the guardian opens | `apps/` | Available, with the gaps below |
| 7 | A durable SQLite store | `data/` | Available, with a question (R4) |
| 8 | Scheduled jobs (daily backup, purge) | Plugin schedules | Recently added on `main` |
| 9 | Guardian approval for some tools | Pending interactions for plugins | Recently added on `main` |
| 10 | Shortcuts typed in any conversation | `commands/` (plugin slash commands) | Recently added on `main` |

Row 10 is a wish rather than a need: Tasks would ship a few slash commands, each a short prompt that loads the `tasks` skill and calls the right tool, so the guardian reaches the common actions from any channel without phrasing a request:

- `/today`: list today's cards, overdue first, in the guardian's order.
- `/task <text>`: capture a card from the text, into the Inbox unless a project is named.
- `/inbox`: walk through the Inbox, one missing field at a time.
- `/plan-day`: propose a plan for the day around the calendar (read-only, as `todo_plan_day`).

They add no code and no tool, and a built-in command of the same name wins, so they carry no risk for Cadet.

### 7.3 Requirements on Cadet

Each requirement says what Tasks needs and why. "Must" means Tasks cannot be a plugin without it; "should" means it works without it but is worse.

**R1. Tools that load with a skill (must).**
Thirteen tool definitions in every prompt is too costly. Tasks needs its plugin tools to be exposed only when its skill is loaded, as bundled skills do today with a `TOOLS.json` manifest.

**R2. Risk level and approval on plugin tools (must).**
`todo_project_upsert` and `todo_label_create` must ask the guardian first, including in unattended runs. Tasks needs to declare a risk level per tool and have Cadet's approval flow apply.

**R3. A navigation entry for a plugin app (should).**
Tasks is used many times a day. It needs a permanent entry in the side menu, a stable URL, and deep links to a section and to one card (`?task=`), so a tool result in chat can link to the card.

**R4. Versioned schema upgrades in `data/` (must, clarification).**
The documentation asks for idempotent `CREATE TABLE IF NOT EXISTS` in `init`, "not one-shot migrations". Tasks uses numbered steps with `PRAGMA user_version`, a copy before each upgrade, and a refusal to open a newer store. We believe this is compatible (it is idempotent and owned by the plugin) and ask for confirmation.

**R5. A change signal from plugin to app (must).**
When the assistant changes a task, an open Tasks screen must refresh. Today this is the `tasks_changed` event on Cadet's event stream. A plugin app needs an equivalent: publish from plugin code, subscribe in the app.

**R6. Guardian timezone and day boundary (must).**
"Today" must be computed outside a turn (routes, schedules). Tasks needs read access to the guardian's timezone through the plugin API.

**R7. Calendar access through Cadet's own sign-in (should).**
Today's calendar, busy time and time blocks read Google Calendar through Cadet's OAuth connections. A plugin must not hold credentials, so it needs a supported way to make an authenticated request to a connected service.

**R8. Cadet's design components in a plugin app (should).**
The Tasks view is built with Cadet's design library, a query cache and a router. In an app compiled with `preact/compat` and served from a sandboxed origin, Tasks would need either the design library published for plugin apps or at least its tokens as CSS, so the screen matches the rest of Cadet. We also need to confirm that drag and drop and popovers work under `preact/compat`.

**R9. Translations for a plugin app (should).**
Tasks ships its text in five languages. It needs the guardian's language in the app and a way to ship its own catalogues.

**R10. Phone layout of a plugin app (should).**
The app should be reachable in Cadet's mobile shell at phone width.

**R11. External companion access (optional).**
The phone app pairs as a device and calls a fixed list of routes through the gateway. For a plugin, it needs plugin routes to be callable by a paired device with a narrow scope. If R10 is good, the separate phone app becomes unnecessary.

**R12. A stable plugin API range (must).**
Tasks would pin a range of the plugin API package and needs breaking changes to follow semantic versioning.

### 7.4 What would not move into the plugin

- A native home-screen widget (needs native code in the mobile shell).
- The fork's deployment scripts, which disappear with the fork.

## 8. Proposed path

Three options, in our order of preference.

| Option | What it means | For | Against |
|---|---|---|---|
| A. Installable plugin | Port Tasks to the layout in 7.1 once the "must" requirements are met | Anyone can install it; no fork; matches where Cadet's plugin system is going | Port of the screen to a plugin app; depends on R1, R2, R4, R5, R6, R12 |
| B. Upstream default plugin | Contribute `default-tasks` and the web domain to Cadet | Least rework; the seam is eleven lines | Adds a sizeable feature to core that maintainers must own |
| C. Stay on the fork | Keep the current setup | Works today | Cost in 6.4 continues; nobody else benefits |

Suggested steps for option A:

1. Maintainers answer the status column in 7.2 and the requirements in 7.3.
2. We port the server side first (store, tools, routes, hooks) as a plugin with no screen, and run it beside the built-in one on a test assistant.
3. We port the Tasks view to a plugin app and compare it screen by screen with section 4.
4. We publish the plugin and retire the fork.

## 9. Acceptance criteria

The packaged plugin is done when, on a stock Cadet release with no fork:

1. `assistant plugins install` adds Tasks, and uninstall removes it and its data.
2. An existing store (schema version 3) opens with no loss, and a copy is kept before any upgrade.
3. The thirteen tools behave as in section 3.4, load only with the skill, and the two approval-gated tools ask the guardian.
4. The six sections, the card and the calendar settings of section 4 work, at desktop and phone width.
5. A change made in chat appears in an open Tasks screen within a few seconds.
6. A Cadet upgrade does not require any change to Tasks within the supported plugin API range.
7. The Tasks test suite passes against the plugin API alone, with no import of Cadet internals.
8. The global order of 3.6 holds: cards dragged in Today keep that order on the boards, in Next 7 days, on the phone and in `todo_list`, and the reverse.

## Appendix A. Code extracts

### A.1 A property chip (the building block of the card)

Simplified from `clients/web/src/domains/tasks/components/property-chip.tsx`.

```tsx
export function PropertyChip({ icon, text, label, empty, missing, children }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          aria-label={label}
          className={cn(
            "h-7 gap-1.5 rounded-full border px-2.5",
            empty ? "border-dashed text-[var(--content-tertiary)]"
                  : "bg-[var(--tag-bg-neutral)] text-[var(--content-secondary)]",
            missing && "border-dashed border-[#F5A524]", // still needed to leave the Inbox
          )}
        >
          <span aria-hidden>{icon}</span>
          {text}
        </Button>
      </Popover.Trigger>
      <Popover.Content align="start">{children(() => setOpen(false))}</Popover.Content>
    </Popover.Root>
  );
}
```

### A.2 What a view returns

`GET todo/views/today` (shortened). The same structure feeds the Mac page, the phone app and the `todo_list` tool.

```json
{
  "view": "today",
  "today": "2026-12-20",
  "groups": [
    {
      "key": "today",
      "title": "Today",
      "items": [
        {
          "task": { "id": "tsk_…", "number": 142, "title": "Renew the membership", "status": "todo",
                    "doOn": "2026-12-20", "dueOn": "2026-12-22", "estimateMinutes": 15 },
          "project": { "name": "Home", "color": "#2f9e6b", "isInbox": false },
          "priority": { "key": "ASAP", "name": "ASAP", "inherited": false },
          "progress": null,
          "isOverdue": false,
          "missing": []
        }
      ]
    }
  ]
}
```

### A.3 How the Tasks view would call its routes as a plugin app

A sketch of the port, following the Extensibility documentation.

```tsx
// apps/tasks/src/api.ts
export async function getView(view: string) {
  const res = await window.cadet.fetch(`/x/plugins/tasks/views/${view}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function updateTask(id: string, set: Record<string, unknown>) {
  const res = await window.cadet.fetch(`/x/plugins/tasks/tasks/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ set, source: "ui" }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
```

### A.4 A tool line as the assistant sees it

```
[ ] tsk_01MA… #142 Renew the membership · Home · ASAP · do Sun 20 Dec · due Tue 22 Dec · ~15m
```

## Appendix B. Where to look in the fork

| Topic | Path |
|---|---|
| Store and schema steps | `assistant/src/plugins/defaults/tasks/src/{store,db,schema}.ts` |
| Views | `assistant/src/plugins/defaults/tasks/src/views.ts` |
| Tools | `assistant/src/plugins/defaults/tasks/src/{tool-specs,tool-handlers}.ts` |
| Routes | `assistant/src/plugins/defaults/tasks/src/routes.ts` |
| Skill | `assistant/src/config/bundled-skills/tasks/SKILL.md` |
| Tasks view | `clients/web/src/domains/tasks/` |
| Story with in-memory backend | `clients/web/src/domains/tasks/tasks-page.stories.tsx` |
| Phone app | `fane-tasks-phone/` |
| Check script | `scripts/check-tasks-plugin.sh` |
