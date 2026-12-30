# Instructions for a session working in this repository

This file is named AGENTS.md because Cadet's `.gitignore` keeps a root `CLAUDE.md` out of git.

This is the owner's fork of Cadet. His assistant, Fane, runs from it. The fork adds the Tasks plugin (`assistant/src/plugins/defaults/tasks/`), the Tasks phone app (`fane-tasks-phone/`), the Tasks screens of the web app, and the `scripts/fane-*.sh` scripts. Everything else is Cadet's own code.

## Branches (owner, 26 December 2026)

- `Fane-Work-tasks` is what is deployed to Fane. A working session never pushes to it: it moves only at a deployment, to the commit that went live.
- `tasks-next` is what is built: work is merged there when its tests pass. Short work branches are cut from it and deleted once merged.
- **Read what came in before merging or pushing** (owner, 30 December 2026). The work is done from several places. Before a merge into `tasks-next` or a push on top of it, fetch and read the commits that arrived since your last look (`git log` and `git diff --stat` from your last known commit to `origin/tasks-next`): who, when, which files. Where one touches the files you change, or a rule of this page, read the change itself. Say in your report what came in. Never pull and push over commits you have not read.
- `main` follows Cadet and is not worked on.
- Tasks is to move to the owner's private plugins repository as a plugin, without the Tasks screens of Cadet's own client; the plan is kept there. Until then Tasks is maintained here.

## This repository is public

Owner's decision, 25 December 2026: the fork stays public. So:

- **Nothing personal or secret is committed here**, in code, documents, screenshots or commit messages: no person's name, no household fact, no real address, login, task, mail or calendar name, no key or password, no Tailscale name.
- **Where it goes instead:** the owner's private plugins repository, `KottenDepin/fane-plugins` (https://github.com/KottenDepin/fane-plugins), in the file `docs/FORK-PRIVATE-NOTES.md`, filed under the document it belongs to. That file is written on that repository's branch `next` (its `main` is what is deployed there and receives the file at the next deployment). The document here then says "see the private notes". A session that cannot reach that repository writes nothing personal here and tells the owner what it left out.
- Screenshots and test data use made-up content, as the existing ones do.
- Write "the owner", not his name.

## Working on Tasks and on the phone app

What they are: the Tasks plugin (`assistant/src/plugins/defaults/tasks/`) is the task store, its routes and the tools the assistant uses in chat. The phone app (`fane-tasks-phone/`) is a separate web app for the phone, used over Tailscale, that keeps working offline.

Design:

- **One store, no sync** with another task app. The assistant and the screens read and write the same store through the same routes.
- **Tools for the assistant stay few and short.** Every definition and the Tasks skill are paid for in each conversation that loads them: a new need of a screen is a route, not a tool field.
- **Other plugins read what Tasks records.** The owner's mail plugins read task links and the event log (`todo_task_links`, `todo_events`). A change to those tables, or to what an event carries, is said in the design document and to the private repository's sessions before it is merged.
- **The phone app is the phone's screen.** It works offline from a copy kept on the phone, sends changes when the connection returns, and asks the gateway for nothing it does not list in `server.ts`. A new field sent to the gateway is added to that list, with a test.
- **The owner sees before it happens and can put it back**: a confirmation for what cannot be undone, an Undo for the rest.
- Screens use made-up tasks in tests, screenshots and examples.

Before merging into `tasks-next`:

1. Tests: `bun test src/plugins/defaults/tasks/src/` in `assistant/`, and `bun test` in `fane-tasks-phone/`.
2. **Versions.** The phone app has two numbers that must change together with every change to its files: `APP_VERSION` in `web/app.js` (shown in the app) and the cache name in `web/sw.js` (what makes a phone drop the old files). A test fails when they differ. The Tasks plugin's `version` in its `package.json` is raised when its routes, tools or stored data change.
3. The change is written in `docs/plans/task-plugin-design.md`, dated, with what was not done.
4. What must be deployed, and what to check after, is asked in the private repository's `docs/AUDIT-CHECKS.md`.

## Where things are written down

- Plans and decisions: `docs/plans/` (Tasks design, trying Tasks, the local models proposal, the model switch).
- Deploying to Fane, done on the Mac from the owner's own terminal, when the owner says so: `scripts/fane-deploy.sh <commit of tasks-next> --go`, then `scripts/fane-status.sh`, then `git push origin <that commit>:Fane-Work-tasks` so that `Fane-Work-tasks` names what is live. Only pushed commits are deployed.
- Taking a Cadet release: `scripts/fane-upgrade.sh vX.Y.Z`.
- Switching Fane between model providers: `scripts/fane-llm.sh`, described in `docs/plans/fane-llm-switch.md`.
