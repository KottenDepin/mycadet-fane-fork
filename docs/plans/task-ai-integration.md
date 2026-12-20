# Tasks × assistant × calendar: how they work together (proposal)

Status: proposal for discussion · Builds on `task-plugin-design.md`

Goal: the task board is not a list the assistant can edit on request; it is
the shared plan between the guardian and Cadet. Cadet keeps it tidy, uses it
to brief, and keeps it in step with the calendar.

## 1. Principles

1. **One source of truth.** Tasks live in the Tasks store, events in the
   calendar. Cadet links them, never duplicates them.
2. **Cadet proposes, the guardian decides.** Anything that adds, plans or
   closes several things at once is shown as one card to accept, edit or
   reject (fits the approval model: one confirmation, not one per item).
3. **Quiet by default.** No extra tokens or notifications unless they earn
   their place; every proactive behaviour can be switched off.
4. **Cadet's own writes are visible.** Every change Cadet makes shows "by
   your assistant" in the task history and can be undone.

## 2. What Cadet knows without being asked (awareness)

| Signal                                                                      | How                                                                                                                      | Cost                                       |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| Today at a glance: overdue count, today's top 3, Inbox count, next deadline | A small injector (like `task-progress`) adds 3–5 lines, **only when the conversation is about work and plans** (decided) | ~80 tokens on those turns only; switchable |
| Full lists                                                                  | `todo_list` when the conversation is about work or plans                                                                 | On demand                                  |
| Who and what a task is about                                                | Task links (email, conversation) and memory: "the deck for Brian" finds the task                                         | On demand                                  |

With this, Cadet can answer "what should I do now?" or notice "you said
you'd send the deck to Brian; it's due tomorrow and not started" in any
conversation, not only after loading the Tasks skill.

## 3. Capture (T3): getting things into the Inbox

- **From chat** (decided): when the guardian commits to something ("I'll
  send it on Friday"), Cadet captures it silently into the Inbox as **to
  confirm** (title, project guess, deadline, a link to the conversation), with
  no card in the chat. In the Inbox such tasks carry Confirm and Discard;
  until confirmed they stay out of Today, Next 7 days, boards and planning.
  Needs one new field on tasks (`pending_confirmation`), a schema step in the
  plugin's own database.
- **From email**: "Make this a task" on an email (or asked in chat) creates a
  task linked to the message and thread.
- **From the briefing**: any briefing item can be turned into a task.
- **From the widget/quick add**: raw capture, triaged later.

## 3b. Abandoned tasks and their email (next release, asked 2026-12-06)

When a task linked to an email is abandoned (status `cancelled`), the email
must leave the guardian's actions too. The user's setup: mail waiting for
action sits in the Gmail label/folder **"01 - En Attente"**. They will create
a **"To delete"** folder; when a mail-linked task is marked Abandoned in
Tasks, Fane moves that mail from "01 - En Attente" to "To delete" (never
deletes it).

- **Tasks side (this plugin):** the Abandoned status in the UI (UI review
  item 22), and a `todo_list` way to find recently abandoned tasks that carry
  an email (e.g. view `completed` with a status filter, or `include_done` on
  search, returning the status). Optional: an event when a task with an email
  link is abandoned, so the assistant can act at once instead of at the next
  run.
- **Fane side (workspace, not this repo):** in `morning-brief` Phase 2, a step
  next to "archived mail → task done": abandoned task whose `Source:` mail is
  still in 01 - En Attente → move it to "To delete" with brief-tools (needs
  a `BT` command that swaps the label). Mail-born tasks carry
  `Source: gmail:<id>` / `mail:<id>` in their notes since 2026-12-06, which
  is how the mail is found.
- Done vs Abandoned for mail stays different: Done means the action
  happened (the guardian archives the mail himself); Abandoned means drop it.

## 3c. Ask Fane from a card: `@Fane` in the notes (A5, asked 2026-12-17)

The guardian writes a request to the assistant inside a task's notes, from
any surface (the Tasks view, the phone app), and the assistant does it later,
without a chat. Example on the card "Board meeting Thursday": _@Fane please
add the outline of my arguments from my profile for the meeting_.

**How it works**

1. **Spot the request.** When notes are saved, the store looks for a mention
   of the assistant by name (`@Fane`, case-insensitive, or `@assistant`) on a
   line not yet handled. It records a request on the task: the text of that
   line, who wrote it, when, status `pending`. The card shows a small
   "Asked Fane" badge so the guardian sees it was picked up.
2. **Do it at the next check-in** (decided 2026-12-17: not right after
   saving). The heartbeat runs pending requests one by one, each in its own
   background conversation that starts from the task: title, notes, links,
   project, subtasks, and the request text. The assistant uses its usual
   tools and memory (here: the guardian's profile and what it knows about the
   meeting).
3. **Write the answer back on the card.** The result is appended under the
   request in the notes, marked as the assistant's ("**Fane, 17 Dec:** …"),
   and links it found are added to the task's links. The mention line becomes
   "✓ @Fane …" so it is never run twice. The guardian gets a notification
   ("Added the outline to _Board meeting Thursday_") with a link to the card.
4. **When it cannot**, it writes a short question under the request instead
   ("Which profile: LinkedIn or the CV in Drive?") and notifies; the guardian
   answers in the notes with another `@Fane`.

**Rules**

- Only the guardian's own edits trigger it (not text the assistant wrote,
  not a mention pasted from an email), so a forwarded message cannot make the
  assistant act.
