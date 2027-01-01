# Tasks UI review notes

> **History.** Tasks left this fork in January 2027: it is a plugin in the owner's private plugins repository. This document is kept as it was; the code and scripts it names are no longer here.

Review of the Tasks screens on the `tasks-test` sandbox assistant
(http://127.0.0.1:7841, branch `Fane-Work-tasks`). Notes are logged as they
come; nothing here is changed until the review is done.

## Decisions

- Tasks are assigned to a date only, with no time of day. Times are set later in "build your day".
- Duration is entered as `HH:MM` (hours:minutes).
- No default priority: a new task has none and stays in the Inbox (triage) until one is set, along with its project, duration and deadline.
- ✅ Priority inheritance: a subtask without its own priority uses its nearest parent's (shown dimmed), which also counts for the Inbox. Board status columns: To do / Doing / Done; Waiting shows only while it has cards.
- **One job per view:**
  - **Board** is for prioritizing tasks.
  - **Outline** is for reviewing, editing and organizing tasks.
  - **Calendar view** is for moving tasks around in time.

## Already known

- ✅ Today: with the calendar box shown, the task title is squeezed out of the list row.
- Delete only works from the detail panel, not from the row or the keyboard.
- Quick-add only takes a title.

## Review notes

1. ✅ **Task row: checkbox and title misaligned.** Worst when the board or project label (e.g. "Inbox") sits under the title. Either make the checkbox bigger, or rebalance the checkbox and the title block with a bit more spacing so the row doesn't look off.
2. ✅ **Task detail doesn't feel like a card.** Opening a task from Today doesn't really look like a card. Improve the look.
3. ✅ **Detail layout by screen width.** On a wide screen, show the task card on the right and keep the task list on the left. On a narrow window (e.g. half screen) showing only the card is fine.
4. ✅ **Card close button barely visible.** The ✕ to close the card is hard to see.
5. ✅ **Card title doesn't look good.** The task title at the top of the card needs better styling.
6. ✅ **Boards: layout feels cramped.** The board view is OK but tight. Later, look at SkedPal's boards for inspiration.
7. ✅ **Boards: move the board selector.** It shouldn't sit right above the columns. Proposed order, top to bottom:
   - the board selector (choose which board to view),
   - then the board title,
   - then, where the selector is today, Notion-style view settings.
8. ✅ **Priority defaults to ASAP / NEXT / NORM.** That should be the default priority scale.
9. ✅ **No settings page for Tasks.** For now, add two display settings:
   - **By priority:** ASAP / NEXT / NORM.
   - **By status:** To do / Doing / Done.

## Reference: SkedPal's prioritization principle (pasted by the user)

The parts that worked well for the user:

- **Relative priority, not only absolute levels.** The board shows one column per priority level, named as you like (A/B/C/D, High/Med/Low, ASAP/NEXT/NORM). Within a column, order sets the priority: moving task X above task Y in the ASAP column means X comes before Y.
- **Scheduling, for "build your day" later:** high-priority tasks are scheduled as early as possible, unless a time-bound task requires otherwise.
  - Scenario I: A is high priority and flexible, B is lower priority but due today. A gets scheduled first, then B.
  - Scenario II: same tasks, but there's room for only one today. B goes today because it's due, and A moves to tomorrow.
- The underlying idea: time is zero-sum. Scheduling one task earlier means another waits, so choosing what gets scheduled is the point of prioritizing.

## Reference: SkedPal Board (https://docs.skedpal.com/board/using-the-board)

The user pointed to this page as a good model for Boards. Summary, read 2026-12-06:

- **Columns are priority levels.** The leftmost column is the highest priority, the rightmost the lowest. Up to 9 levels are allowed (3 to 5 recommended). Click a column name to rename it.
- **Each column has a color box** next to its name. Clicking it changes the color, and the Outline uses that color to highlight tasks.
- **One column is the default priority**, marked with `*` and set through the column menu → "Set as default". New tasks get that priority unless you choose another.
- **Relative priority by position.** Dragging a task sets its rank: higher in a column means more important. The top task of a column still ranks below every task in the column to its left.
- **Loading tasks.** The board starts empty and is filled by opening a filter, using presets (e.g. "Next 7 days", which loads everything scheduled in that window) or custom filters. Board filters are separate from the left-pane filters. A loaded board view isn't saved.
- **Adding tasks.** Use "Add task" at the top or bottom of a column, or "cherry-pick" from the Outline by hovering a line and clicking Add.
- **Breakdown and roll-up.** Breakdown splits a project or recurring task into subtasks. Roll-up removes a task's own priority so it inherits its parent's.
- **Metrics.** With a timeframe loaded, the top of each column shows scheduled vs. completed hours per zone (darker = completed, lighter = scheduled). A Time Map icon toggles Time Map color indicators.

Fit with notes 6–9: the "by priority" board view would be ASAP / NEXT / NORM columns (highest on the left), with a default column, colors, and ranking inside each column. A board selector or filter at the top picks which tasks get loaded.
10. ✅ **Boards: quick filters above the board.** Add **Next 7 days**, **This week** and **Unplanned tasks**, which filter the tasks loaded into the board, like SkedPal's board filters. Assumed meanings:
    - Next 7 days: do-on date within today to today + 6.
    - This week: do-on date within the current Monday–Sunday.
    - Unplanned: no do-on date.

## Reference: SkedPal task properties (https://docs.skedpal.com/planning/understanding-task-properties)

Inspiration only. SkedPal is more complicated than what we want. Summary, read 2026-12-06:

- **Priority is relative.** It sets which tasks get scheduled first. It isn't a hard rule.
- **How priority is set (the part worth keeping):**
  - Click the priority chip on the line to pick a level.
  - A line without its own priority inherits it from the line above it in the Outline, otherwise it gets the board's default.
  - An inherited value shows as a dimmed chip with an arrow. Clicking the chip overrides it, and its ✕ removes the override.
  - A triage tool can set priorities in bulk.
- **Plan vs deadline:**
  - The plan is what schedules the task: time-bound (must finish by a date) or flexible, with an optional start date before which nothing is scheduled.
  - The deadline is for reference only.
  - SkedPal recommends flexible plans plus priority over hard dates, unless a date is truly hard.
- **Duration:**
  - Each task has its own duration; it is not passed down to subtasks.
  - A parent task's duration is the sum of its subtasks'.
  - A task shorter than the scheduling step counts as a "small task" and is grouped with others.
- **For "build your day" later, probably simplified or skipped:**
  - Time Maps: preferred times of day.
  - Zones and budgets: time caps per day or week.
  - Time block vs bundle: how a task is placed in time.
  - Minimum block length when a task is split.
  - Buffer after a task.
  - Auto-defer: pushes a missed task to a later date.
  - Parent task options: plan passed down to subtasks; subtasks in sequence or in parallel.

Possible fit:
- Priority chips on rows and cards, with an inherited priority shown dimmed (subtask from its parent).
- **Conflict to settle:** today a subtask without its own priority stays in the Inbox. With inheritance, a subtask whose parent has a priority would leave the Inbox.
- Our "do on" date plays the role of a flexible plan. "Deadline" stays the hard date.

## Next review (after the v0, 2026-12-06)

The v0 is good enough to run as is. Items to review next:

11. ✅ **Task card: less like a form, more like a card.** Done 2026-12-06 (v1, to adapt with use):
    - The header shows project › parent above the title.
    - Every property is a small label under the title: priority, do date, due date, duration, project, status, repeat, Someday. Clicking one opens its editor; empty ones are greyed and missing ones outlined in amber.
    - The "To leave the Inbox" links open the right editor.
    - The body holds notes and subtasks, with history folded away. Rework the card's look and feel. Today it reads as a list of fields stacked one under another. It should feel like a card: the title, key facts at a glance, and fewer visible form controls.
12. ✅ **Priority as a clickable label on the card** (replacing the dropdown field):
    - The card shows the priority as a label.
    - Clicking the label opens the list of priority levels to choose from.
    - A chosen priority shows the level's color on the label (ASAP red, NEXT amber, NORM grey).
    - An inherited priority shows the label greyed out. Picking a level overrides it.
    - Clearing: an ✕ on the label removes the task's own priority, so it inherits again (SkedPal-style). Decided 2026-12-06.
    - Rows and board cards get the same label, with the same look and the same click behaviour. Decided 2026-12-06.
13. **Outline: drag and drop between parent tasks and, above all, between projects.**
    What works today (tested 2026-12-06):
    - Dropping on a task places the dragged task right after it, at the same level and in the same project. This works across projects and parents.
    - Dropping on a project's header line moves the task to the end of that project.

    Gaps to fix:
    - ✅ **No "drop into" a task to make it a subtask.** Done 2026-12-06: the middle third of a row drops inside it (as its last subtask), framed while hovering. Today you can only drop beside a task, never under it. Proposal: dropping on the right part of a row, or holding it over the row, nests the task as its last subtask.
    - ✅ **The project drop zone is only the header line.** Fixed 2026-12-06: the whole project block takes the drop and highlights. User hit it 2026-12-06: dropping near the "Add a task" bar did nothing, so drops had to be very precise. Dropping on the rest of a project's area does nothing, which makes an empty or collapsed project hard to hit. The whole project block should accept the drop.
    - ✅ **No placement indicator and no "before".** Done 2026-12-06: the top half of a row drops above it, the bottom half below, with a line marker. The row only gets a ring and the task always lands after it. Show a line where the task will land (before, after, or inside).

    Note: the outline priority labels on rows are fine for now (user, 2026-12-06). Item 12 is mainly about the task card.
14. ✅ **The Inbox is not a project.** It is a workspace view that gathers every task still missing something: project, duration, deadline or priority (user, 2026-12-06). New tasks land there through that same rule, since a new task is nearly always missing something. No "triaged" flag.
    **Done 2026-12-06, as a presentation change.** Storage is unchanged: tasks with no project still sit in the hidden system container (`is_inbox`).
    - Why not make `project_id` nullable: it would gain nothing visible and break the sibling and ordering lookups (`projectId = …` never matches NULL), and it would need a data migration.
    - What changed:
      - The container reads **"No project"** in the Outline, the task card's project list and the board selector.
      - Rows and board cards show no project name for unfiled tasks.
      - The sidebar's **Inbox** stays: it's the triage view.
      - Fane: omitting `project` means no project, and `"none"`, `"no project"` and the old `"Inbox"` all work. The project list says "(no project: tasks not filed yet)", and the skill text no longer talks about an "Inbox project".
15. ✅ **Date fields: edit the whole date at once.** The browser's date box made you set day, month and year one part at a time. Now you type the full date (in your locale's order, or ISO, or day/month without a year) or pick it on a calendar. An empty Do on / Due on shows a greyed "No date". Done 2026-12-06.
16. ✅ **Board: a click anywhere on a card opens it.** Only the title used to open it. Done 2026-12-06.
17. ✅ **Duration: a bare number means minutes** ("30" → 00:30). Done 2026-12-06.
18. ✅ **Task card: Enter should validate the field.** Typing 45 in Duration and pressing Enter showed nothing, so it wasn't clear it had been understood. Now Enter saves, leaves the field and shows the result (00:45). Escape undoes the edit. Done 2026-12-06.
19. ✅ **Task card: show what is missing to leave the Inbox.** Done 2026-12-06: a dashed bar listing what's missing (each item jumps to its field) and a dashed outline on each missing field. When opening a task card (from the Inbox or anywhere else), it's hard to see which fields are still empty, so the user keeps going back to the Inbox list to check (user, 2026-12-06). Ideas:
    - Highlight the missing fields in the card itself (project, duration, deadline, priority), e.g. an accent outline or a "Missing" marker on each one, cleared as soon as it's filled.
    - A short line at the top of the card: "To leave the Inbox: add a duration and a deadline", with each item clickable to jump to that field.
    - Use the same rule as the Inbox view, including inheritance: an inherited priority counts as filled, and summary tasks and Someday ideas only need a project.
    - Fits with item 11 (the card redesign).
