# Instructions for a session working in this repository

This file is named AGENTS.md because Cadet's `.gitignore` keeps a root `CLAUDE.md` out of git.

This is the owner's fork of Cadet. His assistant, Fane, runs from it. The fork adds the Tasks plugin (`assistant/src/plugins/defaults/tasks/`), the Tasks phone app (`fane-tasks-phone/`), the Tasks screens of the web app, and the `scripts/fane-*.sh` scripts. Everything else is Cadet's own code. The work branch is `Fane-Work-tasks`; `main` follows Cadet.

## This repository is public

Owner's decision, 25 December 2026: the fork stays public. So:

- **Nothing personal or secret is committed here**, in code, documents, screenshots or commit messages: no person's name, no household fact, no real address, login, task, mail or calendar name, no key or password, no Tailscale name.
- **Where it goes instead:** the owner's private plugins repository, `KottenDepin/fane-plugins` (https://github.com/KottenDepin/fane-plugins), in the file `docs/FORK-PRIVATE-NOTES.md` on `main`, filed under the document it belongs to. The document here then says "see the private notes". A session that cannot reach that repository writes nothing personal here and tells the owner what it left out.
- Screenshots and test data use made-up content, as the existing ones do.
- Write "the owner", not his name.

## Where things are written down

- Plans and decisions: `docs/plans/` (Tasks design, trying Tasks, the local models proposal, the model switch).
- Deploying to Fane, done on the Mac from the owner's own terminal: `scripts/fane-deploy.sh <commit> --go`, then `scripts/fane-status.sh`. Only pushed commits are deployed.
- Taking a Cadet release: `scripts/fane-upgrade.sh vX.Y.Z`.
- Switching Fane between model providers: `scripts/fane-llm.sh`, described in `docs/plans/fane-llm-switch.md`.
