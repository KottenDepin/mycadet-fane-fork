/**
 * Phone-size browser checks (390x844, touch) against dev/preview.ts, which
 * must be running on 7898. Writes screenshots to the folder given.
 *
 *   bun fane-tasks-phone/dev/preview.ts &
 *   PW=<repo>/node_modules/.bun/playwright@1.65.0/node_modules/playwright/index.js \
 *     bun fane-tasks-phone/dev/phone-checks.mjs /tmp/shots
 */
const { chromium, devices } = await import(process.env.PW);
const out = process.argv[2];
const base = "http://127.0.0.1:7898";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(String(e)));
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const results = [];
const check = (name, ok) => results.push(`${ok ? "PASS" : "FAIL"} ${name}`);
const overflow = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const tasks = () => p.evaluate(() => fetch("/__tasks").then((r) => r.json()));
const settle = (ms = 2600) => p.waitForTimeout(ms);

await p.request.get(base + "/__reset");
await p.goto(base + "/");
await p.waitForSelector(".task");
check("every row has a tick circle", await p.evaluate(() => [...document.querySelectorAll(".check .ring")].every((r) => getComputedStyle(r).borderTopColor !== "rgba(0, 0, 0, 0)" && parseFloat(getComputedStyle(r).borderTopWidth) > 0)));
await settle(600);
await p.screenshot({ path: `${out}/1-today.png` });
check("today shows overdue, today and waiting cards", (await p.locator(".card").count()) === 3);
check("a waiting task sits in its own Waiting card, not counted as to do", await p.evaluate(() => {
  const waiting = [...document.querySelectorAll(".card")].find((c) => c.querySelector(".card-header")?.textContent.startsWith("Waiting"));
  return !!waiting && !!waiting.querySelector('[data-id="t_call"]') && /1 waiting/.test(document.body.textContent);
}));
check("the Today badge leaves waiting tasks out", await p.evaluate(() => {
  const todo = parseInt(document.querySelector(".page-subtitle")?.textContent ?? "", 10);
  const badge = parseInt(document.querySelector("[data-view=today] .n")?.textContent ?? "", 10);
  return Number.isFinite(badge) && badge === todo;
}));
check("no sideways scroll (today)", (await overflow()) <= 0);

for (const [i, v] of ["upcoming", "inbox", "someday"].entries()) {
  await p.tap(`[data-view=${v}]`);
  await settle(300);
  await p.screenshot({ path: `${out}/${i + 2}-${v}.png`, fullPage: v === "upcoming" });
  check(`no sideways scroll (${v})`, (await overflow()) <= 0);
}
check("inbox nav count 2", (await p.locator("[data-view=inbox] .n").textContent()) === "2");

// Tick on Today, then let it sync.
await p.tap("[data-view=today]");
await settle(300);
await p.tap('.check[data-id="t_shoes"]');
await settle(200);
check("ticked row shows done", await p.locator('.task[data-id="t_shoes"].done').count() === 1);
await p.screenshot({ path: `${out}/5-ticked.png` });
await settle(5500);
check("tick reached Fane", (await tasks()).find((t) => t.id === "t_shoes").status === "done");
check("ticked row gone after sync", (await p.locator('.task[data-id="t_shoes"]').count()) === 0);

// Undo before the tick is sent: nothing reaches Fane.
await p.tap('.check[data-id="t_late"]');
await settle(1000);
await p.tap("#toast [data-action=undo]");
await settle(5500);
check("undo before sending: Fane never saw the tick", (await tasks()).find((t) => t.id === "t_late").status === "todo");

// Undo after a manual sync already sent it: the task is reopened in Fane.
await p.tap('.check[data-id="t_deck"]');
await p.tap(".sync");
await settle(1500);
check("manual sync sent the tick", (await tasks()).find((t) => t.id === "t_deck").status === "done");
await p.tap("#toast [data-action=undo]");
await settle(1500);
check("undo after sending reopens in Fane", (await tasks()).find((t) => t.id === "t_deck").status === "todo");
check("reopened task back in the list", (await p.locator('.task[data-id="t_deck"]:not(.done)').count()) === 1);