- Same approval rules as chat: anything outside the card (sending a mail,
  creating events or projects, changing other tasks) is proposed, never done
  without the guardian's approval. Writing on the card itself is allowed.
- Cost guard: at most N requests a day (setting), and a request is run once.

**Open questions**

- ~~Run right away or at the next heartbeat?~~ Decided: at the next
  check-in (heartbeat).
- Answer in the notes (simple, visible everywhere) or in a separate
  "Fane's notes" section of the card (keeps the guardian's text clean)?
- Also accept `@Fane` in a subtask's title, or only in notes?

## 3d. Ask before adding structure (asked 2026-12-17)

Seen on Fane: it created projects and a label "waiting" on its own. Setting a
task's status to Waiting is fine (corrected by the guardian the same day);
inventing structure (projects, labels) without approval is not.

**Built (2026-12-17):**

- Labels: the store refuses a label that does not exist yet when the
  assistant adds it (`todo_create labels`, `todo_update add_labels`); the
  whole call is refused, nothing half-done, and the error lists the existing
  labels. New labels go through `todo_label_create`, risk "medium": Cadet
  asks the guardian to approve. The guardian still creates labels freely in
  the app.
- Projects: `todo_project_upsert` (create, rename, archive) is risk
  "medium"; `todo_create` no longer creates a missing project for the
  assistant (`create_project` stays for the app).
- Reorganizing with what exists stays free: status changes (including
  waiting), moving a task to another existing project, applying existing
  labels, reordering, nesting.
- The skill says: use the existing projects and labels freely, propose new
  ones and wait for a yes.

**Not covered yet:** the priority scale (`todo_priority_scale` can add or
rename levels without approval). Same treatment if wanted.

## 4. Triage and planning help (the Inbox and the outline)

- **Fill the gaps**: on Inbox tasks, Cadet suggests the missing project,
  duration, deadline and priority from similar past tasks and the guardian's
  habits; one "Accept suggestions" per task or for the whole Inbox.
- **Break it down**: "Plan this" on a summary task proposes subtasks with
  durations; the guardian edits and accepts.
- **Spot problems**: overload (more planned hours than free time this week),
  deadlines that can no longer be met, tasks stuck in Waiting, ideas parked
  in Someday for months.

## 5. The briefing

The briefings get a **Tasks section** composed from the store and the
calendar:

| Briefing                                    | Tasks content                                                                                                                                       |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Morning (`start-the-day`, `daily-briefing`) | Overdue and due today; the day's plan (meetings + task blocks); Inbox count with "triage now?"; the one task to start with; yesterday's completions |
| Weekly review (optional)                    | Next 7 days load vs free time, stale Waiting, Someday ideas to revisit                                                                              |

The skills stay as they are; they gain a rule: "if Tasks is enabled, call
`todo_list` (today, inbox) and include the Tasks section". The heartbeat can
carry the nudges (deadline tomorrow and not started, overdue Waiting) within
its active hours.

## 5b. Plan my day: a dedicated planning page (decided 2026-12-02)

Build your day and End your day are **active planning by the guardian**,
not part of the briefing. They live in their own section of the Tasks view
("Plan my day"), opened on purpose. A guardian who does not plan actively
still gets the briefing Tasks section and Cadet's tidying, which is enough
on its own.

**Step 1: choose today's tasks**

- Starts from today's list (do date today, overdue, rolled over).
- Delay some: to tomorrow, a chosen day, or Someday (one click each).
- Pull in more from the board: search or browse the outline and boards,
  add to today.
- Cadet suggests: tasks with close deadlines, quick wins that fit the free
  time, tasks waiting for days; each suggestion can be added or dismissed,
  with a one-line reason ("due Friday, 2 h left of 6 h").
- A running total compares the chosen tasks' durations with today's free
  time inside the project hours.

**Step 2: timebox**

- Two columns: left, the tasks chosen for today; right, today's calendar.
- Blocking meetings (busy) are drawn solid; non-blocking ones (free or
  tentative) in a lighter colour, and blocks may overlap them.
- "Propose" lets Cadet place every task in the free time, respecting each
  project's hours and calendar; the guardian then adjusts manually: drag a
  task from the left into the calendar, move or resize a block, send it
  back to the list. Manual placement works without the proposal too.
- "Save the plan" writes the blocks to each project's assigned calendar,
  busy or free per project, in one confirmation.

**End your day** uses the same page in evening mode: what was done, what
is left; each leftover goes to tomorrow, a chosen day or Someday, and
unused blocks are removed from the calendar.

**New constraints this brings**

- A calendar day view component in the web app: hour grid, events drawn by
  busy/free, drag from a list into the grid, move and resize blocks,
  snapping (15 min), current-time line. Nothing like it exists yet in the
  web app; it is the largest piece.
- Reading free/busy precisely: event transparency (Google) and `showAs`
  (Outlook), tentative and declined invitations, all-day events, events
  across midnight, several calendars and time zones.
- A draft plan that survives reloads until it is saved (stored in the task
  store, not in the calendar).
- Conflicts on save: an event added in the calendar meanwhile, a block
  edited outside Cadet; the save re-reads the calendar and flags clashes.
- Desktop only for now (decided 2026-12-02): Plan my day is not built for
  the iPhone yet; the iPhone keeps the task lists and the briefing.
- A task's duration is required to timebox it (the Inbox rule already asks
  for it); a task longer than the free slots can be split into several
  blocks.

