# Local models for Fane: proposal and plugin draft

Status: proposal, 2026-12-07 · Nothing built from this doc yet.

## 1. Principle

The local model does the cheap, frequent, bounded jobs: classify, extract,
shorten, rank and compare. Fane's paid model runs only when something needs
judgement or an action. Three rules follow:

- **The local model never acts irreversibly.** It labels, drafts and
  proposes. Moving mail, writing calendar events and closing tasks stay with
  Fane or with you.
- **Code first, model second.** Rules, date math and slot finding are plain
  code. The model fills only the gap that code cannot (free text).
- **Every answer is checked.** The model returns JSON that is validated
  against a schema; an invalid or unsure answer escalates to Fane instead
  of guessing.

## 2. What this Mac can run

Apple M6, 24 GB memory. Installed in Ollama:

| Model                  | Size   | Proposed role                                                                                  |
| ---------------------- | ------ | ---------------------------------------------------------------------------------------------- |
| `qwen3.5-9b-32k`       | 7.6 GB | Main worker: classify and extract. Measured about 1 s per mail, called directly on port 11434. |
| `qwen3.5-4b-32k`       | 4.0 GB | Fallback when memory is tight, and for one-line shortening.                                    |
| `qwen3-embedding:0.6b` | 639 MB | Similarity: duplicate tasks, "same thread as", nearest category.                               |
| `gemma4-12b-32k`       | 7.7 GB | Second opinion on the labelled test set only; not loaded day to day.                           |

Keep one chat model and the embedding model loaded. Two 8 GB chat models at
once leave too little of the 24 GB for Cadet and the browser.

Call Ollama directly. Going through `assistant inference send` took about
60 s per call in the mail-watch trial.

## 3. Jobs, by what you do

### Mail (exists: `workspace/bin/mail-watch.py`, not scheduled yet)

1. Shared Thunderbird rules add the folder label. No model.
2. Unmatched mail: the local model picks a label and an "important" flag.
3. **New:** for important mail, the local model also extracts a small record:
   who, what is asked, deadline, amount, and whether a reply is expected.
4. **New:** that record becomes a Tasks Inbox item marked "to confirm", with
   the mail as a link. This is capture step A3 without a paid call.
5. One wake of Fane per run, only for mail that needs a decision or a draft.

The watcher keeps your rule: it only adds labels.

### Tasks

- **Inbox triage (A2):** for a task missing project, priority or duration,
  propose values from its title and the nearest existing tasks. Stored as a
  suggestion you accept or ignore in the Tasks view.
- **Duplicates:** embeddings flag "this looks like an existing task" at
  capture time, so mail and chat do not create the same task twice.
- **Stale tasks:** weekly, code lists tasks untouched for N weeks; the model
  writes the one-line reason shown in the brief.

### Calendar

- **Change watch:** code compares the next 7 days with the last snapshot
  (new, moved, cancelled, overlapping). The model writes the one-line
  summary. Fane is woken only for a conflict with a planned task.
- **Events hidden in mail:** appointment confirmations and invitations are
  extracted as a proposed event. Nothing is written to a calendar without
  your approval.
- **Plan my day (T4b):** slots are computed by code from your hours and
  busy times. The model only orders ties and words the proposal.

### Fridge display

The display needs short text that fits fixed rows, refreshed every 15 to
30 minutes, all day. That is the ideal local job: see §5.

### Budget

- **Category suggestion** for imported bank rows, from the description and
  the nearest already-categorised rows. Bank data never leaves the Mac.
  Suggestions only; the Import screen stays the place where you confirm.

### Morning brief

- An overnight local digest (new mail by label, calendar changes, tasks due)
  written to a file, so the paid brief turn reads one page instead of
  calling several tools.

## 4. Plugin draft: `local-watch`

Shape, following your earlier constraints (the assistant handles login;
sources, model and wake kept apart; settings out of the code):

```
local-watch/
  sources/     gmail, calendar, tasks, bank-export   (read only, through Cadet's OAuth)
  jobs/        classify, extract, shorten, similar   (prompt + JSON schema + checks)
  sinks/       label, task-capture, wake, digest-file, fridge-feed
  runner       timers started in the init hook, stopped in shutdown
  config       model, interval per watch, labels, quiet hours, dry-run
  log          one line per decision: input id, model answer, check result, action
```