// Quick add.
await p.tap("#fab");
await p.fill("#qa-title", "Appeler le plombier");
await p.tap('[data-prio="next"]');
await p.screenshot({ path: `${out}/6-quick-add.png` });
await p.tap("#qa button[type=submit]");
await settle(1500);
check("quick add reached Fane", (await tasks()).some((t) => t.title === "Appeler le plombier" && t.priorityLevelId === "pl_next"));
check("quick add shows on Today", (await p.getByText("Appeler le plombier").count()) === 1);

// Task card edit.
await p.tap('.task-body[data-id="t_deck"]');
await p.waitForSelector("#t-title");
await settle(500);
await p.screenshot({ path: `${out}/7-card.png` });
check("card shows subtasks", (await p.locator(".subtasks .task").count()) === 2);
await p.fill("#t-notes", "Chiffres T4 dans le dossier partagé");
await p.tap(".actions [data-action=close-sheet]");
await settle(1500);
check("card edit reached Fane", (await tasks()).find((t) => t.id === "t_deck").notes === "Chiffres T4 dans le dossier partagé");

// Boards: all projects, then one project, a column move and a duration.
await p.tap("[data-view=boards]");
await p.waitForSelector(".board-col");
await settle(400);
await p.screenshot({ path: `${out}/10-boards.png` });
check("board shows 4 columns", (await p.locator(".board-col").count()) === 4);
check("no sideways page scroll (boards)", (await overflow()) <= 0);
check("board header shows position", (await p.locator(".board-head .eyebrow").textContent()).includes("of 4"));
await p.tap('[data-action=board-step][data-step="1"]');
await settle(800);
check("next arrow cycles to the first project", (await p.locator(".page-title").textContent()) === "Maison");
await p.tap('[data-action=board-step][data-step="-1"]');
await settle(600);
check("previous arrow comes back", (await p.locator(".page-title").textContent()) === "All projects");
await p.tap(".board-title");
await p.waitForSelector(".board-menu");
await p.screenshot({ path: `${out}/10b-board-menu.png` });
await p.tap('.board-menu [data-project="prj_work"]');
await settle(800);
check("menu closes after choosing", await p.locator("#sheet").isHidden());
check("project board shows its tasks", (await p.locator(".page-title").textContent()) === "Dossier client" && (await p.getByText("Rappeler le fournisseur").count()) === 1);
await p.tap('.task-body[data-id="t_call"]');
await p.waitForSelector("#t-status");
check("a status board's card has a Status row and no repeated Column row", (await p.locator("#t-col").count()) === 0);
await p.tap('#t-status [data-status="in_progress"]');
await p.tap('#t-dur [data-min="60"]');
await p.screenshot({ path: `${out}/11-card-board.png` });
await p.tap(".actions [data-action=close-sheet]");
await settle(300);
check("moved card shows in Doing at once", (await p.locator('.board-col[aria-label="Doing"] .task[data-id="t_call"]').count()) === 1);
await settle(1500);
const call = (await tasks()).find((t) => t.id === "t_call");
check("column move and duration reached Fane", call.status === "in_progress" && call.estimateMinutes === 60);
await p.tap('.task-body[data-id="t_call"]');
await p.waitForSelector("#t-dur");
await p.fill("#t-dur input", "45");
await p.tap(".actions [data-action=close-sheet]");
await settle(1500);
check("custom duration reached Fane", (await tasks()).find((t) => t.id === "t_call").estimateMinutes === 45);
await p.tap("#fab");
await p.fill("#qa-title", "Relire le contrat");
await p.tap('#qa-dur [data-min="30"]');
check("quick add on a board picks its project", (await p.inputValue("#qa-project")) === "prj_work");
await p.tap("#qa button[type=submit]");
await settle(1500);
check("quick add with duration reached Fane", (await tasks()).some((t) => t.title === "Relire le contrat" && t.estimateMinutes === 30 && t.projectId === "prj_work"));
check("new task appears on the board", (await p.getByText("Relire le contrat").count()) === 1);
await p.tap('[data-action=board-window][data-window="unplanned"]');
await settle(800);
check("No date filter hides dated tasks", (await p.getByText("Rappeler le fournisseur").count()) === 0);
await p.tap('[data-action=board-window][data-window=""]');
await settle(800);
// The same board by priority: one column per level, status bands inside.
await p.tap('[data-action=board-group][data-group="priority"]');
await p.waitForSelector(".board-col[data-prio]");
await p.screenshot({ path: `${out}/11b-board-priority.png` });
check("priority board shows a column per level, one for none, then Done", (await p.locator(".board-col[data-prio]").count()) === 4 && (await p.locator(".board-col").last().getAttribute("aria-label")) === "Done");
check("priority board: a status sticker on every open card, no bands", (await p.locator(".board-col[data-prio] .band").count()) === 0 && (await p.locator(".board-col[data-prio] .task").count()) === (await p.locator(".board-col[data-prio] .task .sticker").count()));
check("the card moved to Doing wears a Doing sticker", (await p.locator('.board-col[data-prio] .task[data-id="t_call"] .sticker').textContent()) === "Doing");
check("no sideways page scroll (priority board)", (await overflow()) <= 0);
const statusCards = await p.locator(".board-col .task:not(.done)").count();
check("priority board has open tasks", statusCards > 0);
await p.reload();
await p.waitForSelector(".board-col[data-prio]");
check("priority grouping is remembered", (await p.locator('[data-group="priority"]').getAttribute("aria-pressed")) === "true");
await p.tap('[data-action=board-group][data-group="status"]');
await p.waitForSelector('.board-col[data-col]');
check("back to status columns", (await p.locator(".board-col[data-prio]").count()) === 0);
await p.tap("[data-view=today]");
await settle(300);

