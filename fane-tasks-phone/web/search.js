// Fane Tasks phone — the Outline's search.
//
// Pure functions (no page, no storage), so they are tested on their own in
// search.test.ts. The outline is Fane's `views/outline`: one group per
// project, its items in tree order, each with a depth (0 = top level).

const LIGATURES = { œ: "oe", æ: "ae", ß: "ss" };

/** Text as it is compared: no accents, no capitals, plain apostrophes. */
export function fold(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[œæß]/g, (c) => LIGATURES[c])
    .replace(/[‘’ʼ]/g, "'");
}

/**
 * The words of a query; every one must match. A word made of digits, with or
 * without "#", is also a card number. A "#" alone (a number being typed) is
 * not a word yet.
 */
export function parseQuery(query) {
  return fold(query)
    .split(/\s+/)
    .filter((w) => w && w !== "#")
    .map((text) => {
      const digits = /^#?(\d{1,9})$/.exec(text)?.[1] ?? null;
      return { text, digits, number: digits === null ? null : Number(digits) };
    });
}

function wordMatches(word, item, title) {
  if (word.digits !== null) return item.task.number === word.number || title.includes(word.digits);
  return title.includes(word.text);
}

/** Whether a card matches every word, on its title or its card number. */
export function matchesQuery(item, words) {
  const title = fold(item.task.title);
  return words.every((w) => wordMatches(w, item, title));
}

/**
 * The outline narrowed to a query.
 *
 * - `groups`: the projects that still hold a card, in their order. A card
 *   that matches below a parent that does not brings its parents along,
 *   marked `context: true`.
 * - `exact`: when the query is one card number, the card with that number
 *   (`{ item, group }`), to show first; it is then left out of its project's
 *   matches, where only the titles holding the digits remain.
 * - `matches`: how many cards match (parents shown for context not counted).
 *
 * An empty query keeps every card and only drops the empty projects.
 */
export function filterOutline(groups, query) {
  const words = parseQuery(query);
  if (!words.length) {
    const kept = groups.filter((g) => g.items.length);
    return { groups: kept, matches: kept.reduce((n, g) => n + g.items.length, 0), exact: null };
  }
  const wanted = words.length === 1 ? words[0].number : null;
  let exact = null;
  let matches = 0;
  const out = [];
  for (const g of groups) {
    const matched = new Set();
    const shown = new Set();
    /** The item's parents, by depth: the last item seen at each level above it. */
    const trail = [];
    g.items.forEach((item, at) => {
      const depth = Math.max(0, item.depth ?? 0);
      trail.length = depth;
      trail[depth] = at;
      if (!matchesQuery(item, words)) return;
      matches += 1;
      if (wanted !== null && !exact && item.task.number === wanted) {
        exact = { item, group: g };
        return;
      }
      matched.add(at);
      for (const parent of trail) if (parent !== undefined) shown.add(parent);
    });
    if (!matched.size) continue;
    out.push({
      ...g,
      matched: matched.size,
      items: g.items.flatMap((item, at) => (shown.has(at) ? [matched.has(at) ? item : { ...item, context: true }] : [])),
    });
  }
  return { groups: out, matches, exact };
}