20. ✅ **Project colors.** Done 2026-12-06: palette from the dot before each Outline project; Personnel yellow and Work red set in the sandbox. Add a way to set a project's color, to bring more color into the views (user, 2026-12-06).
    - Today: projects already store a `color` (the assistant's tools can set it), but the web has no way to choose it, and the outline doesn't use it.
    - Where to set it: a color dot next to the project name in the Outline. Clicking it opens a small palette, like SkedPal's color box on board columns.
    - Where to show it: the project dot in rows and board cards, the Outline header, and the board selector.
    - The user's colors, taken from their calendars: pink, yellow and red, one per calendar (which calendar has which color is in the owner's private plugins repository, `fane-plugins`, `docs/FORK-PRIVATE-NOTES.md`). Set these on their projects when we build it. Later, suggesting a color from the matching calendar could be nice.

## Reference: SkedPal scheduling status (https://docs.skedpal.com/planning/scheduling-status)

Inspiration for making the settings (priority, status, dates, Inbox state) readable at a glance through small labels and icons. Sent by the user 2026-12-06. Summary:

- **One status icon next to the title**, on every planned line: Outline, task detail, Today and other lists. The same icon changes shape and color with the state.
- **Color tells the urgency of a dated task:** green when there's plenty of slack before the deadline, yellow when slack is limited, red when there's very little or none.
- **Other states each have their own icon:**
  - gray calendar: new or edited, not scheduled yet;
  - flexible: no hard date;
  - recurring: on the parent task;
  - unscheduled or partly scheduled: click it to see why;
  - missed: the end date has passed and the task isn't done;
  - "will schedule later": out of the scheduling window.