// Drag and drop on a board, with real touch events.
await p.request.get(base + "/__reset");
await p.tap("[data-view=boards]");
await p.tap(".sync");
await settle(800);
await p.tap(".board-title");
await p.waitForSelector(".board-menu");
await p.tap('.board-menu [data-project="prj_home"]');
await settle(900);
const cdp = await ctx.newCDPSession(p);
const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
const centre = async (sel) => { const b = await p.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, top: b.y, h: b.height }; };
async function drag(from, path, { hold = 450, shotAt = null } = {}) {
  await touch("touchStart", from.x, from.y);
  await p.waitForTimeout(hold);
  let last = from;
  for (let pt of path) {
    if (typeof pt === "function") pt = await pt();
    for (let i = 1; i <= 8; i++) {
      await touch("touchMove", last.x + ((pt.x - last.x) * i) / 8, last.y + ((pt.y - last.y) * i) / 8);
      await p.waitForTimeout(16);
    }
    if (pt.wait) await p.waitForTimeout(pt.wait);
    last = pt;
  }
  if (shotAt) await p.screenshot({ path: shotAt });
  await touch("touchEnd");
  await settle(1300);
}
const todoOrder = () => p.$$eval('.board-col[data-col="todo"] ul.tasks .task', (els) => els.map((e) => e.dataset.id));
const fane = async () => (await (await p.request.get(base + "/api/projects/prj_home/board")).json()).columns;
const faneOrder = async (col) => (await fane()).find((c) => c.key === col).items.map((i) => `${i.task.id}:${i.priority?.key ?? "-"}`);
check("bands put ASAP first, then NEXT, then no priority", JSON.stringify(await todoOrder()) === JSON.stringify(["t_late", "t_renew", "t_shoes", "t_run", "t_invoice"]));
await p.screenshot({ path: `${out}/12-bands.png` });

let a = await centre('.task[data-id="t_invoice"] .task-body');
await drag(a, [async () => ({ x: a.x, y: (await centre('.task[data-id="t_late"] .task-body')).top + 8 })], { shotAt: `${out}/13-dragging.png` });
check("drop on ASAP sets the priority and the place", JSON.stringify(await todoOrder()) === JSON.stringify(["t_invoice", "t_late", "t_renew", "t_shoes", "t_run"]));
check("Fane has it: ASAP, first", (await faneOrder("todo"))[0] === "t_invoice:asap");

a = await centre('.task[data-id="t_renew"] .task-body');
await drag(a, [async () => ({ x: a.x, y: (await centre('.task[data-id="t_invoice"] .task-body')).top + 6 })]);
check("reorder inside a band", JSON.stringify((await todoOrder()).slice(0, 3)) === JSON.stringify(["t_renew", "t_invoice", "t_late"]));
const order = await faneOrder("todo");
check("Fane has the new order, priorities kept", order.indexOf("t_renew:asap") < order.indexOf("t_invoice:asap") && order.includes("t_late:asap"));

