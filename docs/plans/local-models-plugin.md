# Local models for Fane: proposal and plugin draft

Status: proposal, 2026-12-07 · Nothing built from this doc yet.
Updated 2026-12-10: mail follow-up of closed tasks (§3 Mail, §4, §6, §7).

Personal details (people's names, household facts, calendar names, where earlier notes are kept) are not in this public repository. They are in the owner's private plugins repository, `fane-plugins`, in `docs/FORK-PRIVATE-NOTES.md`.

## 1. Principle

The local model does the cheap, frequent, bounded jobs: classify, extract,
shorten, rank and compare. Fane's paid model runs only when something needs
judgement or an action. Three rules follow:

- **The local model never acts irreversibly.** It labels, drafts and
  proposes. Writing calendar events and closing tasks stay with Fane or
  with you. Mail is moved only by the follow-up watch below: on a decision
  you already took in Tasks, between labels, never deleted (owner,
  2026-12-10).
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

The watcher keeps your rule for new mail: it only adds labels.

### Mail follow-up of closed tasks (owner rules, 2026-12-10)

A recurrent watch of the plugin. Closing a task in Tasks (Mac, phone or
Fane) is the decision; the watch only carries it over to the mail. The
link already exists: a task made from mail holds `Source: gmail:<id>` (or
`mail:<id>`) in its notes, plus an email link for Gmail.

| You did | The mail in 01 - En Attente |
| --- | --- |
| **Cancelled** the task ("not doing it") | Goes back to the Inbox: label 01 - En Attente removed, Inbox added. The inbox-cleaning routine picks it up later, and you still see it. |
| Marked the task **done** | Released and filed by the archiving rules shared with the Thunderbird plugin (and Fane). The watch applies those rules; it does not keep a second copy of them. |

The archiving rules are `mail-rules.json` in the Drive folder "Mails
Macros", the same file the Thunderbird "Shared Mail Rules" extension reads.
`mail-watch.py` already downloads it (read-only, cached 1 h) and compiles it
(`load_rules`, `compile_rules`): `archive.sender` and `archive.recipient`
give the folder, `special.factures` and `special.calendar` the two special
cases. The follow-up watch reuses that code. The extension's own source is
not on this Mac and is not needed: the JSON file is the contract.

- **Each run (code, no model):** list tasks closed since the last run that
  have a `Source:` id; keep those whose mail is still in 01 - En Attente;
  apply the row above; log one line per mail.
- **Where the model comes in:** only for a done task whose mail matches no
  archiving rule. The local model proposes the folder, as it does for
  unmatched new mail; an unsure answer leaves the mail where it is and
  escalates to Fane.
- **No report for a cancel.** You tapped it yourself, so it is not repeated
  in the morning brief. The decision log keeps the trace. Only failures
  are reported (mail not found, Gmail refused the change).
- **Safety:** never deletes; touches only mail that is in 01 - En Attente
  and is linked to a closed task; a mail linked to several tasks waits
  until all of them are closed; reopening a task does not move the mail
  back. Dry-run first, like every watch.
- **Replaces** two brief rules once live: "mention expired ones so the owner
  can archive them" for task-linked mail, and nothing changes for the
  opposite direction (you archive the mail → Fane completes the task).

Until this watch exists, nothing moves the mail: a cancelled task leaves
its mail in 01 - En Attente.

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
  sinks/       label, mail-release, task-capture, wake, digest-file, fridge-feed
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

Recovered from the previous assistant's memory (conversations of
2026-10-29 and 11-01) and from Fane's copy (2026-11-26). Where those notes
are kept: see the private notes.

**Decided**

- Panel: 7.5 inch, black and white, 800×480, SPI.
- Three buttons: refresh, next day, mode. No automatic cycling; the chosen
  view survives sleep.
- Three views: Today (date, weather, agenda), a household member's week (7 rows),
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
- The household member's schedule: sent to Fane on Discord. Fane turns the message into
  the week's rows and saves them; the feed serves the saved week. No
  calendar sharing is needed.
- This Mac is the always-on host for the feed and the watches. A Raspberry
  Pi is available in storage; it is not needed now. Its use would be as a
  fallback host for the feed if this Mac stops being always on.

**Still open**

- How Fane stores that week: a small file the feed reads, or events in a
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
2. Mail follow-up of closed tasks (§3): cancelled → Inbox first (code
   only), then done → archiving rules once those are readable by the plugin.
3. Mail to Tasks capture (§3 Mail, steps 3 and 4).
4. Fridge feed in a browser: Today view from Tasks, calendar and weather.
5. Order the Waveshare parts (hardware decided, §5).
6. Calendar change watch, then Inbox triage suggestions.
7. Budget category suggestions.
8. Package as the `local-watch` plugin.

## 7. Decisions

Taken 2026-12-07: Waveshare hardware; light 1,000 mAh battery with a
30-minute refresh; the household member's schedule through Discord to Fane; this Mac as the
always-on host (§5).

Taken 2026-12-10: a cancelled task sends its mail back to the Inbox; a
done task releases its mail through the Thunderbird archiving rules; no
brief line for a cancel; this is a recurrent job of the plugin (§3).

Still needed from you:

1. Button position: side edge or bottom.
2. Go to order the parts (panel, driver board, 1,000 mAh battery, magnets).
3. How often the follow-up watch runs: every 15 minutes is the suggestion.
