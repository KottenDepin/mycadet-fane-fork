# Trying Tasks without touching your assistant

A second assistant, built from the `Fane-Work-tasks` branch, runs next to
your usual one under its own name, with its own data
(`~/.local/share/cadet/assistants/tasks-test`). Your usual assistant is not
modified. Commands below use the branch's own CLI (`bun run cli/src/index.ts`,
shortened to `cli`), not your installed `cadet`.

## 1. Set up (once)

```bash
git clone https://github.com/kottendepin/mycadet-fane-fork.git cadet-tasks-test
cd cadet-tasks-test
git checkout Fane-Work-tasks
bun install
alias cli="bun run cli/src/index.ts"
```

## 2. Start the test assistant

```bash
export ANTHROPIC_API_KEY=<your key>     # or later: cli setup --provider anthropic
cli hatch --name tasks-test --remote local    # waits for "Assistant ready"
cli app start                                 # builds the web UI, serves http://127.0.0.1:7840
cli pair                                      # prints a pairing code
```

Open `http://127.0.0.1:7840` in a browser (not the Mac app, so the app stays
on your usual assistant) and enter the pairing code.

Next time: `cli wake && cli app start`.

## 3. Test

Chat:

- [ ] "Add 'Prepare board deck' to a new project Launch, due Friday, with subtasks Outline, Numbers, Review"
- [ ] "What's on my plate today?"
- [ ] "Make my priorities ASAP, NEXT, NORM" then "Mark the deck ASAP"
- [ ] "Add a weekly review every Monday with the checklist: inbox zero, calendar, projects"
- [ ] "Park 'Learn piano' as a someday idea"

Tasks view (shortcut above Pinned):

- [ ] Today and Upcoming show the tasks; the weekly review shows one greyed row for next time
- [ ] Launch, Outline: Enter adds, F2 renames, Space ticks, Tab / Shift-Tab indents, ⌘↑/⌘↓ moves
- [ ] Launch, Board: drag a card to In progress, then to Done
- [ ] Open a task: change dates, priority, notes; delete it and use Undo
- [ ] Complete the weekly review: the next one appears with the checklist kept
- [ ] Ask Cadet to change a task while the view is open: it updates by itself

Note anything that feels wrong in how it flows.

## 4. Keeping up with Cadet releases

Tasks follows Cadet **releases** (`vX.Y.Z` tags), not upstream `main`, so the
branch matches the `cadet` version you run. Every day the
`Tasks vs new Cadet release` workflow (on the fork's `main`) trial-merges the
newest release into a throwaway copy of this branch and runs the check below;
a red run means the next upgrade needs Tasks work first.

To take a release (on Fane-Work-tasks):

```bash
git remote add upstream https://github.com/vargasjr-dev/mycadet-temp.git  # once
git fetch --no-tags upstream 'refs/tags/v*:refs/tags/v*'
git merge vX.Y.Z
BASE_REF=vX.Y.Z scripts/check-tasks-plugin.sh   # must end with "OK"
```

Then upgrade the installed `cadet` to the same version. The Cadet files
Tasks changes are listed in `task-plugin-design.md` ("Touch points in Cadet");
they are the only places a release can conflict.

Your tasks are backed up daily (`plugins-data/default-tasks/backups/`), and
**Export tasks** at the bottom of the Tasks sidebar saves them all as JSON.

## 5. Stop or remove

```bash
cli ps                    # list assistants
cli sleep                 # stop the test assistant
cli app stop              # stop the web UI server
cli retire tasks-test     # delete the test assistant and its data
cadet use <your usual>    # if your installed CLI now points at tasks-test
```
