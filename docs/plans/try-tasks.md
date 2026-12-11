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
a red run means the next upgrade needs Tasks work first. On Mondays the same
workflow previews the next release by trying the newest pre-release (`-dev`)
tag, so that work can be done before release day.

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

## 6. Fane in production on the fork (since 2026-12-06)

Fane-Cadet runs Tasks from a **pinned checkout**, not from this working
copy, so edits here never reach Fane by accident:

- Code: `~/Developer/VSCode/cadet-fane-prod`, a git worktree of this repo
  checked out (detached) at a pushed commit.
- Fane's `runtime/0.14.1-tasks-fork` is a link to
  `~/.local/share/cadet/fork-runtime`, whose `node_modules/@mycadet/{assistant,gateway,credential-executor}`
  link into that checkout. Cadet runs the **newest** entry in `runtime/`.
- The browser UI on 7840 is served by that checkout's CLI with
  `CADET_ENVIRONMENT=local`.
- Backup taken before the switch (Fane stopped):
  `~/.local/share/cadet/backups/Fane-Cadet-pre-tasks-fork-2026-12-06.tar.gz`.

Update Fane to a newer pushed commit, from your own terminal:

```bash
scripts/fane-deploy.sh <commit>        # shows the plan, changes nothing
scripts/fane-deploy.sh <commit> --go   # backs up tasks.sqlite, moves the checkout, restarts, checks
scripts/fane-status.sh                 # any time: is Fane still on the fork?
```

The script refuses a commit that is not on GitHub, and asks for
`--allow-schema-upgrade` when the commit upgrades the Tasks store. The same
steps by hand:

```bash
cd ~/Developer/VSCode/cadet-fane-prod
git fetch && git checkout --detach <commit> && bun install
CADET_ENVIRONMENT=production bun run cli/src/index.ts sleep   # from your own shell, never through Fane
CADET_ENVIRONMENT=production bun run cli/src/index.ts wake
CADET_ENVIRONMENT=local bun run cli/src/index.ts app restart
```

Since Cadet 0.14.2 (taken 2026-12-11):

- Wake Fane with the checkout's CLI (`scripts/fane-wake.sh` does it), not the
  installed `cadet wake`: the installed 0.14.1 looks for start files that
  0.14.2 renamed and cannot start it.
- The web app on 7840 asks for a login (user `cadet`). The password is printed
  once, at the first `app restart`; the deploy script saves that line in
  `~/.config/cadet-local/app-login.txt`. A new one:
  `CADET_ENVIRONMENT=local bun run cli/src/index.ts app reset-password`.

Watch out:

- `cadet upgrade` (or anything installing a newer runtime) puts a newer entry
  in `runtime/` and **silently moves Fane back to stock Cadet**: the Tasks data
  stays, the plugin and screen disappear. Take Cadet releases through this
  branch instead (section 4), then update the checkout.
- `cadet app start/restart` from the installed CLI serves the stock UI again
  (no Tasks screen). Use the checkout's CLI as above.
- `cadet upgrade` 0.14.1 itself fails ("Invalid runtime version 'vv0.14.1'")
  and its pre-upgrade backup failed (ENOTEMPTY in the temp folder).

Go back to stock: the fork is 0.14.1 code and ran one 0.14.1 database
migration (`migrateScheduleMaxRunCost`) on Fane's database, while the stock
0.14.1 upgrade is broken. So the clean way back is the backup:

```bash
cadet sleep
mv ~/.local/share/cadet/assistants/Fane-Cadet ~/.local/share/cadet/assistants/Fane-Cadet.fork
tar -xzf ~/.local/share/cadet/backups/Fane-Cadet-pre-tasks-fork-2026-12-06.tar.gz -C ~/.local/share/cadet
cadet wake && cadet app restart
```

Everything since the switch is lost that way (move anything worth keeping
from `Fane-Cadet.fork`). The embedding models are not in the backup and are
downloaded again. Nothing on this Mac restarts Cadet at login (no launch
agent): after a reboot run `scripts/fane-wake.sh`.
