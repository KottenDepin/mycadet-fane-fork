# Fane Tasks phone

A phone-first Tasks app for Fane, used over Tailscale, that keeps working
offline. Fane's own web app stays the place for chat and for the full Tasks
screens (outline, calendars, board editing); this one is for the phone: Today,
Next 7 days, Inbox, Someday, Boards (one board at a time, ‹ › or a menu to
change; inside a column ASAP, NEXT, NORM, then no priority; press and hold a
card to drag it within or across bands and columns), quick add, ticking, and a task card that edits dates,
priority, duration, project and notes.

It lives outside Cadet's code on purpose: no Cadet file is changed, it is not
a workspace of the repo (no `bun.lock` change), and it has no dependencies.

## How it works

```
iPhone ──Tailscale──▶ https://<mac>.ts.net:8443 ──▶ server.ts (127.0.0.1:7850)
                                                      │  own paired-device credential
                                                      ▼
                                       Fane gateway :7830  /v1/assistants/Fane-Cadet/todo/*
```

- **server.ts** serves `web/` and forwards only the calls the app makes
  (views, projects, boards, priority levels, read/update a task, create, and
  the batch ops complete/reopen/update/move, a move limited to a board column,
  and board drops: column, priority and position only). Everything else is refused before Fane.
- It only listens on 127.0.0.1, and only answers a request whose
  `Tailscale-User-Login` (added by `tailscale serve`) is in `allowedLogins`.
- It only answers a request addressed to 127.0.0.1, localhost or a name in
  `allowedHosts` (the Mac's tailnet name), so a web page that points its own
  name at 127.0.0.1 is refused. Its pages carry a Content-Security-Policy:
  scripts from, and calls to, this server only.
- It uses its own pairing with Fane (device `fane-tasks-phone-server`). The
  credential is refreshed before it expires and rewritten atomically, mode 0600.
- A create carries an `Idempotency-Key`; the server remembers the answer for 7
  days, so a create replayed from the phone's queue makes one task. A replayed
  tick is harmless (completing a done task does nothing in the Tasks plugin).
- **web/** is plain HTML/CSS/JS. The last views from Fane are kept in
  IndexedDB and shown at once; changes go into an outbox sent in order when Fane
  answers. The service worker keeps the app's own files only. It polls every
  30 s while open, and syncs on opening and on reconnecting.
- Look: the budget app's palette (paper, ink green, coral, gold), Georgia
  headings, ruled paper background.

## Setup (done once)

State lives in `~/.local/share/fane-tasks-phone/` (mode 700):

1. `config.json`:
   `{"allowedLogins":["<your tailscale login>"],"allowedHosts":["<this mac>.<tailnet>.ts.net"],"assistantId":"Fane-Cadet","gateway":"http://127.0.0.1:7830","port":7850}`
2. `credential.json`: a device-bound pairing, minted from the assistant's
   `gateway-security/` folder:
   ```sh
   R=~/.local/share/cadet/assistants/Fane-Cadet
   cd $R/gateway-security && umask 077 && \
   CADET_WORKSPACE_DIR=$R/workspace GATEWAY_SECURITY_DIR=$R/gateway-security PATH=$R/bin:$PATH \
     gateway pairing mint --platform cli --device-id fane-tasks-phone-server \
       --client-reported-name "Fane Tasks phone" | tail -1 > ~/.local/share/fane-tasks-phone/credential.json
   ```
3. `./install.sh`: launchd job `com.fane.tasks-phone` (log in
   `~/Library/Logs/fane-tasks-phone.log`) and `tailscale serve --https=8443`.
   `./install.sh remove` undoes both. Running it from another checkout moves
   the job there.

Writes are refused unless they carry a JSON body and come from the app's own
page (`Sec-Fetch-Site`), so another site open on the phone cannot post here.

To retire it: `./install.sh remove`, then delete the state folder. Cadet has no
command to revoke a device credential; the gateway's record simply expires
(refresh token ~90 days after its last use).

On the iPhone: open `https://<mac>.ts.net:8443` in Safari → Share → Add to
Home Screen.

## Develop and test

```sh
bun test fane-tasks-phone/server.test.ts     # server: access, allowlist, idempotency, refresh
bun fane-tasks-phone/dev/preview.ts          # http://127.0.0.1:7898 with invented tasks
PW=node_modules/.bun/playwright@1.65.0/node_modules/playwright/index.js \
  bun fane-tasks-phone/dev/phone-checks.mjs /tmp/shots   # 46 phone-size checks, incl. touch drags against the preview
```

The preview runs the real server in front of `dev/fake-gateway.ts` (never
Fane). `/__down` and `/__up` switch the fake off and on to try offline mode,
`/__reset` restores the invented tasks.