- **Inherited state is shown on subtasks** that have no plan of their own, the same way we now show an inherited priority.
- **Clicking the icon explains it.** For example, an unscheduled task shows the reason, and a short list of reasons links to the fix.

Possible fit for us, kept simpler:
- A single compact label set on rows and cards: priority label (item 12), a date chip colored by how close the deadline is (green, amber, red, and red when overdue), and an Inbox marker when something is missing (item 19).
- Clicking a label edits that property in place.
- Later, with "build your day": a small "scheduled / not scheduled (why)" marker.
21. **Task card: rework where the labels go.** All the property labels at once, on two rows, feel clunky (user, 2026-12-06, after trying the v1 card). Later: group them (e.g. planning: do / due / duration; organising: project / priority / status; less used: repeat / Someday behind a "more" control), or show only the ones that are set or missing.
22. **Cancelled, separate from Done (next release).** A task the guardian or the assistant created that no longer applies must be closed as **Abandoned**, not Done (user, 2026-12-06). The store already has it: status `cancelled`, set with `todo_complete action=cancel`, shown `[-]` in the assistant's lists and greyed like Done in the UI. Missing:
    - A way to abandon from the UI: an "Abandon" action next to Done on the card and in the row menu, and Abandoned in the status menu. Reopen works the same as for Done.
    - The word stays "Cancelled" (user, 2026-12-06: "cancelled is fine").
    - Kept apart from Done: not counted in "Done yesterday" (briefing) or completion stats; the Completed view shows it with its own mark, or a filter.
    - Tasks linked to an email: abandoning takes the email out of the actions. See task-ai-integration.md §3b.
    - Built 2026-12-06 (sandbox): Cancel from the row "…" menu and the card, Cancelled group in Completed, not counted in "Done yesterday". The mail move is still to do (Fane side).
23. **Someday shows instead of the priority** on rows and board cards (user, 2026-12-06): Someday is out of priority management. The priority stays saved and shows again when the task leaves Someday. Built 2026-12-06.
24. **In the Outline, the unfiled tasks are titled Inbox** (user, 2026-12-06), not "No project". Rows and the card still say "No project"; the assistant's outline (`views.ts`) still says "No project" too. Decided 2026-12-07: leave the assistant's lists and brief as they are. Tasks without a duration count as 0 in Next 7 days and show as "+N without duration" (user, 2026-12-07).
