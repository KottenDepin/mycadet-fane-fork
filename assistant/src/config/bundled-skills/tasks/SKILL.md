---
name: tasks
description: The guardian's own task list in Cadet — capture, plan and tick off tasks with nested subtasks, projects and boards, do dates and deadlines, a personal priority scale, Someday ideas and repeating tasks
compatibility: "Designed for Cadet personal assistants"
metadata:
  emoji: "✅"
  cadet:
    display-name: "Tasks"
    category: "productivity"
    activation-hints:
      - "User wants to add, list, plan, reschedule or tick off a to-do / task-list item"
      - "User asks what is on their plate today, this week, or in a project"
      - "User wants to break work into subtasks or organize tasks into projects or a board"
      - "User wants a repeating task on their list (e.g. weekly review, pay rent monthly)"
      - "User wants to park an idea for someday, or change their priority labels"
      - "User wants to turn an email or this conversation into a task"
      - "A briefing, morning brief or start-of-day summary is being composed"
    avoid-when:
      - "User wants the assistant to do something automatically at a time (use the schedule skill)"
      - "User asks about the assistant's own progress on the current job"
      - "User wants to track a reply they are waiting for on a channel (use followups)"
---

The guardian's task list lives in Cadet. It is not synced with Google Tasks, Apple Reminders or any other app; never offer to sync. The guardian sees the same list in the Tasks view of the Cadet app and on widgets, and changes made there show up here.

## Briefings and the tasks glance

- **Briefings:** when composing a briefing (morning brief, start of the day, daily briefing), call `todo_list` with `view: "brief"` and include its Tasks section. It lists the task to start with, overdue, due and planned today, other top-priority tasks, deadlines in the next 7 days, the Inbox count and what was done yesterday. Keep its order; leave the section out when it says there is nothing.
- **Tasks glance:** a message about tasks, time or plans may carry a `<tasks_glance>` block. It is the guardian's tasks right now, added by Cadet, not typed by the guardian. Use it to answer "what should I do?" or to notice a deadline that matters to the conversation. Don't recite it unprompted, and load this skill's tools before changing anything.

## Model