a = await centre('.task[data-id="t_shoes"] .task-body');
await drag(a, [
  { x: 384, y: a.y },
  async () => {
    for (let i = 0; i < 100; i++) {
      if ((await p.locator('.board-col[data-col="in_progress"]').boundingBox()).x < 140) break;
      await p.waitForTimeout(20);
    }
    return { x: 200, y: a.y - 40, wait: 200 };
  },
]);
const shoes = (await fane()).find((c) => c.key === "in_progress").items.find((i) => i.task.id === "t_shoes");
check("drag to the edge moves to the next column, priority kept", !!shoes && shoes.priority?.key === "next");

// By priority: cards of every status share one list, ordered by hand.
await p.tap('[data-action=board-group][data-group="priority"]');
await p.waitForSelector(".board-col[data-prio]");
await p.locator(".board").evaluate((el) => (el.scrollLeft = 0));
await settle(400);
const asapOrder = () => p.$$eval('.board-col[data-prio="asap"] .task', (els) => els.map((e) => e.dataset.id));
const before = await asapOrder();
a = await centre(`.task[data-id="${before.at(-1)}"] .task-body`);
await drag(a, [async () => ({ x: a.x, y: (await centre(`.task[data-id="${before[0]}"] .task-body`)).top + 6 })]);
check("priority board: a card reorders inside its level", JSON.stringify(await asapOrder()) === JSON.stringify([before.at(-1), ...before.slice(0, -1)]));
await settle(1500);
const all = (await fane()).flatMap((c) => c.items).sort((x, y) => (x.task.boardSortKey < y.task.boardSortKey ? -1 : 1));
const moved = all.find((i) => i.task.id === before.at(-1));
check("Fane has the new order, status and priority kept", all.indexOf(moved) < all.findIndex((i) => i.task.id === before[0]) && moved.priority?.key === "asap" && moved.task.status === "todo");
check("order still shown after the sync", JSON.stringify(await asapOrder()) === JSON.stringify([before.at(-1), ...before.slice(0, -1)]));
await p.tap('[data-action=board-group][data-group="status"]');
await p.waitForSelector(".board-col[data-col]");

await p.locator(".board").evaluate((el) => (el.scrollLeft = 0));
a = await centre('.task[data-id="t_run"] .task-body');
await touch("touchStart", a.x, a.y);
for (let i = 1; i <= 6; i++) { await touch("touchMove", a.x - i * 15, a.y); await p.waitForTimeout(16); }
await touch("touchEnd");
await settle(600);
check("a quick swipe does not lift a card", (await p.locator(".ghost").count()) === 0 && (await p.locator(".sync").textContent()).includes("Up to date"));
await p.locator(".board").evaluate((el) => (el.scrollLeft = 0));
await settle(300);
await p.tap('.task-body[data-id="t_run"]');
check("a tap still opens the card", await p.waitForSelector("#t-title", { timeout: 3000 }).then(() => true, () => false));
await p.tap(".actions [data-action=close-sheet]");
await settle(300);
await p.tap("[data-view=today]");
await settle(300);

// Notes: addresses are tappable, the text box only shows on "Edit".
await p.tap('.task-body[data-id="t_shoes"]');
await p.waitForSelector("#t-notes-view a", { timeout: 3000 });
const noteLinks = await p.locator("#t-notes-view a").evaluateAll((as) => as.map((a) => [a.getAttribute("href"), a.textContent, a.target, a.rel]));
check("addresses in notes are links that open outside the app",
  noteLinks.length === 2 &&
  noteLinks[0][0] === "https://cordonnier.example.com/horaires-et-tarifs/atelier-centre-ville" && noteLinks[0][1].startsWith("cordonnier.example.com/") && noteLinks[0][1].length < 60 &&
  noteLinks[1][0] === "https://example.com/devis?id=42" && noteLinks[1][1] === "le devis" &&
  noteLinks.every((l) => l[2] === "_blank" && l[3].includes("noopener")));
check("other markup in notes stays text", (await p.locator("#t-notes-view b").count()) === 0 && (await p.locator("#t-notes-view").textContent()).includes("<b>pas du html</b>"));
check("notes open in reading mode", await p.locator("#t-notes").isHidden());
await p.waitForSelector("#t-links a", { timeout: 3000 });
const chips = await p.locator("#t-links a").evaluateAll((as) => as.map((a) => [a.getAttribute("href"), a.textContent.trim()]));
check("the task's links are buttons; a Gmail-only link and an unsafe address are left out",
  chips.length === 2 && chips[0][0] === "https://example.com/booking" && chips[0][1] === "Booking page" &&
  chips[1][0] === "message://%3Cabc.123%40mail.example%3E" && chips[1][1] === "Open in Mail");
