# Cadet Tasks — design (Track A, phase T0)

Status: draft for review · Branch: `Fane-Work-tasks` · Scope: T0 only (no code yet)

Cadet keeps its own task store. The assistant reads and writes it from chat.
The guardian edits it in a Tasks view in the app, and sees it on a read-only
widget where tasks can be ticked off. The design borrows from Skedpal and
Sunsama: an outline you can expand (summary tasks with nested tasks), kanban
boards by project, a "do date" separate from the deadline, estimates, and
later time-boxing on Google Calendar plus a morning review.

Decisions already made, which this doc does not reopen:

- No sync with Google Tasks, Apple Reminders, Todoist or other task apps.
- The widget is read-only (Today, Next 7 days, per project) and can tick
  tasks off through App Intents. iPhone first, Mac later.
- The editable outline and boards live in a Tasks view in the Cadet app, not
  in the widget.
- **Roadmap (decided 2026-12-01):**
  1. Integrate Tasks into the Mac app: T1 chat tools, T2 Tasks view.
  2. Integrate Tasks into the iPhone app: T2m, the same Tasks view with a
     mobile layout.
  3. Calendars and hours: T4a, after the Tasks views (decided 2026-12-01).
  4. iPhone widget: T5, with in parallel an iPhone **Shortcut** "Add task
     to Cadet" that drops a task into the Inbox (§7.2b, added 2026-12-02).
  5. Mac widget: T7, later.

  T4b planning (build/end your day), T3 capture and T6 automations come
  after that.

- Tasks is a **built-in (default) plugin** (Q1, decided).

---

## 1. What exists today (findings that shape the design)

