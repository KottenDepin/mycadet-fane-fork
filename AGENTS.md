# Instructions for a session working in this repository

This file is named AGENTS.md because Cadet's `.gitignore` keeps a root `CLAUDE.md` out of git.

This is the owner's fork of Cadet. His assistant, Fane, runs from it. The fork adds the Tasks plugin (`assistant/src/plugins/defaults/tasks/`), the Tasks phone app (`fane-tasks-phone/`), the Tasks screens of the web app, and the `scripts/fane-*.sh` scripts. Everything else is Cadet's own code.

## Branches (owner, 26 December 2026)

- `Fane-Work-tasks` is what is deployed to Fane. A working session never pushes to it: it moves only at a deployment, to the commit that went live.
- `tasks-next` is what is built: work is merged there when its tests pass. Short work branches are cut from it and deleted once merged.
- `main` follows Cadet and is not worked on.
- Tasks is to move to the owner's private plugins repository as a plugin, without the Tasks screens of Cadet's own client; the plan is kept there. Until then Tasks is maintained here.

## This repository is public

Owner's decision, 25 December 2026: the fork stays public. So:

- **Nothing personal or secret is committed here**, in code, documents, screenshots or commit messages: no person's name, no household fact, no real address, login, task, mail or calendar name, no key or password, no Tailscale name.
- **Where it goes instead:** the owner's private plugins repository, `KottenDepin/fane-plugins` (https://github.com/KottenDepin/fane-plugins), in the file `docs/FORK-PRIVATE-NOTES.md`, filed under the document it belongs to. That file is written on that repository's branch `next` (its `main` is what is deployed there and receives the file at the next deployment). The document here then says "see the private notes". A session that cannot reach that repository writes nothing personal here and tells the owner what it left out.
- Screenshots and test data use made-up content, as the existing ones do.
- Write "the owner", not his name.

## Where things are written down

- Plans and decisions: `docs/plans/` (Tasks design, trying Tasks, the local models proposal, the model switch).
- Deploying to Fane, done on the Mac from the owner's own terminal, when the owner says so: `scripts/fane-deploy.sh <commit of tasks-next> --go`, then `scripts/fane-status.sh`, then `git push origin <that commit>:Fane-Work-tasks` so that `Fane-Work-tasks` names what is live. Only pushed commits are deployed.
- Taking a Cadet release: `scripts/fane-upgrade.sh vX.Y.Z`.
- Switching Fane between model providers: `scripts/fane-llm.sh`, described in `docs/plans/fane-llm-switch.md`.