await p.tap("#t-notes-edit");
check("Edit shows the text box with the raw note", (await p.locator("#t-notes").isVisible()) && (await p.locator("#t-notes").inputValue()).includes("[le devis](https://example.com/devis?id=42)"));
await p.locator("#t-notes").fill("Nouveau: https://example.org/x");
await p.locator("#t-title").focus();
await settle(200);
check("leaving the text box shows the new note with its link", (await p.locator("#t-notes").isHidden()) && (await p.locator("#t-notes-view a").getAttribute("href")) === "https://example.org/x");
await p.tap(".actions [data-action=close-sheet]");
await settle(500);
await p.tap('.task-body[data-id="t_shoes"]');
await p.waitForSelector("#t-notes-view a", { timeout: 3000 });
check("the edited note was saved", (await p.locator("#t-notes-view").textContent()).startsWith("Nouveau:"));

// A long note with the keyboard up (the visible screen shrinks to ~500 px):
// typing at the end keeps the end of the note above the keyboard.
await p.tap("#t-notes-edit");
await p.locator("#t-notes").fill(Array.from({ length: 40 }, (_, i) => `Ligne ${i + 1}`).join("\n"));
await p.setViewportSize({ width: 390, height: 500 });
await settle(300);
await p.locator("#t-notes").press("End");
await p.locator("#t-notes").press("Control+End");
await p.keyboard.type(" fin");
await settle(300);
const fit = await p.evaluate(() => {
  const vh = window.visualViewport.height;
  const box = document.querySelector("#t-notes").getBoundingClientRect();
  const sheet = document.querySelector(".sheet").getBoundingClientRect();
  return { vh, boxBottom: box.bottom, sheetBottom: sheet.bottom, boxScrolls: document.querySelector("#t-notes").scrollHeight > document.querySelector("#t-notes").clientHeight + 4 };
});
await p.screenshot({ path: `${out}/notes-keyboard.png` });
check("with the keyboard up the sheet ends above it", fit.sheetBottom <= fit.vh + 1);
check("typing at the end of a long note keeps the end in view", fit.boxBottom <= fit.sheetBottom + 1);
check("the notes box grows instead of scrolling inside the sheet", !fit.boxScrolls);
await p.setViewportSize({ width: 390, height: 844 });
await settle(200);
await p.tap(".actions [data-action=close-sheet]");
await settle(300);