## 6. Calendar sync

**Read (from T4a):**

- Events are not tasks (decided 2026-12-02): they never appear as rows in
  the task lists. Today shows a separate, read-only **Today's calendar**
  beside the list (built; see §6a). Next 7 days stays tasks only.
- Free time per day (calendars marked "counts as busy", inside the project
  hours) drives overload warnings and planning.
- A task can be linked to an event ("prepare for Thursday's board meeting"):
  its deadline follows the event.

### 6a. Today's calendar (built 2026-12-02)

- Route `GET todo/calendar/today` (plugin `src/calendar-day.ts`) reads the
  primary calendar of every connected Google and Outlook account through the
  assistant's OAuth connections, for the task day in the guardian's time
  zone. No new scopes: Google `calendar.readonly`, Microsoft `Calendars.Read`
  were already granted.
- Each event is classified: **blocking** (busy, accepted) drawn solid;
  **non-blocking** (free, tentative, not answered) drawn lighter; cancelled
  and declined events are dropped. All-day events sit above the grid.
- One failing account does not hide the others (a warning names it). With
  no calendar connected, the panel says how to connect one.
- The web app caches it apart from the task queries (task edits do not
  re-read the calendars) and refreshes it every 5 minutes.
- Until the guardian saves a choice in Tasks › Calendars & hours (T4a, built
  2026-12-06), every connected account's primary calendar is shown; after
  that, only the calendars marked "Show in Today".
- This hour grid is the read-only base for the timebox column of Plan my day
  (§5b).

