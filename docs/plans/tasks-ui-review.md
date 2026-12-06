# Tasks UI review notes

Review of the Tasks screens on the `tasks-test` sandbox assistant
(http://127.0.0.1:7841, branch `Fane-Work-tasks`). Notes are logged as they
come; nothing here is changed until the review is done.

## Decisions

- Tasks are assigned to a date only, with no time of day. Times are set later in "build your day".
- Duration is entered as `HH:MM` (hours:minutes).
- No default priority: a new task has none and stays in the Inbox (triage) until one is set, along with its project, duration and deadline.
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