// Status: every open row says it, To do included; the card always has a
// Status row, wherever it was opened from.
await p.tap("[data-view=today]");
await settle(300);
const statusRows = await p.evaluate(() =>
  [...document.querySelectorAll(".task:not(.done)")].map((li) => li.querySelector(".status")?.textContent.trim() ?? null),
);
check("every open row shows its status", statusRows.length > 0 && statusRows.every((s) => s === "To do" || s === "Doing" || s === "Waiting"));
check("a To do task shows To do", statusRows.includes("To do"));
const todoId = await p.evaluate(() =>
  [...document.querySelectorAll(".task:not(.done)")].find((li) => li.querySelector(".status")?.textContent.trim() === "To do")?.dataset.id,
);
await p.tap(`.task-body[data-id="${todoId}"]`);
await p.waitForSelector("#t-status", { timeout: 3000 }).catch(() => {});
check("the card shows its number next to the project", /^#\d+$/.test((await p.locator(".sheet-head .card-no").textContent().catch(() => "")) ?? ""));
check("the card opened from Today has a Status row showing To do", (await p.locator("#t-status [aria-pressed=true]").textContent().catch(() => "")) === "To do");
await p.tap('#t-status [data-status="in_progress"]');
await p.tap(".actions [data-action=close-sheet]");
await settle(5500);
check("a status change reaches Fane", (await tasks()).find((t) => t.id === todoId).status === "in_progress");
check("the row then shows Doing", (await p.locator(`.task[data-id="${todoId}"] .status`).textContent()).trim() === "Doing");
await p.screenshot({ path: `${out}/status-rows.png` });

// Offline: Fane down, then the phone itself offline with a reload.
console.log(results.join("\n")); results.length = 0;
// Cancel ("not doing it") from the task sheet, and its undo.
await p.tap("[data-view=someday]");
await settle(400);
await p.tap('.task-body[data-id="t_piano"]');
await p.waitForSelector("#t-cancel");
await p.screenshot({ path: `${out}/7b-cancel-button.png` });
check("no sideways scroll (sheet with cancel)", (await overflow()) <= 0);
await p.tap("#t-cancel");
await settle(6500);
check("cancel reaches Fane as cancelled", (await tasks()).find((x) => x.id === "t_piano").status === "cancelled");
check("cancelled task leaves the list", (await p.locator('.task[data-id="t_piano"]:not(.done)').count()) === 0);
await p.tap('.task-body[data-id="t_shelf"]');
await p.tap("#t-cancel");
await p.tap("[data-action=undo]");
await settle(6500);
check("undo keeps the task open", (await tasks()).find((x) => x.id === "t_shelf").status === "todo");
await p.tap("[data-view=today]");
await settle(400);
await p.request.get(base + "/__down");
await p.tap(".sync");
await p.waitForSelector(".task");
await settle(1200);
check("banner when Fane is down", await p.waitForSelector("#banner:not([hidden])", { timeout: 6000 }).then(() => true, () => false));
await p.tap('.check[data-id="t_renew"]');
await p.tap("#fab");
await p.fill("#qa-title", "Acheter des ampoules");
await p.tap("#qa button[type=submit]");
await settle(2500);
await p.screenshot({ path: `${out}/8-offline.png` });
check("2 changes waiting", (await p.locator(".sync").textContent()).includes("2 waiting"));
await ctx.setOffline(true);
await p.reload();
await p.waitForSelector(".task", { timeout: 8000 }).catch(() => {});
await settle(800);
check("opens offline from saved copy", (await p.locator(".task").count()) > 2);
check("waiting add still shown offline", (await p.getByText("Acheter des ampoules").count()) === 1);
await p.screenshot({ path: `${out}/9-offline-reload.png` });
await ctx.setOffline(false);
await p.request.get(base + "/__up");
await p.tap(".sync");
await settle(3500);
const t = await tasks();
check("waiting changes sent once back", t.find((x) => x.id === "t_renew").status === "done" && t.filter((x) => x.title === "Acheter des ampoules").length === 1);
check("nothing waiting after", (await p.locator(".sync").textContent()).includes("Up to date"));

// Outline and its search: opened from the top bar, not a tab.
await p.goto(base + "/#/today");
await p.waitForSelector(".task");
check("the bottom nav still has five tabs", (await p.locator(".nav-btn").count()) === 5);
await p.tap(".top [data-action=outline]");
await settle(300);
await p.screenshot({ path: `${out}/20-outline.png` });
check("the top bar's search button opens the outline at #/outline", (await p.evaluate(() => location.hash)) === "#/outline" && (await p.locator("#outline-results .card").count()) >= 3);
check("the search field has the caret when opened from the top bar", (await p.evaluate(() => document.activeElement?.id)) === "outline-q");
check("no tab is current on the outline, the top button is", (await p.locator('.nav-btn[aria-current="page"]').count()) === 0 && (await p.locator('.top-btn[aria-current="page"]').count()) === 1);
check("a sub-task sits under its parent, stepped in", await p.evaluate(() => {
  const child = document.querySelector('#outline-results .task[data-id="t_kitchen_sample"]');
  const parent = document.querySelector('#outline-results .task[data-id="t_kitchen_tiles"]');
  return !!child && !!parent && !!(parent.compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING) &&
    child.querySelector(".check").getBoundingClientRect().left > parent.querySelector(".check").getBoundingClientRect().left;
}));
check("outline rows show the card number", /^#\d+$/.test((await p.locator('#outline-results .task[data-id="t_hedge"] .row-no').textContent().catch(() => "")) ?? ""));
check("a task with open sub-tasks cannot be ticked in the outline", await p.locator('#outline-results .check[data-id="t_kitchen"]').isDisabled());
check("no sideways scroll (outline)", (await overflow()) <= 0);
await p.keyboard.type("ECHANTILLON");
await settle(150);
await p.screenshot({ path: `${out}/21-outline-search.png` });
check("the search filters as typed, without accents or capitals, and shows the parents as context", await p.evaluate(() => {
  const rows = [...document.querySelectorAll("#outline-results .task")];
  return rows.map((r) => r.dataset.id).join() === "t_kitchen,t_kitchen_tiles,t_kitchen_sample" &&
    rows.slice(0, 2).every((r) => r.classList.contains("context")) && !rows[2].classList.contains("context") &&
    document.querySelectorAll("#outline-results .card").length === 1;
}));
check("the search field keeps the caret while it filters", (await p.evaluate(() => document.activeElement?.id)) === "outline-q");
await p.fill("#outline-q", "plombier facture");
await settle(150);
check("several words must all match", (await p.locator("#outline-results .task:not(.context)").count()) === 1 && (await p.locator('#outline-results .task[data-id="t_kitchen_bill"]').count()) === 1);
const billNo = (await tasks()).find((x) => x.id === "t_kitchen_bill").number;
await p.fill("#outline-q", `#${billNo}`);
await settle(150);
check("a card number finds that card first", await p.evaluate((n) => {
  const first = document.querySelector("#outline-results .card");
  return !!first?.querySelector(".card-header")?.textContent.startsWith(`Card #${n}`) && first.querySelectorAll(".task").length === 1 && !!first.querySelector('[data-id="t_kitchen_bill"]');
}, billNo));
await p.tap('#outline-results .task-body[data-id="t_kitchen_bill"]');
await p.waitForSelector(".sheet");
check("a card opens from the outline with its number", (await p.locator(".sheet-head .card-no").textContent().catch(() => "")) === `#${billNo}`);
await p.tap(".actions [data-action=close-sheet]");
await settle(300);
check("the search is kept when the card closes", (await p.inputValue("#outline-q")) === `#${billNo}` && (await p.locator('#outline-results .task[data-id="t_kitchen_bill"]').count()) === 1);
await p.fill("#outline-q", "zzzz");
await settle(150);
await p.screenshot({ path: `${out}/22-outline-none.png` });
check("nothing found says so", (await p.locator("#outline-results .empty-state").count()) === 1 && (await p.locator("#outline-results .task").count()) === 0);
await p.tap("[data-action=outline-clear]");
await settle(150);
check("the clear button empties the search and brings every card back", (await p.inputValue("#outline-q")) === "" && (await p.locator("#outline-results .card").count()) >= 3 && (await p.locator(".search-clear").isHidden()));
await p.fill("#outline-q", "haie");
await settle(150);
await p.tap('#outline-results .check[data-id="t_hedge"]');
await settle(200);
check("a tick in the outline shows at once", (await p.locator('#outline-results .task[data-id="t_hedge"].done').count()) === 1);
await settle(5500);
check("the tick made in the outline reached Fane", (await tasks()).find((x) => x.id === "t_hedge").status === "done");
check("a sync leaves the search field and its text alone", (await p.inputValue("#outline-q")) === "haie");
// Offline: the saved outline is searched, and a task added offline is found.
await p.request.get(base + "/__down");
await p.reload();
await p.waitForSelector("#outline-q");
await settle(800);
check("reloading #/outline shows the outline from the saved copy", (await p.locator("#outline-results .task").count()) > 5);
await p.tap("#fab");
await p.waitForSelector("#qa-title");
await p.fill("#qa-title", "Changer le filtre");
await p.tap("#qa button[type=submit]");
await settle(400);
await p.fill("#outline-q", "FILTRE");
await settle(150);
await p.screenshot({ path: `${out}/23-outline-offline.png` });
check("offline, the search finds a task added on the phone", (await p.locator("#outline-results .task .pending").count()) === 1);
check("the search bar sits below the offline banner", await p.evaluate(() => {
  window.scrollTo(0, 400);
  const bar = document.querySelector(".outline-search").getBoundingClientRect();
  const banner = document.querySelector("#banner").getBoundingClientRect();
  return banner.height > 0 && bar.top >= banner.bottom - 1;
}));
await p.request.get(base + "/__up");
await p.tap(".back-link");
await settle(300);
check("Back leaves the outline for the tab it was opened from", (await p.evaluate(() => location.hash)) === "#/today" && (await p.locator('[data-view=today][aria-current="page"]').count()) === 1);
console.log(results.join("\n"));
console.log("errors:", errors.length ? errors : "none");
await b.close();