| Area                                                                     | What the repo does                                                                                                                                                                                                                                                                             | Consequence for Tasks                                                                                                                                                             |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalog plugins (`plugins/mcp-catalog/<name>/`)                          | Each one is `plugin.json` + `mcp.json` (+ `integration.json`) that points at a **remote MCP server**, usually behind OAuth (see `todoist`, `linear`). The bundler (`assistant/scripts/generate-bundled-plugin-packages.ts`) requires a valid `mcp.json`.                                       | Wrong place for a store that Cadet owns. It would need a separate server process, a separate database and no route into the app UI.                                               |
| Default plugins (`assistant/src/plugins/defaults/<name>/`)               | First-party plugins that ship in the assistant binary. They contribute `hooks/`, `tools`, `injectors`, `skills/` and `routes/` (see `memory`, `task-progress`, `cloud-hosted`). Each can be disabled through a `.disabled` sentinel keyed `default-<name>`.                                    | **Home for Tasks:** `assistant/src/plugins/defaults/tasks/` → plugin `default-tasks`.                                                                                             |
| Bundled-skill tools (`assistant/src/config/bundled-skills/*/TOOLS.json`) | A JSON-schema manifest plus executor files. Zod `safeParse` happens inside the tool (e.g. `tools/followups/followup_create.ts`).                                                                                                                                                               | Use the same schema style and the same validation pattern for the Tasks tools.                                                                                                    |
| Persistence                                                              | Bun SQLite + drizzle (`persistence/db-connection.ts`, WAL). Schemas are in `persistence/schema/*.ts`, there are 379 central migrations, and memory has its own `assistant-memory.db`.                                                                                                          | Tasks keeps its own `tasks.sqlite` in the plugin storage dir; plugins may not own main-DB state (see §3).                                                                         |
| Existing "task" words                                                    | `task_progress` cards (the agent's own progress on its work), `followups` (waiting on a reply), schedules.                                                                                                                                                                                     | **Tool prefix `todo_`**, so the model never confuses guardian tasks with its own `task_progress`. The UI still says "Tasks".                                                      |
| Live updates                                                             | Clients subscribe to SSE events with no payload, used as invalidation signals (e.g. `contacts_changed` in `assistant/src/api/events/`). Plugins emit them with `publishEvent`.                                                                                                                 | Add a new `tasks_changed` event.                                                                                                                                                  |
| Web UI                                                                   | `clients/web` (React, routes in `routes.tsx`, features in `domains/<x>/`). The macOS Electron app iframes this bundle. iOS (Capacitor) runs the same bundle.                                                                                                                                   | The Tasks view is a web domain. Desktop gets it for free, and iPhone gets it later with a mobile layout.                                                                          |
| iOS widgets (`clients/ios/App/VoiceActivity/Widgets/`)                   | The extension has **no network and no auth**. The web layer pushes a versioned JSON snapshot through the `WidgetSnapshot` Capacitor plugin into App Group `UserDefaults`, then calls `reloadTimelines`. Staleness is computed in `SnapshotTimeline`. `schemaVersion` must match on both sides. | Reuse the same pattern: a versioned snapshot written by the app, no network in the widget, and an outbox for tick-offs.                                                           |
| macOS native                                                             | Electron app. `scripts/afterPack.js` already compiles Swift `.appex` bundles (Quick Look) with `swiftc`, signs them and puts them in `PlugIns/`. **There is no macOS WidgetKit target yet** and no App Group on macOS.                                                                         | Only matters for the Mac widget (T7, later): a new widget `.appex` plus App Group entitlements on the app and on the extension (see §7.3, Q8). On Mac, T1–T2 need no native work. |
| Timezone                                                                 | Per-turn timezone comes from `daemon/date-context.ts` (`resolveTurnTimezoneContext`).                                                                                                                                                                                                          | "Today" has to work outside a turn (widget, routes), so the plugin needs a durable guardian timezone.                                                                             |

---

## 2. Packaging: the `default-tasks` plugin

As built in T1:

```
assistant/src/plugins/defaults/tasks/
  package.json              name: default-tasks
  hooks/init.ts             open tasks.sqlite; purge tasks deleted more than 30 days ago
  hooks/shutdown.ts         close tasks.sqlite
  hooks/conversation-deleted.ts   clear tasks' link to a deleted conversation (Q12)
  src/
    db.ts, schema.ts        plugin-owned tasks.sqlite: drizzle tables + user_version schema steps
    store.ts                the only module that touches the todo_* tables
    views.ts                today / upcoming / overdue / inbox / project / search /
                            completed / waiting / someday, and project boards
    rrule.ts, dates.ts      repeat rules (RFC 5545 subset) and local-date helpers
    sort-key.ts, ids.ts     fractional ordering keys and prefixed ULID ids
    clock.ts, settings.ts   guardian timezone + task-day start (Q7)
    tool-handlers.ts        todo_* input schemas and executors
    tool-specs.ts           tool names, descriptions and risk (source of TOOLS.json)
    routes.ts               typed REST routes (registered in runtime/routes/index.ts)
    widget-snapshot.ts      widget snapshot builder (§6.2)
    notify.ts               tasks_changed broadcast
    format.ts               text rendering for tool results
  __tests__/                utils, store, tools (incl. TOOLS.json drift), routes
assistant/src/config/bundled-skills/tasks/   SKILL.md + TOOLS.json + thin executors
assistant/src/api/events/tasks-changed.ts    SSE invalidation event
assistant/scripts/generate-tasks-tools-json.ts  regenerates TOOLS.json from the Zod schemas
```

**Tools load on demand.** A default plugin's own `tools` would sit in every
prompt, and a plugin-resident skill may not run host executors. So the
`todo_*` tools ship as the bundled `tasks` skill, the same way Followups and
Schedule do: the model loads the skill when the guardian talks about tasks,
and the tool executors call into the plugin's `src/`. Every tool and route
answers "Tasks is turned off" when the plugin is disabled.

**Timezone (Q7, as built).** "Today" uses the same timezone as the agent loop
(`ui.userTimezone`, then `ui.detectedTimezone`, then the host). The task-day
start hour (default 04:00) is a Tasks setting in `todo_settings`.

Why a default plugin rather than an `mcp-catalog` entry:

- The store has to sit in the assistant process, where it can share the
  database, the events and the routes the app already uses.
- A default plugin can be disabled per assistant, which a core feature
  cannot.
- Tools, skills and routes register through the same mechanisms the memory
  plugin uses.

The REST routes are registered as typed `RouteDefinition`s, like
`schedule-routes.ts`, and not as file routes under `/x/plugins/...`. That way
they land in the generated OpenAPI client that `clients/web` uses
(`openapi-ts.config.ts`). Decided in Q2.

---

## 3. Storage

- **Where (changed during T1):** a plugin-owned SQLite file,
  `<workspace>/plugins-data/default-tasks/tasks.sqlite` (WAL), holding the
  `todo_*` tables. The repo's rule is that plugins own their state: new
  plugins may not use the main `assistant.db`, its schema or the global
  migration chain (enforced by
  `plugins/__tests__/plugin-state-boundary-guard.test.ts`; only the memory
  plugin is exempt). The plugin applies its own schema steps with
  `PRAGMA user_version` (`src/db.ts`), the `init` hook opens the file and the
  `shutdown` hook closes it. The file sits in the workspace, so it travels
  with workspace backups and cloud hosting like other plugin data.
- **IDs:** `tsk_<ulid>`, `prj_<ulid>`, `tbk_<ulid>`, `tln_<ulid>`. ULIDs sort
  by creation time. Tools show these ids to the model.
- **Times:** instants are stored as epoch ms (repo convention). Calendar
  dates such as "do on" and "due on" are stored as local-date strings
  `YYYY-MM-DD`, read in the guardian's timezone. A task due "Friday" must not
  move when the guardian travels.
- **Ordering:** a fractional index string `sort_key` (base-62 LexoRank
  style). Moving an item rewrites one row, not the whole list.
- **Deletes:** soft delete (`deleted_at`). The UI shows Undo for 30 days,
  then a sweep purges the rows.
- **History:** append-only `todo_events` (created, completed, moved, edited
  fields). It drives undo, "completed yesterday" in the morning review, and
  audit of what the assistant changed.

---

## 4. Data model

### 4.1 Entities

```
todo_projects ──< todo_tasks ──< todo_tasks (parent_id: outline nesting, any depth)
                     │
                     ├──< todo_task_links        (email, calendar event, conversation, url, document, attachment)
                     ├──< todo_time_blocks       (T4: calendar time-boxing)
                     └──< todo_events            (history)
todo_series ──< todo_tasks  (recurring: one series, one open instance at a time)
todo_series ──< todo_task_links  (links kept for every instance)
todo_projects ──< todo_board_columns   (optional custom kanban columns; default = status columns)
todo_labels >──< todo_tasks  (via todo_task_labels; cross-project tags such as @waiting or @errand)
todo_priority_levels ──< todo_tasks  (the guardian's own urgency scale, e.g. ASAP / NEXT / NORM)
```

**Project** (UI: "Project". A board is just a way to look at a project. An
"Area" level is left open, see Q5.)

| column                              | type    | notes                                                                       |
| ----------------------------------- | ------- | --------------------------------------------------------------------------- |
| id                                  | text pk | `prj_…`                                                                     |
| name                                | text    | unique among projects that are not archived (case-insensitive)              |
| color                               | text    | canonical hex, shown in widget rows                                         |
| icon                                | text?   | emoji                                                                       |
| parent_project_id                   | text?   | for future areas or folders. Nullable, not used in MVP UI                   |
| board_mode                          | text    | `status` (default) or `custom` (uses `todo_board_columns`)                  |
| sort_key                            | text    | sidebar order                                                               |
| is_inbox                            | int     | exactly one system Inbox project. Tasks created without a project land here |
| archived_at, created_at, updated_at | int     |                                                                             |

**Task**

| column                             | type           | notes                                                                                     |
| ---------------------------------- | -------------- | ----------------------------------------------------------------------------------------- |
| id                                 | text pk        | `tsk_…`                                                                                   |
| project_id                         | text fk        | always set (defaults to Inbox)                                                            |
| parent_id                          | text? fk→tasks | outline nesting. A child always has its parent's `project_id`                             |
| title                              | text           | one line, required                                                                        |
| notes                              | text?          | markdown                                                                                  |
| status                             | text           | `todo` · `in_progress` · `waiting` · `done` · `cancelled`                                 |
| board_column_id                    | text?          | only when the project's `board_mode = custom`                                             |
| priority_level_id                  | text? fk       | the guardian's own urgency level (see _Priority scale_ below). Null means no priority set |
| someday                            | int            | 0/1 toggle for long-term ideas. See _Someday_ below                                       |
| do_on                              | text?          | `YYYY-MM-DD` "plan to work on". Drives **Today** (Sunsama-style).                         |
| due_on                             | text?          | `YYYY-MM-DD` hard deadline                                                                |
| due_at                             | int?           | when the deadline has a time of day (epoch ms). `due_on` stays filled in for grouping     |
| estimate_minutes                   | int?           | Skedpal/Sunsama estimate. Used by T4 planning                                             |
| series_id                          | text? fk       | set when the task is an instance of a recurring series (see 4.3)                          |
| occurrence_on                      | text?          | `YYYY-MM-DD` the occurrence this instance stands for                                      |
| sort_key                           | text           | position among siblings (same parent, or top level in the project)                        |
| board_sort_key                     | text?          | position inside a kanban column (kept apart so the outline order stays stable)            |
| collapsed                          | int            | outline UI state. Server-side so it is the same on every device                           |
| completed_at                       | int?           | set when status becomes done or cancelled                                                 |
| source                             | text           | `chat` · `ui` · `widget` · `email` · `briefing` · `automation`                            |
| created_by                         | text           | `guardian` or `assistant`                                                                 |
| origin_conversation_id             | text?          | the conversation that created it (for "what was this about?")                             |
| on_complete                        | text? (JSON)   | reserved for T6 automations (see 4.5). Ignored until T6 ships                             |
| deleted_at, created_at, updated_at | int            |                                                                                           |

Indexes: `(project_id, parent_id, sort_key)`, `(do_on) WHERE status IN
('todo','in_progress','waiting') AND deleted_at IS NULL`, `(due_on) …same`,
`(series_id, occurrence_on)`.

**Summary tasks.** A task with children is a summary task. It does not have
its own type. Its **progress** is derived (done children / all children, not
counting cancelled ones) and is never stored. Rules:

- Completing a parent asks whether to complete its open children. The tool
  takes `cascade: true|false`. The UI asks in a dialog. The default is to
  complete them.
- Completing the last open child does **not** complete the parent
  automatically. The UI and the tool result suggest it.
- Moving a parent moves its subtree. Changing `project_id` cascades to
  descendants.
- No depth limit is enforced. The UI shows 6 levels before it indents
  further.

**Status vs kanban.** Statuses are fixed so the assistant, the widget and
the views can all reason about them. A board in `status` mode shows one
column per status (Cancelled is hidden). A board in `custom` mode shows
user-defined columns (`todo_board_columns`: `id, project_id, name, sort_key,
maps_to_status`). Each column maps to a status, so dropping a card into a
"Shipped" column sets `status = done`.

**Time block** (T4; the table is created in T1 so later phases need no
schema change)

| column                         | type    | notes                                                                |
| ------------------------------ | ------- | -------------------------------------------------------------------- |
| id                             | text pk | `tbk_…`                                                              |
| task_id                        | text fk |                                                                      |
| starts_at, ends_at             | int     |                                                                      |
| calendar_provider              | text?   | `google`                                                             |
| calendar_id, calendar_event_id | text?   | Google event created through the existing OAuth (`calendar.events`)  |
| state                          | text    | `planned` · `synced` · `orphaned` (event deleted in Google) · `done` |

**Link**

| column        | type         | notes                                                                                                                                                            |
| ------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id            | text pk      | `tln_…`                                                                                                                                                          |
| task_id       | text? fk     | set for a link that belongs to one task or one instance                                                                                                          |
| series_id     | text? fk     | set instead of `task_id` for a link kept across every instance of a recurring series (exactly one of the two is set)                                             |
| kind          | text         | `email` · `calendar_event` · `conversation` · `url` · `document` · `attachment`                                                                                  |
| provider      | text?        | `gmail`, `apple_mail`, `outlook`, `google_calendar`, …                                                                                                           |
| external_id   | text?        | a Gmail message id under `gmail`; a mail's Message-ID under `apple_mail` (see "A mail link and its two ids")                                                     |
| thread_id     | text?        | e.g. Gmail thread id. T6 automations act on the thread                                                                                                           |
| account       | text?        | which connected account (more than one Gmail account is possible)                                                                                                |
| url           | text?        | deep link that opens the item                                                                                                                                    |
| title         | text?        | snapshot of subject or name, so the UI renders without a fetch                                                                                                   |
| meta          | text? (JSON) | e.g. `{from, receivedAt}` for email                                                                                                                              |
| attachment_id | text?        | `kind = attachment` only: a file in the assistant's attachment store (`persistence/attachments-store.ts`). Reserved; file attachments are not designed yet (Q13) |

**Priority scale** (`todo_priority_levels`). Urgency is a scale the
guardian defines, not a fixed High / Medium / Low:

| column      | type    | notes                                                                  |
| ----------- | ------- | ---------------------------------------------------------------------- |
| id          | text pk | `prl_…`                                                                |
| key         | text    | stable slug the tools use (`asap`, `next`, `norm`)                     |
| name        | text    | label shown in the UI (`ASAP`)                                         |
| rank        | int     | ordering, 0 = most urgent. Used to sort Today and boards               |
| color       | text    | chip color in the UI and the widget                                    |
| is_default  | int     | at most one level is applied when a task is created without a priority |
| archived_at | int?    | a removed level stays readable on old tasks                            |

- **Shipped default (T1):** three levels named High / Medium / Low. Each
  guardian can rename them, recolor them, reorder them, or add and remove
  levels; for you that means ASAP / NEXT / NORM. In the MVP the scale is
  changed from chat (`todo_priority_scale`) or config. The settings UI to
  edit it comes after the MVP.
- Tools and the snapshot refer to levels by `key`, so a rename never breaks
  a tool call or the widget. The skill tells the model to use the
  guardian's own words ("make it ASAP").
- Deleting a level asks which level its tasks move to.

**Someday.** Long-term ideas are a single on/off toggle, `someday`, that
takes a task out of normal scheduling and priority management:

- **Hidden** from Today, Next 7 days, boards, overdue counts, the widget and
  the T4 planner. It is listed only in a "Someday" view and in a collapsed
  "Someday" group at the bottom of its project's outline.
- **Scheduling and priority are paused, not erased.** `do_on`, `due_on`,
  the priority level and the series stay stored but nothing uses them: no
  overdue state, no time blocks (any planned blocks are removed from the
  calendar), and the series is paused (no new instances). The UI shows them greyed out.
- **Switching it off** brings the task back with its priority. Dates that
  are now in the past are cleared, and the tool result or UI says so,
  so the task does not come back already overdue.
- The toggle applies to a task and its whole subtree. A subtask can be sent
  to Someday on its own; its parent's progress then ignores it.
- The morning or weekly review (T4) can suggest a few Someday tasks to bring
  back.

The column ships in T1 and the tools can set it. The Someday view and the
toggle in the UI come after the MVP (see §8).

No built-in Backlog: with an adaptable priority scale and custom board
columns, guardians who want one add it themselves (a BACKLOG level, or a
Backlog column).

Labels: `todo_labels(id, name, color)` and `todo_task_labels(task_id,
label_id)`. They are in the MVP because "@waiting on X" and "@errand" filters
are cheap and widely used.

### 4.2 Views (computed in `src/views.ts`, shared by tools, routes and the widget snapshot)

The calendar date is computed in the **guardian timezone**. Day start is
configurable and defaults to 04:00, so a task ticked off at 1 a.m. still
counts toward "today".

- **Today**: open tasks where `do_on <= today` OR `due_on <= today`, plus
  any task with a time block today. They come in three groups: _Overdue_
  (`due_on < today`), _Today_, and _Rolled over_ (`do_on < today` without a
  deadline). Sorted by time block start, then priority level `rank`, then
  `sort_key`. All views below leave out `someday` tasks unless
  they say otherwise.
- **Next 7 days**: open tasks with `do_on` or `due_on` in `[today,
today+6]`, grouped by day, plus one greyed preview row per recurring
  series (see 4.3).
- **Project**: outline of a project, either full tree or filtered to open
  tasks.
- **Board**: tasks of a project grouped by column. Only top-level tasks by
  default, with a "show subtasks as cards" toggle.
- **Inbox**: tasks in the Inbox project (captured, not triaged yet).
- **Someday** (after the MVP): tasks with `someday = 1`, across projects,
  grouped by project.

### 4.3 Recurrence

- Supported subset: `FREQ=DAILY|WEEKLY|MONTHLY|YEARLY; INTERVAL; BYDAY;
BYMONTHDAY; BYSETPOS; COUNT; UNTIL`. The chat tool accepts natural phrases
  ("every weekday", "first Monday of the month") and the model converts them
  to an RRULE. The tool result echoes back a sentence written by a
  `describeRrule()` function, so mistakes show up.

**Series** (`todo_series`). A recurring task is a series plus one open
instance at a time:

| column                 | type        | notes                                                                                          |
| ---------------------- | ----------- | ---------------------------------------------------------------------------------------------- |
| id                     | text pk     | `srs_…`                                                                                        |
| rule                   | text        | RRULE                                                                                          |
| mode                   | text        | `schedule` (fixed calendar) or `after_completion`                                              |
| template               | text (JSON) | what each new instance starts from: title, project, labels, priority, estimate, subtask titles |
| notes                  | text?       | **series notes**: markdown shared by every instance (see below)                                |
| paused_at              | int?        | set by Someday or by "pause this repeat"                                                       |
| ended_at               | int?        | `COUNT`/`UNTIL` reached, or the guardian stopped repeating                                     |
| created_at, updated_at | int         |                                                                                                |

**Instances.** Completing the open instance creates the next one:

- `schedule`: the next occurrence after the current `occurrence_on`.
- `after_completion`: next occurrence counted from the completion date.

The new instance starts from the series `template`, with fresh copies of the
subtasks reset to `todo`. The completed instance stays in history with
everything that was written on it. Skipping an instance ("skip this week")
rolls the series forward without completing it.

**Memory across instances (Sunsama-style).** What you write, attach or link
on a recurring task is not lost when the next instance is created. Each
instance shows three layers:

1. **Series notes and links** (shared). Notes, linked emails, documents and
   attachments that belong to the series. Every instance shows them and
   can edit them, and an edit is visible on all past and future instances.
   Typical use: the checklist for the weekly review, the email thread with
   the accountant for the monthly invoice.
2. **This session** (per instance). The instance's own `notes` and links:
   what happened this time. They stay with that instance.
3. **Previous sessions** (read-only, collapsed). The notes and links of the
   last completed instances, newest first, with their completion dates
   ("Last time — Mon 23 Nov: sent, waiting for payment"). It is a view over
   past instances, not a copy.

Where things go by default:

- Links and attachments added to a recurring task go to the **series**. The
  UI shows a "Keep for next times" toggle, on by default, so a one-off
  link can stay on this session only.
- Notes typed in the main notes box go to **this session**. The series
  notes have their own box, shown above it.
- The chat tools follow the same rule: `todo_update` takes `scope:
"series" | "instance"` for `notes`, `append_notes` and `add_links`. The
  default is `series` for links and `instance` for notes. `todo_get` on an
  instance returns all three layers.
- When a one-off task becomes recurring, its notes and links become the
  series notes and links.

**Preview in Next 7 days (Q6, decided).** Only one instance of a series
exists, so its future occurrences are not stored. Next 7 days shows **one
greyed-out row per series**, on the date of its next occurrence after the
open instance, labelled with the rule ("↻ every day"). It is display only:
it cannot be ticked, and opening it opens the open instance. A daily task
therefore shows once on today (real) and once greyed on tomorrow, not seven
times. Today, boards and outlines never show preview rows.

### 4.4 Provenance and assistant autonomy

- Every write records `created_by`/`source` and a `todo_events` row with the
  conversation id. The Tasks view marks tasks the assistant created or
  changed ("Added by Cadet") and they can be undone.
- Risk levels: create, update and complete are `low`. Delete is `medium`.
  Bulk changes over 20 tasks are `medium`. That way a misheard "clear
  everything" goes through the existing approval flow.

### 4.5 Reserved for T6: `on_complete`

```json
{
  "actions": [
    { "type": "email.archive_thread", "link_id": "tln_…" },
    { "type": "email.apply_label", "link_id": "tln_…", "label": "Done" },
    {
      "type": "email.draft_reply",
      "link_id": "tln_…",
      "instructions": "Confirm it's handled"
    },
    { "type": "notify", "message": "…" }
  ],
  "requires_approval": true
}
```

In T6, a completion hook queues a job. The job runs the actions with the
existing Gmail skill clients, under the normal approval and trust rules. The
column exists from T1 so T6 needs no migration and the model can already
record the intent ("archive the thread when this is done").

---

## 5. Tool schema (T1)

Ten tools, prefixed `todo_`. Every tool validates its input with zod
`safeParse`, the same pattern as `followup_create`, and returns compact
text. Each task appears on one line:
`[ ] tsk_01J… Title · Project · do Tue 3 Dec · due Fri 6 Dec · ~30m · ↻ weekly · 2/5 subtasks`.
Date inputs take `YYYY-MM-DD` or relative words (`today`, `tomorrow`,
`friday`, `+3d`). They are resolved server-side in the guardian timezone, and
the result always states the absolute date.

| Tool                  | Risk   | Purpose                                                                          |
| --------------------- | ------ | -------------------------------------------------------------------------------- |
| `todo_create`         | low    | Create one or more tasks, optionally with nested subtasks in one call            |
| `todo_list`           | low    | Query a view (today / upcoming / overdue / inbox / project / search / completed) |
| `todo_get`            | low    | One task with its subtree, links, time blocks and recent history                 |
| `todo_update`         | low    | Change fields on one or more tasks                                               |
| `todo_complete`       | low    | Complete, reopen, cancel or skip a recurrence (batch)                            |
| `todo_move`           | low    | Reparent, reorder, change project or board column                                |
| `todo_delete`         | medium | Soft delete (with subtree)                                                       |
| `todo_project_list`   | low    | Projects with open counts                                                        |
| `todo_project_upsert` | low    | Create, rename, recolor or archive a project, or set board mode and columns      |
| `todo_priority_scale` | low    | Read or edit the guardian's priority levels (e.g. ASAP / NEXT / NORM)            |

`todo_link` (attach an email or conversation) is included in `todo_create`
and `todo_update` as a `links` array, so the T3 capture flows need no new
tool.

### 5.1 `todo_create`

```json
{
  "type": "object",
  "properties": {
    "tasks": {
      "type": "array",
      "minItems": 1,
      "maxItems": 50,
      "items": { "$ref": "#/$defs/newTask" }
    },
    "parent_id": {
      "type": "string",
      "description": "Create the tasks as children of this task."
    },
    "project": {
      "type": "string",
      "description": "Project name or id. Created if the name is new and create_project is true; otherwise Inbox."
    },
    "create_project": { "type": "boolean", "default": false }
  },
  "required": ["tasks"],
  "$defs": {
    "newTask": {
      "type": "object",
      "properties": {
        "title": { "type": "string" },
        "notes": { "type": "string" },
        "do_on": {
          "type": "string",
          "description": "When the guardian plans to work on it (YYYY-MM-DD or relative)."
        },
        "due_on": { "type": "string", "description": "Hard deadline date." },
        "due_time": {
          "type": "string",
          "description": "HH:MM for a timed deadline."
        },
        "priority": {
          "type": "string",
          "description": "Priority level key or name from the guardian's scale (e.g. asap, next, norm)."
        },
        "someday": {
          "type": "boolean",
          "default": false,
          "description": "Long-term idea: out of scheduling and priority management."
        },
        "estimate_minutes": { "type": "integer", "minimum": 1 },
        "status": { "enum": ["todo", "in_progress", "waiting"] },
        "labels": { "type": "array", "items": { "type": "string" } },
        "recurrence": {
          "type": "string",
          "description": "RRULE (FREQ=WEEKLY;BYDAY=MO)."
        },
        "recurrence_mode": { "enum": ["schedule", "after_completion"] },
        "links": { "type": "array", "items": { "$ref": "#/$defs/link" } },
        "subtasks": { "type": "array", "items": { "$ref": "#/$defs/newTask" } }
      },
      "required": ["title"]
    },
    "link": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": ["email", "calendar_event", "conversation", "url", "document"]
        },
        "provider": { "type": "string" },
        "external_id": { "type": "string" },
        "thread_id": { "type": "string" },
        "account": { "type": "string" },
        "url": { "type": "string" },
        "title": { "type": "string" }
      },
      "required": ["kind"]
    }
  }
}
```

When `kind = conversation` and no `external_id` is given, the tool fills in
the current conversation.

### 5.2 `todo_list`

```json
{
  "type": "object",
  "properties": {
    "view": {
      "enum": [
        "today",
        "upcoming",
        "overdue",
        "inbox",
        "project",
        "search",
        "completed",
        "waiting",
        "someday"
      ],
      "default": "today"
    },
    "priority": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Only these priority level keys."
    },
    "project": { "type": "string" },
    "query": {
      "type": "string",
      "description": "Text search over title and notes (view=search)."
    },
    "labels": { "type": "array", "items": { "type": "string" } },
    "days": {
      "type": "integer",
      "minimum": 1,
      "maximum": 60,
      "default": 7,
      "description": "Window for upcoming/completed."
    },
    "include_subtasks": { "type": "boolean", "default": true },
    "include_done": { "type": "boolean", "default": false },
    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 }
  }
}
```

When results are cut off, the output says so ("+37 more; narrow with
project or labels").

### 5.3 `todo_update`

```json
{
  "type": "object",
  "properties": {
    "ids": {
      "type": "array",
      "items": { "type": "string" },
      "minItems": 1,
      "maxItems": 100
    },
    "set": {
      "type": "object",
      "description": "Fields to change. null clears a field.",
      "properties": {
        "title": {},
        "notes": {},
        "do_on": {},
        "due_on": {},
        "due_time": {},
        "priority": {},
        "someday": {},
        "estimate_minutes": {},
        "status": {},
        "recurrence": {},
        "recurrence_mode": {},
        "project": {}
      }
    },
    "add_labels": { "type": "array", "items": { "type": "string" } },
    "remove_labels": { "type": "array", "items": { "type": "string" } },
    "add_links": {
      "type": "array",
      "items": { "$ref": "todo_create#/$defs/link" }
    },
    "append_notes": { "type": "string" },
    "notes_scope": {
      "enum": ["instance", "series"],
      "default": "instance",
      "description": "Recurring tasks: write notes to this session or to the series notes."
    },
    "links_scope": {
      "enum": ["series", "instance"],
      "default": "series",
      "description": "Recurring tasks: keep links for every instance, or this session only."
    }
  },
  "required": ["ids"]
}
```

### 5.4 `todo_complete`

```json
{
  "type": "object",
  "properties": {
    "ids": {
      "type": "array",
      "items": { "type": "string" },
      "minItems": 1,
      "maxItems": 100
    },
    "action": {
      "enum": ["complete", "reopen", "cancel", "skip_occurrence"],
      "default": "complete"
    },
    "cascade": {
      "type": "boolean",
      "default": true,
      "description": "Also complete/cancel open subtasks."
    }
  },
  "required": ["ids"]
}
```

The result reports any recurrence instance it created and suggests
completing a parent whose children are now all done.

### 5.5 `todo_move`

```json
{
  "type": "object",
  "properties": {
    "ids": { "type": "array", "items": { "type": "string" }, "minItems": 1 },
    "parent_id": {
      "type": ["string", "null"],
      "description": "New parent; null = top level."
    },
    "project": { "type": "string" },
    "column": {
      "type": "string",
      "description": "Board column name or id (custom boards)."
    },
    "before_id": { "type": "string" },
    "after_id": { "type": "string" }
  },
  "required": ["ids"]
}
```

### 5.6 Others

- `todo_get {id, history_limit?}`
- `todo_delete {ids, cascade=true}` → reports how many rows it removed and
  how to undo.
- `todo_project_list {include_archived?}`
- `todo_priority_scale {levels?: [{key, name, rank, color, is_default}],
remove?: {key, move_to}}`: read the scale (no arguments) or replace it.
  This is the tenth tool. Risk is `low`, except removing a level that is in
  use, which is `medium`.
- `todo_project_upsert {id?|name, new_name?, color?, icon?, archived?,
board_mode?, columns?: [{name, maps_to_status}]}`

### 5.7 Skill guidance (`skills/tasks/SKILL.md`)

- Capture the guardian's words. If the deadline is unclear, do not invent
  one. Prefer `do_on` for "I'll do it tomorrow" and `due_on` for "it's due
  Friday".
- For a multi-step request, create one parent with subtasks, not several
  unrelated tasks.
- Before you create a task, search for a similar open one (`todo_list
view=search`) to avoid duplicates.
- After a write, confirm with a short summary that includes absolute dates.

---

## 6. REST routes and the widget snapshot

### 6.1 Routes (`plugins/defaults/tasks/src/routes.ts`, actor principals; read = `settings.read`, write = `settings.write`)

Request bodies reuse the tool input shapes (snake_case); responses are store
rows (camelCase).

```
GET    /todo/views/:view            today | upcoming | overdue | inbox | project | search | completed | waiting | someday
                                    ?project=&query=&labels=a,b&priority=asap&days=&includeSubtasks=&includeDone=&limit=
GET    /todo/projects/:id/board     status or custom columns
GET    /todo/tasks/:id              task + subtree + links + series memory + previous times + history
POST   /todo/tasks                  create (todo_create body, + source: ui|widget)
PATCH  /todo/tasks/:id              update (todo_update body without ids)
POST   /todo/tasks/move             todo_move body
POST   /todo/tasks/complete         todo_complete body
POST   /todo/tasks/batch            {ops: [{op: complete|reopen|cancel|skip_occurrence|delete|update|move, ids, …}],
                                     source, skip_missing}   (multi-select; widget outbox drain)
DELETE /todo/tasks/:id?cascade=     soft delete
POST   /todo/tasks/:id/restore
GET    /todo/projects   POST /todo/projects (upsert)
GET    /todo/priority-levels   PUT /todo/priority-levels
GET    /todo/settings   PATCH /todo/settings {dayStartHour}
GET    /todo/widget-snapshot        §6.2
```

The tools and the routes call the same `store.ts` functions. Every
mutation publishes `{type: "tasks_changed", taskIds?: string[],
projectIds?: string[]}`. Clients use it only to invalidate and re-fetch.

### 6.2 Widget snapshot format (`TasksWidgetSnapshot`, schemaVersion 1)

The **assistant builds the snapshot** (`GET /todo/widget-snapshot`), so the
rules for "today", the timezone and the day start live in one place. The
desktop and mobile shells only pass it on to the App Group. That differs from
the conversations snapshot, which the web layer builds, because those rules
are not trivial and must not drift between TypeScript and Swift.

```jsonc
{
  "schemaVersion": 1,
  "generatedAt": "2026-11-30T08:02:11Z",
  "assistantId": "…", // the client drops a snapshot written for a different assistant
  "timezone": "Europe/Paris",
  "today": "2026-11-30", // local date the views were computed for
  "dayRollsAt": "2026-12-01T03:00:00Z", // next "today" boundary (day start 04:00 local)
  "counts": { "today": 7, "overdue": 2, "doneToday": 3, "next7": 18 },
  "priorityLevels": [
    // the guardian's scale, in rank order
    { "key": "asap", "name": "ASAP", "color": "#E5484D" },
    { "key": "next", "name": "NEXT", "color": "#F5A524" },
    { "key": "norm", "name": "NORM", "color": "#8B8D98" },
  ],
  "today": {
    "groups": [
      { "key": "overdue", "title": "Overdue", "taskIds": ["tsk_a"] },
      { "key": "today", "title": "Today", "taskIds": ["tsk_b", "tsk_c"] },
    ],
  },
  "next7": { "days": [{ "date": "2026-12-01", "taskIds": ["tsk_d"] }] },
  "projects": [
    {
      "id": "prj_1",
      "name": "Launch",
      "color": "#5B7CFA",
      "icon": "🚀",
      "openCount": 12,
      "taskIds": ["tsk_e", "tsk_f"],
    },
  ],
  "tasks": {
    // flat dictionary, each row stored once and referenced by id
    "tsk_a": {
      "title": "Send Q4 invoice",
      "projectId": "prj_1",
      "parentTitle": null, // breadcrumb for subtasks shown out of their tree
      "status": "todo",
      "priority": "asap", // level key; name and color come from "priorityLevels"
      "doOn": "2026-11-29",
      "dueOn": "2026-11-28",
      "dueAt": null,
      "isOverdue": true,
      "blockStartsAt": null, // time-box today, if any (T4)
      "estimateMinutes": 20,
      "subtasks": { "done": 1, "total": 3 },
      "recurring": false,
      "isPreview": false, // true for the greyed next-occurrence row of a series (Next 7 only; not tickable)
      "hasEmailLink": true,
    },
  },
}
```

Limits, enforced by the builder and again by the native writer as in
`WidgetSnapshotPlugin`:

- Today ≤ 20 tasks.
- Next 7 ≤ 30 tasks.
- At most 8 projects (the most recently touched open projects, or the
  pinned ones), each with ≤ 10 tasks.
- Titles truncated to 120 characters.
- Whole blob ≤ 64 KB.

There are no notes, links or email subjects in the payload. The widget can be
read on a locked screen, so only titles go there, the same rule the
conversation widget follows. Q9 covers an option to mask titles on the lock
screen.

**Staleness:** the widget redraws at `dayRollsAt`, so "Today" never shows
yesterday. After 12 h without a refresh it shows a quiet "Updated 12 h ago"
line, but keeps the rows. A task list does not go stale the way "working on
it…" does.

### 6.3 Tick-off outbox (`TasksWidgetOutbox`, schemaVersion 1)

The widget has no network and no auth. An App Intent therefore records the
action locally and the app applies it:

```jsonc
{ "schemaVersion": 1,
  "actions": [ { "id": "uuid", "taskId": "tsk_a", "op": "complete" | "reopen",
                 "at": "2026-11-30T08:15:00Z", "snapshotGeneratedAt": "…" } ] }
```

1. `ToggleTaskIntent.perform()` appends to the outbox, then calls
   `reloadTimelines`.
2. The widget draws the snapshot **with the outbox applied on top**. A
   ticked task shows a check mark, then falls out of Today on the next
   redraw.
3. The app drains the outbox: it watches the file (macOS) or checks on
   foreground (iOS), sends `POST /todo/tasks/batch`, refetches the snapshot,
   writes it, and removes only the actions it applied. Actions are
   idempotent: completing a task that is already done does nothing.
4. An action whose task no longer exists is dropped. One that fails for
   another reason is retried with backoff, and dropped after 24 h with a
   notification.

Storage on iPhone (T5): the two blobs go into App Group `UserDefaults`
through a new `TasksWidget` Capacitor plugin, next to `WidgetSnapshotPlugin`.
The extension and the app use the existing per-environment `AppGroupID`.

Storage on Mac (T7, later): two JSON files in the App Group container
(`~/Library/Group Containers/<TEAMID>.ai.mycadet.macos/`):
`tasks-widget-snapshot.json` and `tasks-widget-outbox.json`. The writes are
atomic (temp file + rename). A file is used rather than `UserDefaults`
because Electron's main process can write a file without a native bridge.
The outbox is changed by two processes, so both sides use an `flock` on a
sidecar `.lock`.

---

## 7. Surfaces

### 7.1 Tasks view panel (T2 on Mac, then T2m on iPhone)

**As built (T2, 2026-12-01):** route `/assistant/tasks` (full-width page,
outside the About Assistant chrome): `/assistant/tasks/:view` for Today,
Upcoming, Inbox, Waiting, Someday and Completed,
`/assistant/tasks/project/:id` (`?mode=board` for the board), `?q=` for
search, `?task=` for the open task. A **Tasks shortcut sits at the top of
the conversation list, right above Pinned** (pill, or icon tile on the
collapsed rail). Code: `clients/web/src/domains/tasks/`, strings in the
`tasks` i18n namespace (en, es, ru, zh, zh-TW).

**Revised 2026-12-02 (guardian feedback):** six sections, `/assistant/tasks/:section`:

- **Today** and **Next 7 days**: lists of next steps (with the greyed
  preview of a repeating task's next time).
- **Inbox = triage**: open tasks still missing a project, a duration, a
  deadline (a repeating task's schedule counts) or a priority, each row
  saying what is missing. Summary tasks and Someday ideas only need a title
  and a project, so a parked idea leaves the Inbox once it has a project.
- **Outline**: every project as a first-level node, the Inbox first (it
  plays SkedPal's "Home"), tasks nested below, SkedPal-style: duration chip,
  first line of the notes, stacked icon for summary tasks. Drag a task onto
  another to place it after it (any project), onto a project name to move it
  there; Tab nests. A project name zooms in (`?focus=`).
- **Boards**: tabs at the top, All plus one per project (`?board=`); only
  the lowest level of tasks (no subtasks) appears, each card naming its
  parent. Board settings come later.
- **Someday**: parked ideas by project.
- **Summary tasks are hard to close**: no tick box while subtasks are
  open; "Complete with its subtasks…" asks for confirmation. The server
  refuses to close a task with open subtasks unless `cascade: true`, for the
  chat tools too.
- **Projects stay a separate record** (decided): shown as first-level nodes
  in the outline. "Turn into a project" (top-level task) and "Turn into a
  task" (project) convert between the two. Projects as true top-level tasks
  remains an option if inherited settings or sub-projects are needed.

- **Where:** new web domain `clients/web/src/domains/tasks/`, with route
  `/assistant/home/tasks` (next to `schedules`, `inbox` and `library`) plus a
  sidebar entry. The macOS app shows it inside the iframed web bundle, so the
  Electron shell needs no changes. The iPhone app (Capacitor, same web
  bundle) reuses the same domain in T2m with a mobile layout: a tab or menu
  entry, List and Outline as full-screen views, swipe to complete or
  reschedule, and Board scrolling sideways one column at a time.
- **Left rail:** Today · Upcoming · Inbox · Projects list (with counts) ·
  Labels.
- **Main pane** switches between:
  - **List**: grouped Today and Upcoming, with drag to reschedule onto a day
    heading.
  - **Outline** (per project): an expandable tree with the usual outliner
    keys. Enter adds a sibling, Tab / Shift-Tab indents and outdents,
    ⌘↑/⌘↓ reorders, Space completes, ⌘. collapses and expands, and `/` opens
    an inline field editor (dates, estimate, labels). Summary tasks show a
    progress ring.
  - **Board** (per project): status or custom columns, cards for top-level
    tasks (with a toggle for subtasks), drag between columns. Built on the
    same `sort_key`/`board_sort_key` move API.
- **Detail drawer:** notes (markdown), dates, recurrence picker (shows the
  `describeRrule` sentence), estimate, labels, links (email shows subject and
  an "Open in Gmail" button; conversation opens the chat), history ("Added by
  Cadet from chat · Undo").
- **Data:** generated OpenAPI client, query cache keyed by view, optimistic
  mutations, and invalidation on `tasks_changed` over the existing SSE
  stream.
- **Chat bridge:** "Ask Cadet" on a task or selection opens or prefills a
  conversation with the task ids. Tool results in chat link to
  `/assistant/home/tasks?task=tsk_…`.
- **Widget snapshot writer (iPhone, T5):** the web layer inside the iPhone
  app fetches `/todo/widget-snapshot` on `tasks_changed` (debounced 2 s), at
  `dayRollsAt`, on launch and when the app comes to the foreground. It writes
  the snapshot through the `TasksWidget` Capacitor plugin, drains the
  outbox, and clears both on sign-out, the same way
  `useNativeWidgetSnapshotSync` handles the conversation widget. On Mac
  (T7), the same hook writes through a preload IPC call instead (see Q3).

### 7.2 iPhone widget (T5)

- **Where:** new widgets in the existing VoiceActivity extension
  (`clients/ios/App/VoiceActivity/Widgets/`), registered in
  `VoiceActivityBundle` next to Catch Up, Status and Quick Actions. No new
  extension target and no new App Group: they reuse `AppGroupID`,
  `WidgetTheme` and `WidgetActionControls`.
- **Widgets:**
  - _Today_ (small: count + next 3 tasks; medium: up to 6 rows with tick
    circles; large: Overdue + Today groups). Lock Screen accessory: count
    of tasks left today.
  - _Next 7 days_ (medium/large, day headers).
  - _Project_ (configurable: `AppIntentConfiguration` with a project picker
    fed from the snapshot's `projects`).
- **Interactions:** the tick circle is `Button(intent: ToggleTaskIntent)`
  (iOS 17+, the app's deployment target). Tapping a row opens
  `cadet://tasks/<id>` in the Tasks view. A "+" opens the app on a new task.
- **Timeline:** a `TasksSnapshotProvider` modeled on `SnapshotProvider`,
  with one extra scheduled entry at `dayRollsAt` (§6.2).
- **Code reuse for later:** the snapshot/outbox `Codable` models and row
  views are written so they can move into a small Swift package that the
  Mac widget (T7) shares.

### 7.2b iPhone Shortcut: "Add task to Cadet" (with T5)

Decided 2026-12-02: when the iPhone app ships, an Apple Shortcuts action
creates a task card in parallel with the widget. The task always lands in
the **Inbox** (no project, duration or deadline needed), to be triaged
there like any quick capture.

- **What the guardian gets:** an "Add task to Cadet" action in the
  Shortcuts app, usable from Siri ("Add a task in Cadet"), the Action
  button, Control Center, the Share sheet (shared text or a link becomes
  the title, the URL a task link) and the guardian's own automations.
  Parameters: title (asked if empty), optional notes. Nothing else, so it
  stays a one-step capture.
- **How:** an `AddTaskIntent` (App Intents, iOS 17+) exposed through an
  `AppShortcutsProvider`, so it appears without setup. Like the widget tick
  it does not call the assistant itself: it appends a `create` action to the
  same App Group outbox (§6.3), shows "Added to your Cadet Inbox" and ends.
  The app drains it on the next foreground (or background refresh) with
  `POST /todo/tasks` (`source: "shortcut"`). It therefore works offline and
  needs no token in the extension.
- **Outbox change:** `op` gains `"create"` with `{ title, notes?, url? }`
  and a client id, so a retried drain never creates the task twice.
  `source` gains `shortcut` on tasks.
- **Open point:** if the iPhone app's native layer later holds an
  assistant token, the intent can post straight away instead of waiting
  for the app to open; the outbox stays as the offline fallback.
- The Mac gets the same action later with the Mac widget (T7), if useful.

### 7.3 Mac widget (T7, later)

The same widgets, built as a WidgetKit `.appex` in
`clients/macos/native/widgets/CadetTasksWidget/`, compiled and signed in
`scripts/afterPack.js` like the Quick Look extensions, and embedded in
`Cadet.app/Contents/PlugIns/`. It needs App Sandbox + App Group
`<TEAMID>.ai.mycadet.macos[.staging|.dev]` on both the extension and the
Electron app. Open points for that phase: Q3 and Q8.

---

## 8. Later phases (only the hooks this design leaves for them)

- **Priority scale and Someday in the UI (after the MVP):** a settings page
  to edit the scale, the Someday view, and a quick "send to Someday" action in the outline, on the board and from the widget's row menu.
- **Saved views (long term):** views defined as a filter on labels,
  priority levels, the Someday toggle, projects and dates, e.g. "ASAP across all
  projects", "@errand this week", "Someday ideas tagged #product". A view is stored
  as `todo_saved_views(id, name, icon, filter JSON, sort, layout =
list|board|outline)`. It appears in the Tasks view's left rail, can be
  picked in the widget's Project configuration, and can be read from chat
  (`todo_list view=saved:<id>`). The T1 query layer already takes these
  filters, so this adds no schema change to tasks.

- **T3 capture:** "Make this a task" from an email (Gmail skill → `todo_create`
  with an `email` link), from a briefing item, and from a chat message
  (message action → prefilled `todo_create`). New tasks land in Inbox unless
  a project is clear.
- **T4 planning:**
  - `todo_plan_day` / `todo_timebox` tools write `todo_time_blocks` and
    create Google Calendar events through the existing OAuth connection
    (`calendar.events`). They read free/busy (`calendar.readonly`) to suggest
    slots, Skedpal-style, using `estimate_minutes`.
  - The morning review is a mode of the `daily-briefing` / `start-the-day`
    skills. It covers yesterday's completions (from `todo_events`), the
    rolled-over tasks, a proposed Today list and time-blocks, and one
    confirmation.
  - An optional injector adds a compact "Today" block to the prompt (off by
    default, mirroring `task-progress`).
- **T6 automations:** a completion hook reads `on_complete` and queues a
  job. Actions run through the Gmail clients under the normal approvals
  (§4.5).

---

## 8b. Timeboxing settings: calendars and hours (proposal, added 2026-12-01)

Before T4 can put tasks on a calendar, the guardian has to say **which
calendar** each project's time blocks go to, and **which hours** may be used
(e.g. Work 08:00–19:00 on weekdays, Personal 08:00–21:00 every day). The
planner reads these settings; it never guesses.

### What exists (investigation)

- **Calendar skills exist** for Google (`skills/google-calendar`) and
  Outlook (`skills/outlook-calendar`). Both offer `list`, `get`, `create`,
  `availability` (free/busy) and `rsvp`, with `--account` for several
  connected accounts. Both ask the guardian to confirm **each** event they
  create, and neither can update or delete an event or list calendars from
  its command line (the Google library has a `listCalendars` function that
  no command exposes).
- **The OAuth layer is reachable in-process.**
  `oauth/connection-resolver.ts` resolves a connection by provider and
  account (`resolveOAuthConnection("google", {account, requiredScopes})`)
  and returns an object that makes authenticated requests.
  `listActiveConnectionsByProvider()` lists every connected account. Scopes
  already granted cover what timeboxing needs: Google
  `calendar.readonly` + `calendar.events`, Microsoft `Calendars.ReadWrite`.
- **Not covered by those scopes:** creating a new, dedicated "Cadet" calendar
  on Google needs the broader `calendar` scope. Time blocks therefore go to a
  calendar the guardian already has (Q14).

**Consequence:** Tasks talks to calendar APIs **directly through the OAuth
layer**, not through the calendar skills' scripts. That avoids one
confirmation per event (the guardian confirms the whole plan once, T4) and
gives us update and delete, which moving or finishing a time block needs.
The calendar skills stay as they are for ordinary event management.

### Settings model

```
todo_calendars ──< todo_projects.target_calendar_id
todo_time_maps ──< todo_projects.time_map_id, todo_calendars.time_map_id
```

**Linked calendar** (`todo_calendars`): a calendar the guardian enabled for
Tasks.

| column            | type    | notes                                                             |
| ----------------- | ------- | ----------------------------------------------------------------- |
| id                | text pk | `cal_…`                                                           |
| provider          | text    | `google` · `outlook`                                              |
| account           | text    | connected account label (email), as the OAuth layer names it      |
| external_id       | text    | provider calendar id (`primary`, or an id from the calendar list) |
| name, color       | text    | copied from the provider for display                              |
| use_for_busy      | int     | its events block time when finding slots (default 1)              |
| use_for_blocks    | int     | time blocks may be written here (default 0; needs write access)   |
| is_default_target | int     | where blocks go when a project names no calendar (at most one)    |
| time_map_id       | text?   | hours for blocks on this calendar, if the project sets none       |

**Time map** (`todo_time_maps`, Skedpal's term): named hours when blocks
may be placed.

| column     | type        | notes                                                                                                                                  |
| ---------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| id         | text pk     | `tmp_…`                                                                                                                                |
| name       | text        | "Work hours", "Evenings & weekends"                                                                                                    |
| windows    | text (JSON) | `[{"days":[1,2,3,4,5],"start":"08:00","end":"19:00"}, …]` in the guardian timezone; several windows per day allowed (e.g. a lunch gap) |
| is_default | int         | used when neither the project nor its calendar names one                                                                               |

Shipped default: one time map "Default hours", every day 08:00–21:00.

**Per project:** three new columns on `todo_projects`:
`target_calendar_id` and `time_map_id` (nullable), and `block_show_as`.

- **`block_show_as`** (decided 2026-12-01): whether this project's blocks
  appear to others as `busy` (default) or `free`. Written as Google
  `transparency` (`opaque` / `transparent`) and Outlook `showAs`
  (`busy` / `free`). Busy protects focus time from invitations; free keeps
  blocks as a private plan that others can still book over. Per project for
  now; per-task overrides can come later. Changing the setting updates the
  project's future blocks already on the calendar.
- Whatever the setting, Cadet's own blocks always count as taken when Cadet
  plans, so it never double-books two tasks into the same slot.

**Resolution for a task** (what the planner reads):

1. **Calendar:** project's `target_calendar_id`, else the default target
   calendar. If neither is set, the planner asks the guardian to choose one.
2. **Hours:** project's time map, else the target calendar's time map,
   else the default time map.
3. **Busy time:** events on every calendar with `use_for_busy`, plus
   existing Cadet time blocks.

Task-level overrides ("this one only in the morning") are left for later
(Q15).

### Surfaces

- **Tasks settings page** (in the Tasks view, T2): pick calendars from every
  connected Google and Outlook account (with a "Connect a calendar" link to
  the existing OAuth flow), tick busy/blocks, choose the default target, and
  edit time maps on a weekly grid. Each project's settings drawer gets
  "Time blocks go to [calendar]", "Hours [time map]" and "Show blocks as
  [busy | free]".
- **Chat:** a `todo_timebox_settings` tool reads and changes the same
  settings ("put Work blocks on my work calendar, 8 to 7 on weekdays").
- **Routes:** `GET /todo/calendars/available` (live list from each
  connected account), `GET/PUT /todo/calendars`, `GET/PUT /todo/time-maps`,
  and the project upsert gains `target_calendar_id` and `time_map_id`.

### Writing blocks (T4, for reference)

Events carry a marker so Cadet can find its own blocks again: Google
`extendedProperties.private.cadetTaskId`; Outlook a single-value extended
property plus a "Cadet" category. A block whose event was moved in the
calendar follows the move; a deleted event marks the block `orphaned`.

### Where blocks go (Q14, decided 2026-12-01)

- **No dedicated calendar, and Cadet never creates calendars.** Neither the
  Tasks plugin nor anything else in Cadet creates a "Cadet" calendar. Blocks
  go only to calendars the guardian already has.
- **Each project is assigned a calendar** on the Tasks settings page, which
  lists every calendar of every connected Google and Outlook account (live
  from the providers through the OAuth layer). The guardian can also mark
  calendars as "counts as busy" and set the hours (time map).
- A project with no assigned calendar uses the optional default calendar from
  the same page; with neither, the planner asks the guardian to pick one and
  does not write anything until it is set.
- Existing permissions suffice: Google `calendar.events` + `calendar.readonly`,
  Outlook `Calendars.ReadWrite`. No reconnect is needed.

### Approvals: build your day / end your day

How Cadet approves today (`permissions/`): every tool has a risk level (low,
medium, high); each execution context (conversation, background, headless)
has an auto-approve threshold, `low` by default; anything above the
threshold asks the guardian, per call (allow or deny). The calendar skills
add their own confirmation for every event they create.

Timeboxing should not mean one prompt per block. Proposal:

- **Narrow write tools.** Tasks only ever creates, moves or deletes **its own
  blocks** (events carrying the Cadet marker, no attendees, on a calendar the
  guardian enabled for blocks). It never edits other events or invites
  anyone. Within those limits the writes are reversible, so the apply tool can
  be `low` risk: auto-approved at the default threshold.
- **Build your day** (morning, on demand or scheduled): Cadet reads the
  calendars, proposes a plan (tasks for today, blocks in the time maps around
  busy time) and shows it as one card. The guardian accepts, edits or
  rejects once. Accepting calls `todo_plan_apply(plan_id)`, which writes
  exactly the accepted plan. If the guardian's threshold is stricter than
  `low`, that is still one prompt, not one per block.
- **End your day** (evening): ticks off what was done, rolls unfinished tasks
  to tomorrow or Someday, trims or removes today's unused Cadet blocks, and
  notes what to carry into tomorrow's build. Same one-card, one-accept
  pattern.
- **Running unattended** (a schedule fires the build at 7:30): background
  context has its own threshold. By default Cadet prepares the plan and sends
  a notification to accept it. An "apply my day plan automatically" setting
  lets the guardian skip that step, scoped to Cadet's own blocks only.

### Phasing

Split T4 in two:

- **T4a: calendars and hours.** Settings tables, calendar discovery through
  the OAuth layer, the settings tool and routes, the settings page in the
  Tasks view. Read-only towards calendars (it lists calendars and reads
  free/busy, writes nothing).
- **T4b: planning.** Slot finding, `todo_plan_day` / `todo_timebox`,
  writing and syncing blocks, the morning review.

**Which task gets the hours first (decided 2026-12-10).** When several tasks
could take the same free hours, including tasks of two projects whose time
maps overlap, the planner fills in this order:

1. a task due today or overdue, earliest `due_on` first;
2. priority level `rank` (ASAP before NEXT before NORM, then no priority);
3. inside a level, the board order (`board_sort_key`, else `sort_key`).

The board order is **one ranking across all projects** (since 2026-12-10;
it was per project before). The guardian sets it by dragging cards on the
board by priority; "All projects" is the master list and a project's board
shows the same ranking, filtered. So two ASAP tasks of different projects
always have a defined order, and the planner never has to guess.

**T4b in steps:**

1. **Proposal, read-only (built 2026-12-10).** `src/plan-day.ts`: today's
   tasks (no summary tasks) placed in the free time left today, inside each
   project's hours and around the blocking events of the calendars that
   count as busy, in the order above. Blocks sit on a 15-minute grid; a task
   longer than any free slot is split (parts of 30 minutes or more); a task
   without a duration, a waiting task and a task with no room are listed
   with the reason. Tool `todo_plan_day` (no arguments) and route
   `GET todo/plan/day`. Nothing is written, to a calendar or to the store.
   Known limit: first fit, earliest slot. A task whose project has wide
   hours may take an hour that a later task with narrow hours needed.
2. **Draft plan** kept in the store (survives reloads), with the guardian's
   changes: move, resize, remove, pull in, delay.
3. **Plan my day page** in the web app (day grid, drag from the list).
4. **Save the plan**: write the blocks to each project's calendar in one
   confirmation, then two-way sync and End your day. Before it: the
   tool-risk review of §14.2.

T4a comes after the Tasks views (T2, T2m), because its settings page lives
there (decided 2026-12-01).

## 8c. Staying safe across Cadet releases (added 2026-12-05)

Tasks lives in the fork and is compiled into Cadet, so each Cadet release is
merged into `Fane-Work-tasks`. What keeps that safe:

- **One check for everything:** `scripts/check-tasks-plugin.sh` type-checks
  the assistant and the web app, lints and format-checks the Tasks files,
  runs the Tasks tests (including the plugin-state boundary guard and the
  tool schema drift test), regenerates the web API client and runs knip.
  Type errors only fail the check in files this branch adds or changes, so
  breakage already on `main` does not hide ours. The GitHub workflow
  `tasks-plugin.yaml` runs it on every push to `Fane-Work-tasks`.
- **No lint debt (added 2026-12-06):** upstream pins its lint warning count
  and lowers it each release, and its warnings tend to become errors (0.14.1
  turned two of ours into failures). The check allows 0 warnings in the
  assistant Tasks files and 1 in the web ones (`data as T` in
  `tasks-api.ts`, until the routes declare typed reply schemas instead of
  `Loose`). Lower these numbers, never raise them.
- **Upgrade routine:** follow Cadet **release tags** (`vX.Y.Z`), not upstream
  `main`, so the branch matches the installed `cadet`. Merge the tag, fix the
  few shared-file conflicts, run `BASE_REF=vX.Y.Z scripts/check-tasks-plugin.sh`,
  push, then upgrade `cadet` to the same version (steps in `try-tasks.md`).
- **Early warning:** the `Tasks vs new Cadet release` workflow on the fork's
  `main` (scheduled workflows only run from the default branch) trial-merges
  the newest release into a throwaway copy of this branch every day and runs
  the check. It never pushes; a failed run is emailed by GitHub.
- **Data safety:**
  - Schema steps run in the plugin's own database (`PRAGMA user_version`);
    `src/fixtures/tasks-v1.sql` is a frozen real v1 store that every
    later step must open without losing data (`upgrade.test.ts`). Never edit
    it; add a new fixture per released schema version.
  - Before applying schema steps to an existing store, a copy is kept as
    `tasks.sqlite.before-v<N>.bak`.
  - A store written by a newer schema (e.g. after rolling Cadet back) is
    refused and left byte-for-byte untouched; routes answer 503 and the
    tools say why.
  - Daily backups in `plugins-data/default-tasks/backups/`, last 7 kept.
  - **Export tasks** (Tasks sidebar, or `GET todo/export`) downloads every
    project, task, series, link, label, setting and history event as one
    versioned JSON file (`format: "cadet-tasks"`). Import is not built yet.
- **Shared files kept to one-liners:** route registration, plugin
  registration, the `tasks_changed` event in the event union and two web
  stream lists, the web route spread (`...tasksRoutes`), the sidebar
  shortcut, and the i18n namespace registry. All Tasks copy lives in the
  plugin's own `tasks.json` catalogs.
- **Touch points in Cadet** (the only files a release can conflict with):
  `assistant/src/api/index.ts`, `assistant/src/plugins/defaults/index.ts`,
  `assistant/src/runtime/routes/index.ts`,
  `clients/web/src/domains/chat/components/assistant-side-menu.tsx`,
  `clients/web/src/domains/chat/hooks/use-stream-event-handler.ts`,
  `clients/web/src/domains/chat/utils/chat.ts`,
  `clients/web/src/i18n/{catalogs.ts,i18next.d.ts,namespaces.ts}`,
  `clients/web/src/routes.tsx`, `clients/web/src/utils/routes.ts`.
  Everything else is new files. Check this list with
  `git diff --stat vX.Y.Z...HEAD` after each merge and keep it current.
- **Still a risk:** the plugin imports about 15 internal Cadet modules
  (routes, auth policy, OAuth, config, event hub, time zone). A refactor
  there breaks the build (caught by the check), not the data. Upstreaming
  Tasks, or a stable plugin API, removes this cost.

## 9. Phase plan and acceptance

| Phase      | Deliverable                                                                                                                                        | Done when                                                                                                                                                                                              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T1         | Migration + `default-tasks` plugin + 10 tools + skill + routes + `tasks_changed`                                                                   | From chat: create a nested plan, list Today, complete with cascade, recurring weekly task rolls forward; unit tests on store, views, rrule, ordering; tool schemas covered by a TOOLS-style drift test |
| T2         | `domains/tasks` web view (List, Outline, Board, drawer) in the Mac app                                                                             | Keyboard-only outline editing, drag on boards, live update when the assistant edits from chat, Storybook stories                                                                                       |
| T2m        | Same view in the iPhone app, mobile layout                                                                                                         | Today, Outline and Board usable one-handed; swipe to complete or reschedule; live update from chat                                                                                                     |
| T5         | iPhone widgets + `TasksWidget` Capacitor plugin + snapshot writer + outbox drain                                                                   | Widgets show Today/Next 7/Project; a tick shows in the widget at once and reaches the assistant on the next app foreground; no titles left after sign-out                                              |
| T4a        | Calendars and hours: `todo_calendars`, `todo_time_maps`, project calendar/hours, discovery through the OAuth layer, settings tool, routes and page | Guardian picks calendars across Google and Outlook accounts, sets hours per project or calendar; `todo_timebox_settings` reads back the resolved calendar and hours for any task                       |
| T4b        | Planning: slots, time blocks on the calendar, morning review                                                                                       | A day plan is proposed, confirmed once and written; moving or deleting an event in the calendar is reflected on the block                                                                              |
| T7 (later) | Mac widget                                                                                                                                         | Same as T5, plus packaging inside the Electron app (Q8)                                                                                                                                                |

---

## 10. Open questions

1. **Q1 — Plugin shape. Decided:** built-in default plugin
   (`assistant/src/plugins/defaults/tasks`), no catalog entry.
2. **Q2 — How the Tasks screen talks to the assistant. Decided: A.** This is not
   about the chat tools. It is about the API the Tasks view calls to load
   and change tasks. Two options:
   - **A. Core typed API (chosen).** Endpoints declared like the
     Schedules ones (`runtime/routes/todo-routes.ts`). They are included in
     the API description the web app generates its client from, so the
     Tasks screen gets typed functions and a mismatch fails at build time.
     The cost: this one file sits outside the plugin folder, and its
     endpoints must answer "Tasks is disabled" when the plugin is off.
   - **B. Plugin-local routes.** Handler files inside the plugin folder,
     served under `/x/plugins/default-tasks/…`. Everything lives in one
     folder, but the web app does not get a generated client, so the Tasks
     screen hand-writes its request and response types.
3. **Q3 — Who writes the Mac snapshot? (deferred to T7)** Two options:
   - The renderer (web layer, already holds the session) through a new
     preload IPC call.
   - The Electron main process, by calling the assistant itself. That keeps
     working when no window is open, but means the main process needs its
     own authenticated connection.

   Which does the shell team prefer? It also decides whether ticks from the
   widget are applied while the app sits only in the menu bar.

4. **Q4 — Ticks when the app is not running.** With the outbox design, a
   tick from the iPhone widget stays optimistic until the app next comes to
   the foreground. Options:
   - Accept this for the MVP.
   - Have the intent wake the app (`openAppWhenRun`, which brings the window
     forward and is bad UX).
   - Let the extension call a local daemon over loopback with a scoped,
     widget-only token. This works for local assistants only, and adds
     network-client entitlement and token handling.
5. **Q5 — Hierarchy. Decided: projects + labels, no Area level for now.** Do we need an "Area" level above projects
   (Personal / Work) for the boards and the widget picker, or are projects
   plus labels enough for the MVP? `parent_project_id` is reserved either
   way.
6. **Q6 — Recurrence display. Decided:** one greyed preview row per series
   in Next 7 days (§4.3). Notes, links and attachments carry over between
   instances through the series (§4.3, "Memory across instances").
7. **Q7 — Guardian timezone and day start outside a turn. Decided: plugin config `tasks.timezone` / `tasks.dayStartHour`, filled in from the last turn's timezone.** Is there a
   durable per-guardian timezone setting the plugin can read? Or do we add
   `tasks.timezone` / `tasks.dayStartHour` to the plugin config, filled in
   from the last turn's timezone?
8. **Q8 — Mac App Group and signing (deferred to T7).** We need to confirm that a
   `swiftc`-built WidgetKit `.appex` (no Xcode project) inside an Electron
   app with Developer ID signing is found by WidgetKit and can use a
   team-prefixed App Group without a provisioning profile. If not, T7 needs
   an Xcode project (or `xcodebuild`) step in packaging. A spike is
   recommended before T7.
9. **Q9 — Privacy on the lock screen and desktop.** Do we offer "hide task
   titles in widgets" (show counts only)? Do projects marked private stay
   out of the snapshot altogether?
10. **Q10 — Tool prefix. Decided: `todo_`.** `todo_` avoids confusion with the agent's own
    `task_progress`. Is that acceptable, or does the product want `task_`
    for the model as well?
11. **Q11 — Multi-device and cloud. Decided: online-only editing for the MVP** (last loaded list stays readable offline; edits are blocked until reconnected; widget ticks go through the outbox). For cloud-hosted assistants the store
    lives with the assistant, so every client sees the same data. Confirm
    that the Tasks view needs no offline editing for the MVP (no local
    replica or conflict resolution).
12. **Q12 — Conversation deletion. Decided: null the link in the `conversation-deleted` hook.** When a conversation is deleted, should
    tasks it created keep their `origin_conversation_id` link (dangling) or
    have it nulled through the existing `conversation-deleted` hook? The
    doc proposes nulling it.
13. **Q13 — File attachments.** Attaching documents to a task (PDF, image,
    file from chat) is not designed yet. The link table reserves
    `kind = attachment` + `attachment_id`, pointing at the assistant's
    existing attachment store, so series memory already covers them. To
    decide in T2: upload from the Tasks view, size limits, and whether
    deleting a task deletes its files.
14. **Q14 — Where time blocks go. Decided:** no dedicated calendar and no
    calendar creation by Cadet; each project is assigned one of the
    connected calendars on the settings page (§8b). The unattended "apply my day plan automatically" question, and the
    rest of T4b, will be discussed once the task-management MVP is running.
15. **Q15 — Hours below project level. Decided:** hours per project for now;
    per-label or per-task hours can come later.

---

## 11. Audit and improvements (2026-12-07)

Audit of `Fane-Work-tasks` at `9ced4f3162`: the plugin
(`assistant/src/plugins/defaults/tasks`), its routes and the web view
(`clients/web/src/domains/tasks`). `scripts/check-tasks-plugin.sh` ends
"OK" (58 assistant tests, 33 web tests, 1 allowed web lint warning). The
three bugs below were reproduced with a throwaway test against an in-memory
store; no code was changed.

### 11.1 Bugs found

| #   | Problem                                                                                                                                                                                                                                                           | Where                           | Suggested fix                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| B1  | **Cancelling one occurrence of a repeating task loses its subtasks for good.** The cascade marks the subtasks cancelled, then the next occurrence copies every subtask except the cancelled ones, so it is created empty. Completing works (subtasks are copied). | `completeTasks`, `rollSeries`   | Decide which subtasks to copy before the cascade runs. Also decide whether cancel should roll the series at all (T5). |
| B2  | **A restored subtask can be orphaned.** Delete a subtask, then its parent, then undo the first delete: the subtask is live under a deleted parent. It shows in Inbox and search but not in the Outline.                                                           | `restoreTask`                   | On restore, move the task to the top level of its project when its parent is deleted or gone.                         |
| B3  | **Two siblings can share a sort key.** New keys ignore deleted tasks, so a task added after a delete can take the deleted task's key; restoring then gives two siblings the same key. Their order is undefined and nothing can be placed between them.            | `lastSiblingKey`, `restoreTask` | Give a restored task a fresh key when its old one is taken.                                                           |

### 11.2 Data safety

- **No way back in after export.** `GET todo/export` writes the whole store
  as JSON "so a later import can read it", but there is no import. Add one,
  or document restore as "copy a `backups/tasks-YYYY-MM-DD.sqlite` file
  back with the assistant asleep".
- **Backups sit next to the store.** The seven daily copies and the
  `.before-vN.bak` file live in the same folder as `tasks.sqlite`, so they
  do not cover a lost disk or a deleted workspace. Add an optional second
  backup folder setting.
- **Deleted tasks are not reachable for 30 days as promised.** The Tasks
  view only offers Undo in the toast shown right after a delete, and
  `todo_delete` tells the assistant "restorable from the Tasks view for 30
  days". Add a "Recently deleted" list (a `deleted` view plus the existing
  restore route) and a restore action for the assistant.
- **History grows without limit.** `todo_events` is never trimmed, and the
  30-day purge of deleted tasks runs only at assistant start. Run the purge
  from the 6-hour backup timer and trim events of purged tasks there.

### 11.3 Assistant integration

- **A1b is still not built.** Calling a `todo_*` tool before
  `skill_load tasks` still answers "Unknown tool" (the cause of the lost
  Discord task on 2026-12-07). This is the highest-value fix for Fane.
- **Search does not look at links.** `todo_list view=search` matches titles
  and notes only, which is why mail-born tasks carry `Source: gmail:<id>`
  in their notes. Search link `external_id`, `thread_id` and `url` too,
  then drop the notes workaround from Fane's skills.
- **Cascaded closes leave no history.** Subtasks closed by `cascade: true`
  get no event, so a task's history cannot say who closed it.

### 11.4 Staying in step with Cadet

- **Replies are untyped.** Almost every route declares `responseBody:
Loose`, so the web view hand-writes its types (`types.ts`, 341 lines) and
  a store change cannot fail the web build. This is the remaining web lint
  warning, and it is the gap decision Q2 was meant to close. Declare reply
  schemas route by route, starting with the views and task detail.
- **Thin tests on the widest surfaces.** `routes.ts` (1,120 lines) has 175
  lines of tests, and the two largest web files (`task-detail-panel.tsx`,
  `tasks-page.tsx`) have none of their own. Add route tests for the write
  endpoints and the disabled-plugin answer first, since those are what a
  Cadet release is most likely to break.
- **CI runs only on push.** The check script is the real gate; run it in
  the fork's daily release-watch workflow against the newest Cadet tag so a
  breaking release is seen before the merge.

### 11.5 Scale (not urgent)

- **Sort keys grow by one character every five appends** (measured: 100
  characters after 500 tasks added at the end of one list, 400 after
  2,000). Inbox and long-lived projects are append-mostly. Re-space a
  list's keys when one passes about 30 characters.
- **Every view loads every live task**, done ones included, and the glance
  runs four views per cued turn. Fine for years of personal use; when it
  shows, filter done tasks older than the view needs in SQL.
- **The web view has no optimistic updates.** Each edit waits for the
  reply and a refetch. Not noticeable locally; it will be on the iPhone
  view (T2m) over a slow link.

### 11.6 Suggested order

1. A1b (skill-load hint), then B1 to B3 with a regression test each.
2. "Recently deleted" list and assistant restore; link search.
3. Import, and the second backup folder.
4. Typed replies and route tests, before the next Cadet release merge.

---

## 12. Fork merge audit and easier Cadet updates (2026-12-07)

Audit of how `Fane-Work-tasks` sits on Cadet, with a trial merge of the
newest upstream code. Complements §8c; nothing here changes its rules.

### 12.1 State of the merge

- **The v0.14.1 merge is clean.** Against the `v0.14.1` tag the branch adds
  116 files and changes 13 existing ones. Eleven are the touch points
  listed in §8c: 78 lines added, 1 removed, almost all pure additions. The
  list in §8c is accurate.
- **One cherry-pick outside Tasks.** `855fa00c83` (upstream #1318, the
  Google token fix) changes two `credential-executor` files and adds a
  test. It is already on upstream `main`, so it disappears into the next
  release merge.
- **What CI sees is 9 commits old.** The push workflow and the daily
  release watch both read `origin/Fane-Work-tasks`, which is still at
  `855fa00c83`. The store v2 work is not covered until the branch is pushed.

### 12.2 Preview: trial merge of upstream `main` (`6d85bf9318`)

Done in a throwaway worktree, then removed. Upstream has changed 1,924
files since v0.14.1.

| Step         | Result                                                                                                                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Merge        | 1 conflict, not in a Tasks file: `assistant/src/app-store-dir-names.test.ts`, deleted on `main` and changed on the release branch. Resolved by taking the deletion.                        |
| Touch points | Upstream changed 2 of the 11 (`api/index.ts`, `runtime/routes/index.ts`); both merged automatically.                                                                                       |
| Type checks  | Pass (assistant and web).                                                                                                                                                                  |
| Tests        | Pass (58 assistant, 33 web).                                                                                                                                                               |
| Lint         | **Fails.** The `co-located-tests` rule now flags 9 Tasks test files: `tools`, `upgrade` and `utils` in the plugin; six in `domains/tasks` whose subject sits in `components/` or `utils/`. |

So far the next release needs only small Tasks work: moving or renaming
these test files. It can be done now, on v0.14.1.

### 12.3 What would make updates easier

1. **Fix the 9 test locations now** (12.2), so the next release merge is
   clean on day one.
2. **Preview upstream before the release, not on release day.** The watch
   workflow only tries `vX.Y.Z` tags. Add a weekly, non-blocking run against
   the newest `-dev` tag (upstream publishes them daily), so lint-rule
   changes like the one above are seen a week or more ahead.
3. **Funnel Cadet internals through one file.** The plugin imports 16
   internal Cadet modules from 9 files (routes, auth policy, OAuth, config,
   event hub, logger, layout). Re-export them from one
   `src/cadet.ts` so an upstream refactor is fixed in one place. Only one
   of the 16 changed between v0.14.1 and today's `main`, so this is
   insurance, not an urgent fix. The web view is in better shape: 13 shared modules, mostly hooks and components.
4. **Script the Fane update.** §6 of `try-tasks.md` is five manual steps
   with three known traps. A `scripts/fane-deploy.sh <commit>` should:
   refuse an unpushed commit; copy `tasks.sqlite` aside; move the pinned
   checkout; `bun install`; sleep and wake; restart the app from the
   checkout; then verify that `GET todo/settings` answers and the Discord
   key links are intact. On a release change it also creates the new
   `runtime/<version>-tasks-fork` entry.
5. **Guard against the silent revert.** Cadet runs the newest entry in
   `runtime/` by modification time, so `cadet upgrade` quietly drops Tasks.
   Add a `scripts/fane-status.sh` that says which runtime Fane is on and
   whether it is the fork, and run it at the end of the deploy script and
   in Fane's morning brief.
6. **Add a v2 store fixture when v2 ships.** §8c asks for one frozen
   fixture per released schema version; only `tasks-v1.sql` exists. Capture
   `tasks-v2.sql` the day v2 reaches Fane.
7. **Turn on `git rerere`** in the clone, so a conflict resolved once in a
   trial merge is replayed in the real one.
8. **Longer term: shrink the seam upstream.** Seven of the 11 touch points
   exist because a default plugin cannot declare its own routes, event
   type, web route, menu entry and i18n namespace. A small upstream change
   letting default plugins register those would cut the seam to one or two
   files. Worth proposing once Tasks is stable; until then the seam costs
   little (2 of 11 files touched by upstream in this window, no conflict).

---

## 13. Backlog from the 2026-12-07 audits (to do later, with Opus)

Logged by the owner's request. Each item points at the section that
explains it. Work on `Fane-Work-tasks`; run `scripts/check-tasks-plugin.sh`
(must end "OK") after each group; do not deploy to Fane or push without the
owner's go.

**Group 1: Tasks fixes (§11)**

- [x] A1b: a `todo_*` call before `skill_load tasks` explains what to do,
      or loads the skill (§11.3).
- [x] B1: cancelling a repeating task keeps its subtasks on the next
      occurrence; decide whether cancel rolls the series (§11.1).
- [x] B2: a restored subtask whose parent is deleted moves to the top level
      (§11.1).
- [x] B3: a restored task gets a fresh sort key when its old one is taken
      (§11.1).
- [x] One regression test per bug above.

**Group 2: Tasks data safety and search (§11.2, §11.3)**

- [ ] "Recently deleted" list in the Tasks view, and a restore action for
      the assistant.
- [ ] Search matches link `external_id`, `thread_id` and `url`; then drop
      the `Source: gmail:<id>` notes workaround from Fane's skills.
- [ ] Import of the JSON export.
- [ ] Optional second backup folder.
- [ ] Purge and event trimming run from the backup timer.
- [ ] Cascaded closes record a history event.

**Group 3: easier Cadet updates (§12.3)**

- [x] Move the 9 test files next to their subjects (§12.2).
- [x] Weekly, non-blocking watch run against the newest `-dev` tag.
- [x] `scripts/fane-deploy.sh <commit>` and `scripts/fane-status.sh`.
- [ ] ~~Re-export Cadet internals from one `src/cadet.ts`.~~ Dropped:
      Cadet's own `no-re-exports` lint rule forbids such a file.
- [ ] `tasks-v2.sql` fixture the day store v2 reaches Fane.
- [x] `git rerere` on in the clone.

**Group 4: before the next release merge (§11.4)**

- [ ] Typed reply schemas for the views and task detail routes, then the
      rest; remove the last web lint warning.
- [ ] Route tests for the write endpoints and the disabled-plugin answer.

**Done 2026-12-07** (commits `d4fc32af83`, `8e904bc1a0` and the one after;
`main` `4045bbeafc` for the watch workflow; none pushed):

- A1b is a `post-tool-use` hook of the plugin (`hooks/post-tool-use.ts`): it
  adds "load the tasks skill, then retry" to the Unknown tool error. One
  more line in `plugins/defaults/index.ts`; no other Cadet file changed.
- B1: cancel still moves a repeating task to its next occurrence (owner to
  confirm that is wanted); the next occurrence now keeps its subtasks.
- With these changes, merging the newest Cadet pre-release
  (`v0.14.1-dev.202612071128`) into the branch passes
  `scripts/check-tasks-plugin.sh` ("OK").
- `scripts/fane-deploy.sh` has only been run in plan mode. Its first real
  run is the next Fane update.

**Not scheduled:** sort-key re-spacing, SQL filtering of old done tasks,
optimistic updates in the web view (§11.5); proposing a smaller seam
upstream (§12.3, item 8).

---

## 14. Security review (2026-12-11)

A read-through of the plugin (routes, tools, store, what reaches the model),
the phone app (`fane-tasks-phone/`: server and page code) and the fork's own
changes. Not a penetration test. Asked by the owner after Cadet 0.14.2 added
a login to the app server.

### 14.1 Findings and fixes

| #   | Finding                                                                                                                                                                                                               | Risk   | Fix (2026-12-11)                                                                                                                                                                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | The phone server trusted `Tailscale-User-Login` whatever name the request was addressed to. A web page that points its own name at 127.0.0.1 (DNS rebinding) could add the header and read or change tasks.           | Medium | The server answers only to 127.0.0.1, localhost and the names in `allowedHosts` (config: the Mac's tailnet name); anything else gets 421 and a log line.                                                                                |
| S2  | Stored task text (titles, notes, links, calendar event names), some copied from mail, reached the model unmarked: in the per-turn glance block and in tool answers. A crafted mail could plant a lasting instruction. | Medium | `todo_list`, `todo_get` and `todo_plan_day` answers are fenced with Cadet's `wrapUntrustedContent` (source `tool_result`). Glance lines are kept on one line, cannot close the block or open a fence, and the block says they are data. |
| S3  | A link's `url` accepted any scheme, and the Tasks view opens it on click (`javascript:`, `file:`, another app's scheme).                                                                                              | Low    | The store refuses a url that does not start with `https://`, `http://`, `mailto:` or `cadet:`; the Tasks view shows an older link with another scheme as text.                                                                          |
| S4  | The phone app's pages had no Content-Security-Policy: nothing behind the escaping if task text ever reached the page as markup.                                                                                       | Low    | Pages carry a policy (scripts and calls to the server only, no framing), `nosniff` and `no-referrer`. The one unescaped value (a sticker colour) is escaped.                                                                            |
| S5  | The phone server answered 500 to a body that is not JSON, and looked up batch operations and `Idempotency-Key` values on plain objects (`constructor` matched).                                                       | Low    | Bad bodies get 400; lookups use own keys only.                                                                                                                                                                                          |

Checked and found sound: database access is parameterised (drizzle; the two
`VACUUM INTO` paths are the plugin's own); the routes sit behind Cadet's
route policy (`settings.read` / `settings.write`); the phone app escapes
every stored value it renders; the phone server's state folder and files are
owner-only; the fork's diff holds no secret and no personal identifier.

### 14.2 Left open

- [ ] **A program running as the owner on the Mac** can still call the phone
      server on 127.0.0.1 with the login header. It could as well read the
      server's credential file, so the header check is not the boundary
      there; a real fix is a per-device secret, to weigh against the pairing
      step it adds.
- [ ] **Write tools echo stored titles** (`todo_update`, `todo_complete`,
      `todo_move` answers) outside the fence. Short and mostly the model's
      own input; fence them if a real case shows up.
- [ ] **All `todo_*` tools are `low` risk** (auto-approved). Right while they
      only change tasks. Review again before T4b step 4 (blocks written to
      calendars): §8b already limits those writes to Tasks' own blocks.
- [ ] **The phone server forwards `PATCH tasks/:id` and `POST tasks` bodies
      unfiltered** (batch and move are filtered). Limit the fields to those
      the app sends.
- [ ] **No size limit on `title` and `notes`** in the tool and route schemas.
- [ ] Run this review again after T4b step 4 and after the mail follow-up
      watch (`local-models-plugin.md`), which both add writes outside Tasks.

### 14.3 Running Fane on a fork (decided and built 2026-12-11)

Cadet's security fixes reach Fane only when a release is merged here.
To keep that short and safe:

- `scripts/fane-upgrade.sh vX.Y.Z` takes a release in one command (merge,
  check, test assistant); the daily watch workflow on `main` says when a
  release needs Tasks work first.
- Everything of Fane runs from the pinned checkout in one Cadet environment;
  `scripts/fane-deploy.sh` restarts only what a commit changed.
- `scripts/fane-setup.sh` makes the `cadet` command a link to the checkout's
  CLI (`scripts/fane-cadet-shim.sh`), so there is no second launcher to
  upgrade and `cadet upgrade` is refused. **Not yet run on the Mac** (waits
  for the owner's go), as is the move of the phone app to the checkout.
- [ ] Fane's own `self-upgrade` skill still runs `bun install -g
mycadet@latest`; replace it with "ask the owner".
- [ ] Nothing starts Fane at login; a login item running
      `scripts/fane-wake.sh` would.

Details: `docs/plans/try-tasks.md` §4 and §6.

## 15. Roadmap: later work (added 2026-12-21)

Asked for by the guardian, not started.

### 15.1 A real outline in the Tasks web app: foldable sections and adding sub-tasks

- **Foldable sections.** In the Outline, a project and a task with sub-tasks can be folded and unfolded, as in an outliner. The data model already has a `collapsed` field on tasks, kept on the server so the state is the same on every device (§4.1); the phone Outline added on 2026-12-21 shows every level open.
- **Adding sub-tasks from the Outline.** To be done at the same time, so the outline is coherent: add a sub-task under a card, and a card under a project, in place, without opening the card first.
- **To decide when it is taken up:** whether the fold state is shared between the Mac view and the phone or kept per device; what a search does with folded sections (the phone search opens what matches today); offline behaviour of a fold on the phone (outbox or local only); how deep sub-tasks may be added from the phone.
- **Known defect, to fix with this rework (reported 2026-12-21):** in the Outline of the web app, clicking a sub-task does not open that sub-task. Left as is for now: the fix belongs with the sub-task handling above.
- **Rethink the workflow first.** Before building: decide how the Outline is meant to be used end to end (open a card, open a sub-task, add, fold, reorder), then design the gestures from that, instead of patching the current screen.
- **Where:** the phone app (confirmed 2026-12-21). Checked on the preview data the same day: tapping a sub-task row in the Outline list does open its card; inside an open card, the Subtasks list is tick-only on purpose (a tap on the title does nothing). Probably the second is what was seen; confirm when the work starts.

### 15.2 Manual order in Today (reported 2026-12-21)

- **Today's behaviour.** The Today list cannot be reordered by hand, on the Mac or on the phone. It is sorted by priority, then by due date, then by the order set by dragging cards on a board. To change the order of two cards in Today, the guardian has to go to the board.
- **Wanted.** Reorder cards directly in Today.
- **Direction (guardian, 2026-12-21): one global order of open cards, used everywhere.** The store already keeps one ranking across all projects (`board_sort_key`, since 2026-12-10, §8b); no schema change is needed. What is missing: only the boards can write it, and every list sorts by priority and due date before reading it.
  - Make the global order the main sort inside each section of Today, Next 7 days and the boards; a drag in any of them writes the same order.
  - Priority stops being a sort and becomes a placement rule: a new card, or a card whose priority changes, is inserted after the last card of its priority level. A manual drag then wins.
  - Sections stay (Overdue, Today, Waiting): a drag reorders inside a section, it does not change dates or status.
  - On a board by priority, dragging to another column still changes the priority; inside a column it changes the order only.
- **To decide when it is taken up:** whether a card dragged above a higher priority keeps its priority (proposed: yes, the label stays, the order is the guardian's); the order `todo_plan_day` uses (proposed: the same global order, with due today or overdue first); how sub-tasks fit (proposed: ordered under their parent, not in the global ranking).
- **Related:** the read-only day plan (`todo_plan_day`, §8b) orders the day by its own rules; a manual order in Today should feed it.

## Reason of a cancel, for a card made from a mail (25 December 2026)

- `todo/tasks/complete` and the `cancel` operation of `todo/tasks/batch` take an optional `reason`: `wont_do` (the card will not be done, but the mail mattered) or `not_important` (the mail did not matter after all).
- The reason is kept in the data of the card's `cancelled` event (`todo_events`). No column was added. A plugin that follows mail reads it there.
- The phone app asks it when the card has a mail link: two cancel buttons instead of one. A card with no mail link keeps the single button and sends no reason.
- Not done: the desktop Tasks screen still cancels without a reason, and the `todo_complete` tool has no `reason` field (it would add to every conversation that loads the Tasks skill).

## A mail link and its two ids (26 December 2026)

A mail is linked to a card in one of two ways: by its Gmail message id (`provider` `gmail`, with the thread id) or by its Message-ID (`provider` `apple_mail`, the id the phone app opens in Mail). Plugins that follow mail read both.

- The assistant once wrote a `gmail` link whose id was a Message-ID, copied from a list that printed mails as `rfc822msgid:<id>`, beside the right `apple_mail` link. Gmail answers an error to such an id, and a job of the mail plugins failed on it until the link was repaired by hand. Details: see the private notes.
- **Where links are written** (the rule is `mail-links.ts`, applied by `insertLink` in `store.ts`, so tools and routes alike): an `email` link with provider `gmail` whose id, once `rfc822msgid:` and angle brackets are taken off, holds an `@` or is not a Gmail id (hex, 10 to 20 characters) is stored as `apple_mail`, with the bare Message-ID and no thread id. It is not refused: a refusal in a background conversation would lose the other changes of the same call.
- **No double.** A Message-ID the card, or its series, already has as an `apple_mail` link is not stored again, whichever link comes first in the call. The same holds for a right `apple_mail` link given twice.
- An `apple_mail` link given as `rfc822msgid:<id>` is stored as the bare Message-ID.
- **The tool says it** in one line: "A gmail link held a Message-ID: filed as apple_mail." or "A mail link was already on the card: not added twice." `todo_create` carries such lines too. The update route answers them in `messages`; the create route's answer is unchanged.
- **The link's description in the tools** (`external_id`) gains one sentence: a Gmail message id under `gmail`; a Message-ID (`rfc822msgid:`) under `apple_mail` only, once. About 15 words more in `todo_create` and in `todo_update`.
- **No change to the tables.** `todo_task_links` keeps its columns; existing rows are not rewritten. `scripts/fane-status.sh` counts the `gmail` links that hold an `@` (expected: none).
- Plugin version 1.1.0.
- Not done: the same rule for other providers; a refusal with a plain message instead of re-filing (left to the owner).