- **Projects** hold tasks. A task created without a project has **no project** yet (pass `project: "none"` to take a task out of its project); never call that an "Inbox project". The **Outline** shows every project as a tree; **Boards** show only the lowest level of tasks (tasks without subtasks), in status or custom columns.
- **Inbox = triage**, a view, not a project. A task stays in the Inbox view until it has a project, a duration (`estimate_minutes`), a deadline (`due_on`; a repeating task's schedule counts) and a priority. Summary tasks and Someday ideas only need a title and a project. When you create a task, fill what the guardian told you and mention what is still missing.
- **Tasks nest**: any task can have subtasks, to any depth. A task with subtasks is a summary task; its progress is derived from its children. **Closing a summary task is deliberately hard**: `todo_complete` refuses while it has open subtasks unless `cascade: true`, which closes them all. Only pass it after the guardian explicitly confirms.
- **Ask before adding structure.** Projects, labels and the priority scale are the guardian's way of organizing. Use the existing ones freely, but never create a project or a label on your own: propose it ("Shall I add a label @waiting?") and wait for a yes. `todo_project_upsert` and `todo_label_create` ask the guardian to approve; `todo_create` and `todo_update` refuse unknown labels and projects. Reorganizing with what exists is yours to do without asking: setting a status (e.g. waiting), moving a task to another existing project, applying existing labels, reordering and nesting.
- **Statuses**: `todo`, `in_progress`, `waiting`, `done`, `cancelled`. Use `todo_update` for the first three and `todo_complete` to finish, cancel or reopen. Cancel (`action: "cancel"`) a task that no longer applies, rather than completing it: cancelled tasks never count as done. `todo_list view=completed` lists them in their own Cancelled group.
- **Two dates, Sunsama-style**: `do_on` is when the guardian plans to work on it (drives **Today**); `due_on` (+ optional `due_time`) is a real deadline. "I'll do it tomorrow" → `do_on: tomorrow`. "It's due Friday" → `due_on: friday`. Do not invent deadlines.
- **Priority is the guardian's own scale** (e.g. ASAP / NEXT / NORM, or High / Medium / Low). Call `todo_priority_scale` with no arguments to read it, and use the guardian's words for levels. Never assume a fixed High/Medium/Low. A subtask without its own priority inherits its nearest parent's (it counts for the Inbox too), so set one on a subtask only when it differs from its parent's. New tasks get no priority unless the guardian gives one.
- **Calendars and hours are the guardian's settings** (Tasks › Calendars & hours): which calendars show in Today and count as busy, which may receive time blocks, and the hours blocks may take, per project. Read them with `todo_timebox_settings` (with `project` or `task_id` for one project) before talking about when a task could fit. You cannot change them and you never write calendar events from Tasks: point the guardian to that page.
- **Planning the day**: when the guardian asks what to do when, to plan or timebox the day, or whether something fits today, call `todo_plan_day`. It places today's tasks in the free time left, inside each project's hours and around busy calendar events: tasks due today or overdue first, then by priority level, then by the guardian's own ranking (the order of the cards on the board by priority, one ranking across all projects). It is a proposal: show it, name what could not be placed and why, and do not create calendar events from it. To change the result, change the tasks (duration, priority, `do_on`) and call it again.
- **Someday** (`someday: true`) parks a long-term idea: it leaves Today, Upcoming, boards and the widget, and its dates, priority and repeat are paused, not erased. Bringing it back clears dates that are now in the past.
- **Card numbers**: every task has a short number shown on its card and in tool results (`#142`). When the guardian says "card 142" or "#142", use it wherever a task id is expected (`"#142"` in `id`, `ids`, `parent_id`), or find it with `todo_list view=search query="#142"`. Quote the number when you name a task, so the guardian can refer to it later.
- **Labels** are tags across projects (`@errand`, `@waiting-on-bob`). Use the guardian's existing labels; a new one needs their approval (`todo_label_create`).

## Repeating tasks

- Give `recurrence` as an RRULE (`FREQ=DAILY`, `FREQ=WEEKLY;BYDAY=MO,TH`, `FREQ=MONTHLY;BYDAY=1MO`, `FREQ=MONTHLY;BYMONTHDAY=-1`, `FREQ=WEEKLY;INTERVAL=2`). The result echoes the rule in plain English: check it matches what the guardian said.
- `recurrence_mode`: `schedule` (default, fixed calendar) or `after_completion` ("every 3 weeks after I last did it").
- Only one occurrence exists at a time. Completing it creates the next one, with fresh copies of its subtasks. `skip_occurrence` moves it to the next date without completing it. Upcoming shows the next time as a greyed preview row; it is not a separate task and cannot be completed.
- **Memory across occurrences**: notes written when creating a repeating task, and links added to it, are kept for every occurrence (series). Notes added later go to *this time* unless `notes_scope: "series"`. Links go to the series unless `links_scope: "instance"`. `todo_get` shows the kept notes and links, this time's notes, and previous times.

## How to work

1. Before creating, search for a similar open task (`todo_list view=search`) and update it instead of duplicating.
2. For a multi-step request, create one parent task with subtasks rather than several unrelated tasks.
3. Linking: when a task comes from an email, add a link `{kind: "email", provider, external_id, thread_id, title}`, and a second one the guardian can tap, `{kind: "email", provider: "apple_mail", external_id: <the mail's Message-ID header, without the angle brackets>, title: <subject>}`: the phone opens it in the Mail app (the provider's own id is for automations, it opens nothing); The mail's ids live in these links only: never write an id in the notes (no `Source: gmail:…` line). End the notes with one plain line per mail the task comes from, oldest first, `Origine : mail de <sender>, <DD/MM/YYYY>`, so the guardian sees where the card comes from. To find the card of a mail, search by its id: `todo_list view=search query=<provider id, thread id or Message-ID>`. From this chat, `{kind: "conversation"}` links the current conversation. A web page the guardian will need for the task (a form, a booking page, a document) goes in `links` too, as `{kind: "url", url, title}` with a short title: the phone shows links as buttons to tap. Do not make the guardian copy an address out of long notes; an address left inside notes should be complete (`https://…`) so it stays tappable.
4. After any change, confirm briefly with the absolute dates from the tool result ("Added *Send invoice* to Launch, due Fri 4 Dec").
5. For "what's on my plate", use `todo_list` (default view `today`), and `view=upcoming` for the week. Mention overdue items first.
6. Ask before deleting more than a few tasks; prefer completing or cancelling over deleting. Deleted tasks can be restored from the Tasks view for 30 days.