**Write (T4b, Cadet's own blocks only):**

- Accepted plans become events on the project's assigned calendar, busy or
  free per project, with a hidden marker.
- **Two-way**: moving a block in the calendar moves the task's planned time;
  deleting it unplans the task; finishing the task early trims the block;
  an unfinished block at day end goes to End your day.

**Never:** Cadet does not edit or delete events it did not create, and does
not invite anyone.

## 7. Phasing

| Step  | Content                                                                                                                                                                                                                                                                                                                   | Depends on    |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| A1 ✅ | Awareness injector + briefing Tasks section (store only), built 12-06                                                                                                                                                                                                                                                     | T2 done       |
| T5    | Abandoned status in the UI; abandoned mail-linked tasks move their mail to "To delete" (§3b)                                                                                                                                                                                                                              | A1            |
| A1b   | Tasks tools reachable without guesswork: when the model calls a `todo_*` tool before loading the `tasks` skill, the "Unknown tool" error says to run `skill_load tasks` (or the skill loads itself). Seen on Fane 2026-12-07: a Discord chat called `todo_create` directly, got "Unknown tool", and the task went nowhere | A1            |
| A2    | Inbox suggestions and "Plan this"                                                                                                                                                                                                                                                                                         | A1            |
| A3    | Capture from chat and email (T3)                                                                                                                                                                                                                                                                                          | A1            |
| T4a   | Calendars and hours settings, read-only calendar in Today/Next 7 (built 2026-12-06/07 on the sandbox: store v2, settings page, `todo_timebox_settings`, Next 7 Days/Week/Projects)                                                                                                                                        | T2m           |
| T4b   | Plan my day page (choose, then timebox), End your day mode, two-way sync. Step 1 built 2026-12-10: read-only proposal, `todo_plan_day` (see the design, §8b "T4b in steps")                                                                                                                                               | T4a           |
| A4    | Proactive nudges through the heartbeat                                                                                                                                                                                                                                                                                    | A1, T4a       |
| A5    | Ask Fane from a card: `@Fane …` in a task's notes is done later in the background and answered on the card (§3c)                                                                                                                                                                                                          | A1, heartbeat |
| A6 ✅ | Ask before adding structure: new projects and labels need the guardian's approval (built 12-17, §3d)                                                                                                                                                                                                                      | A1            |
| A7 ✅ | Card numbers: every task has a short number (#142) shown on its card (Mac and phone) and in tool results; the tools take it in place of a task id; store v3 (built 12-20)                                                                                                                                                 | A1            |

A1 is small and immediately useful; it could come before the iPhone work.

### A1 as built (2026-12-06)

- **Tasks glance:** a `user-prompt-submit` hook of `default-tasks`
  (`src/awareness.ts`, composer in `src/glance.ts`). When the text the
  guardian typed this turn has a cue about tasks, time or plans (English and
  French word list, accents optional), a `<tasks_glance>` block is added to
  the turn. It has one line of counts (overdue, due today, planned today,
  other top-priority, Inbox, next deadline) and at most five tasks. The
  previous block is removed each turn, it is never saved in the transcript,
  and hidden (system-made) turns get none.
  Off with `PATCH todo/settings {"awareness": false}`. Tried with the local
  model: the reply used the glance.
- **Briefing:** `todo_list view=brief` returns the Tasks section (the task to
  start with, overdue, due today, planned today, other top-priority tasks,
  deadlines in the next 7 days, Inbox count, done yesterday). The skill tells
  the assistant to use it in any briefing. Briefing skills themselves are
  unchanged.
- Cadet seam: one more line in `plugins/defaults/index.ts` (the hook).

## 8. Questions

1. ~~Awareness in every turn~~ Decided: only when the conversation is about
   work and plans (§2).
2. ~~Capture from chat~~ Decided: captured silently into the Inbox as "to
   confirm" (§3).
3. ~~Briefing and Build your day~~ Decided: separate (§5b).
4. ~~Meetings in Today~~ Decided: events are not tasks; Today shows a
   separate read-only calendar of the day (§6a).
5. ~~Order~~ Decided: A1 (awareness + briefing) goes before the iPhone Tasks
   view unless the Cadet iPhone app ships first; the order follows the app
   release.
