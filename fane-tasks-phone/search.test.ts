import { describe, expect, test } from "bun:test";

// @ts-ignore plain JS module of the phone app, no types
import { filterOutline, fold, matchesQuery, parseQuery } from "./web/search.js";

interface Item {
  task: { id: string; number?: number; title: string };
  depth: number;
  context?: boolean;
}
interface Group {
  key: string;
  title: string;
  items: Item[];
  matched?: number;
}

const card = (number: number, title: string, depth = 0): Item => ({ task: { id: `t${number}`, number, title }, depth });

/** Invented cards: two projects with sub-tasks, and one empty project. */
const OUTLINE: Group[] = [
  { key: "inbox", title: "No project", items: [card(101, "Réserver les billets de train")] },
  {
    key: "home",
    title: "Maison",
    items: [
      card(142, "Renouveler l'adhésion"),
      card(150, "Travaux de la cuisine"),
      card(151, "Choisir le carrelage", 1),
      card(152, "Demander un échantillon à l'atelier", 2),
      card(153, "Payer la facture 142 du plombier", 1),
      card(154, "Fixer l'étagère"),
    ],
  },
  { key: "work", title: "Dossier client", items: [card(160, "Préparer la synthèse"), card(161, "Rédiger le plan de l'étude", 1)] },
  { key: "empty", title: "Idées", items: [] },
];

const shape = (r: { groups: Group[] }) => r.groups.map((g) => `${g.title}: ${g.items.map((i) => `${i.context ? "(" : ""}${i.task.number}${i.context ? ")" : ""}`).join(" ")}`);

describe("fold", () => {
  test("drops accents, capitals and ligatures", () => {
    expect(fold("Étagère")).toBe("etagere");
    expect(fold("CŒUR Noël")).toBe("coeur noel");
    expect(fold("l’atelier")).toBe("l'atelier");
    expect(fold(null)).toBe("");
  });
});

describe("parseQuery", () => {
  test("splits into words and reads card numbers", () => {
    expect(parseQuery("  Étagère   salon ")).toEqual([
      { text: "etagere", digits: null, number: null },
      { text: "salon", digits: null, number: null },
    ]);
    expect(parseQuery("#142")).toEqual([{ text: "#142", digits: "142", number: 142 }]);
    expect(parseQuery("142")[0].number).toBe(142);
    expect(parseQuery("v2")[0].number).toBe(null);
  });

  test("an empty query, or a # being typed, has no words", () => {
    expect(parseQuery("")).toEqual([]);
    expect(parseQuery("   ")).toEqual([]);
    expect(parseQuery("#")).toEqual([]);
  });
});

describe("matchesQuery", () => {
  test("matches a title whatever the accents and capitals, on either side", () => {
    expect(matchesQuery(card(1, "Fixer l'étagère"), parseQuery("ETAGERE"))).toBe(true);
    expect(matchesQuery(card(1, "Fixer l'etagere"), parseQuery("étagère"))).toBe(true);
    expect(matchesQuery(card(1, "Fixer l'étagère"), parseQuery("tiroir"))).toBe(false);
  });

  test("a card without a number only matches on its title", () => {
    const pending = { task: { id: "new", title: "Dossier 12" }, depth: 0 };
    expect(matchesQuery(pending, parseQuery("12"))).toBe(true);
    expect(matchesQuery(pending, parseQuery("#13"))).toBe(false);
  });
});

describe("filterOutline", () => {
  test("an empty query keeps every card and hides the empty projects", () => {
    const r = filterOutline(OUTLINE, "  ");
    expect(r.groups.map((g: Group) => g.title)).toEqual(["No project", "Maison", "Dossier client"]);
    expect(r.matches).toBe(9);
    expect(r.exact).toBe(null);
    expect(r.groups[1].items).toEqual(OUTLINE[1]!.items);
  });

  test("keeps the projects that match as headings, in order, and hides the others", () => {
    const r = filterOutline(OUTLINE, "pl");
    expect(shape(r)).toEqual(["Maison: (150) 153", "Dossier client: (160) 161"]);
    expect(r.matches).toBe(2);
    expect(r.groups.map((g: Group) => g.matched)).toEqual([1, 1]);
  });

  test("is accent- and case-insensitive", () => {
    expect(shape(filterOutline(OUTLINE, "ETAGERE"))).toEqual(["Maison: 154"]);
    expect(shape(filterOutline(OUTLINE, "réserver"))).toEqual(["No project: 101"]);
    expect(shape(filterOutline(OUTLINE, "synthese"))).toEqual(["Dossier client: 160"]);
  });

  test("several words must all match, in any order", () => {
    expect(shape(filterOutline(OUTLINE, "plan rediger"))).toEqual(["Dossier client: (160) 161"]);
    expect(filterOutline(OUTLINE, "plan carrelage").groups).toEqual([]);
    expect(filterOutline(OUTLINE, "plan carrelage").matches).toBe(0);
  });

  test("a sub-task that matches shows its parents as context, not its siblings", () => {
    const r = filterOutline(OUTLINE, "echantillon");
    expect(shape(r)).toEqual(["Maison: (150) (151) 152"]);
    expect(r.matches).toBe(1);
    expect(r.groups[0].items.map((i: Item) => i.depth)).toEqual([0, 1, 2]);
  });

  test("a parent that matches is not marked as context", () => {
    expect(shape(filterOutline(OUTLINE, "l'"))).toEqual(["Maison: 142 (150) (151) 152 154", "Dossier client: (160) 161"]);
  });

  test("a card number finds that card first, then the titles holding the digits", () => {
    for (const q of ["142", "#142", " #142 "]) {
      const r = filterOutline(OUTLINE, q);
      expect(r.exact.item.task.number).toBe(142);
      expect(r.exact.group.title).toBe("Maison");
      expect(shape(r)).toEqual(["Maison: (150) 153"]);
      expect(r.matches).toBe(2);
    }
  });

  test("a card number matches the whole number only", () => {
    const r = filterOutline(OUTLINE, "#15");
    expect(r.exact).toBe(null);
    expect(r.groups).toEqual([]);
    expect(r.matches).toBe(0);
  });

  test("a number among other words narrows like any word", () => {
    const r = filterOutline(OUTLINE, "#153 plombier");
    expect(r.exact).toBe(null);
    expect(shape(r)).toEqual(["Maison: (150) 153"]);
    expect(filterOutline(OUTLINE, "#153 carrelage").matches).toBe(0);
  });

  test("leaves the outline it was given untouched", () => {
    const before = JSON.stringify(OUTLINE);
    filterOutline(OUTLINE, "echantillon");
    expect(JSON.stringify(OUTLINE)).toBe(before);
  });
});
