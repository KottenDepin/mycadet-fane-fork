# Instructions for a session working in this repository

This file is named AGENTS.md because Cadet's `.gitignore` keeps a root `CLAUDE.md` out of git.

This is the owner's fork of Cadet. His assistant, Fane, runs from it. Since January 2027 the fork is Cadet's own code plus a short list of changes, kept as short as possible (below). Tasks, which was built here, left the fork: it is a plugin in the owner's private plugins repository, with its phone app. Its design documents stay in `docs/plans/` as history.

## What the fork changes in Cadet (keep this list exact)

Every entry is a cost at each Cadet release: a new one needs a reason that a plugin, a setting or a skill cannot meet. When Cadet takes one of these over, remove it here.

1. `cacheTtl` on a model profile or call site (`assistant/src/config/schemas/llm.ts`, `assistant/src/providers/retry.ts`, a test in `llm-resolver.test.ts`): the lifetime of Anthropic prompt-cache entries, so that a scheduled run does not pay for a one-hour entry. Used only on Anthropic models.
2. No memory retrospective on a conversation started by a schedule run on demand (`assistant/src/plugins/defaults/memory/memory-retrospective-enqueue.ts` and its test).
3. A skill's input schema is disclosed on one line (`assistant/src/tools/skills/format-input-schema.ts`): fewer tokens each time a skill is loaded.
4. One added test, no code: `credential-executor/src/set-credential-metadata-invariant.test.ts`.
5. The fork's own files: this page, `scripts/fane-*.sh`, `scripts/check-fork.sh`, `scripts/fane-llm/`, `docs/plans/`, `docs/proposals/tasks-plugin-*`.

The web client, the gateway and the CLI are Cadet's, unchanged. `scripts/check-fork.sh` prints the list of changed code files and checks them.

## Branches (owner, 26 December 2026)

- `Fane-Work-tasks` is what is deployed to Fane. A working session never pushes to it: it moves only at a deployment, to the commit that went live.
- `tasks-next` is what is built: work is merged there when its tests pass. Short work branches are cut from it and deleted once merged.
- **Read what came in before merging or pushing** (owner, 30 December 2026). The work is done from several places. Before a merge into `tasks-next` or a push on top of it, fetch and read the commits that arrived since your last look (`git log` and `git diff --stat` from your last known commit to `origin/tasks-next`): who, when, which files. Where one touches the files you change, or a rule of this page, read the change itself. Say in your report what came in. Never pull and push over commits you have not read.
- `main` follows Cadet and is not worked on.

## This repository is public

Owner's decision, 25 December 2026: the fork stays public. So:

- **Nothing personal or secret is committed here**, in code, documents, screenshots or commit messages: no person's name, no household fact, no real address, login, task, mail or calendar name, no key or password, no Tailscale name.
- **Where it goes instead:** the owner's private plugins repository, `KottenDepin/fane-plugins` (https://github.com/KottenDepin/fane-plugins), in the file `docs/FORK-PRIVATE-NOTES.md`, filed under the document it belongs to. That file is written on that repository's branch `next` (its `main` is what is deployed there and receives the file at the next deployment). The document here then says "see the private notes". A session that cannot reach that repository writes nothing personal here and tells the owner what it left out.
- Screenshots and test data use made-up content, as the existing ones do.
- Write "the owner", not his name.

## Where things are written down

- Plans and decisions: `docs/plans/` (the local models proposal, the model switch; the Tasks documents are history).
- Deploying to Fane, done on the Mac from the owner's own terminal, when the owner says so: `scripts/fane-deploy.sh <commit of tasks-next> --go`, then `scripts/fane-status.sh`, then `git push origin <that commit>:Fane-Work-tasks` so that `Fane-Work-tasks` names what is live. Only pushed commits are deployed.
- Taking a Cadet release: `scripts/fane-upgrade.sh vX.Y.Z`.
- Switching Fane between model providers: `scripts/fane-llm.sh`, described in `docs/plans/fane-llm-switch.md`.