- **Hooks and tools only.** Installed plugins cannot add screens, and this
  one needs none. Two tools for Fane: `watch_status` (what ran, what was
  escalated) and `watch_run` (run one watch now, optionally dry).
- **Login:** every source goes through `assistant oauth request`. The
  plugin stores no credentials.
- **Dry-run first:** each watch has a dry mode that logs what it would do.
  A watch is switched on only after you have read a dry run.
- **Test set:** keep 100 of your own mails with the label you consider
  right. Any model or prompt change is scored against it before it goes
  live. This is also where `gemma4` earns its place, as a comparison.
- **Cost guard:** at most one wake per run and per watch, with a daily cap.

Start as scripts in Fane's workspace (as mail-watch is today) and package
them as the plugin once two watches are proven. That avoids designing the
plugin around one case.

## 5. Fridge e-paper display (recovered)

Recovered from the previous assistant's memory
(`~/.local/share/vellum/assistants/vellum-lucid-hen-yrf8wh/.vellum/workspace/memory/concepts/fridge-display.md`,
conversation "E-Paper Display Power Modes", 2026-10-29 and 11-01) and from
Fane's copy (`Fane-Cadet/workspace/memory/concepts/fridge-e-paper-display.md`,
2026-11-26).

**Decided**

- Panel: 7.5 inch, black and white, 800×480, SPI.
- Three buttons: refresh, next day, mode. No automatic cycling; the chosen
  view survives sleep.
- Three views: Today (date, weather, agenda), Alix's week (7 rows),
  Combined.
- Battery and Wi-Fi, no cable in use; a USB-C opening stays for flashing.
- The Mac serves a small JSON payload (`/fridge-display/today`, `/week`);
  the ESP32 draws it with built-in fonts. No image push. Long titles are
  shortened on the Mac.
- A "last updated" time is always shown.
- Refresh pattern: partial refresh for the timestamp, full refresh when the
  agenda or view changes.
- Magnets: four to six Ø15×3 mm. Test the fridge door before gluing.

**Decided 2026-12-07 (owner)**

- Hardware: the Waveshare path, 7.5" B/W panel plus the Waveshare ESP32
  e-Paper driver board (about 80 € with battery and magnets).
- Battery: chosen for low weight. That means the 1,000 mAh pouch (about
  5 mm thick), which also keeps the 20 to 22 mm depth. To make it last,
  refresh every 30 minutes, not 15, and at once on a button press.
- Alix's schedule: sent to Fane on Discord. Fane turns the message into
  the week's rows and saves them; the feed serves the saved week. No
  calendar sharing is needed.
- This Mac is the always-on host for the feed and the watches. A Raspberry
  Pi is available in storage; it is not needed now. Its use would be as a
  fallback host for the feed if this Mac stops being always on.

**Still open**

- How Fane stores Alix's week: a small file the feed reads, or events in a
  calendar of its own. A file is simpler and is the suggestion.
- Button position (side or bottom); enclosure files not generated.
- Exact board and panel dimensions, needed for the enclosure.
- Nothing ordered, nothing built.

**What changes now that Tasks exists**

- The Today view can show tasks next to events: planned today, overdue
  count and the task to start with, from the same data as the brief
  (`todo_list view=brief`) and the calendar already read for Today (T4a).
- The feed is a `fridge-feed` sink of `local-watch`: code assembles the
  rows, the local model shortens titles to the row width and nothing else.
- The ESP32 cannot sign in to Cadet. Serve the feed from a small separate
  service on the home network that reads Cadet with its own token and
  caches the last payload, so the display still updates when Fane sleeps.
- The feed can be built and checked in a browser before any hardware is
  bought. That also settles row counts and text sizes for the enclosure.

## 6. Suggested order

1. Mail watch: dry run over 48 h, then one real wake, then schedule it
   (already the next step).
2. Mail to Tasks capture (§3 Mail, steps 3 and 4).
3. Fridge feed in a browser: Today view from Tasks, calendar and weather.
4. Order the Waveshare parts (hardware decided, §5).
5. Calendar change watch, then Inbox triage suggestions.
6. Budget category suggestions.
7. Package as the `local-watch` plugin.

## 7. Decisions

Taken 2026-12-07: Waveshare hardware; light 1,000 mAh battery with a
30-minute refresh; Alix's schedule through Discord to Fane; this Mac as the
always-on host (§5).

Still needed from you:

1. Button position: side edge or bottom.
2. Go to order the parts (panel, driver board, 1,000 mAh battery, magnets).
