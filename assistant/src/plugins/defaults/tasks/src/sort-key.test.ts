import { describe, expect, test } from "bun:test";

import { keyBetween, keysAfter } from "./sort-key.js";

describe("sort keys", () => {
  test("keys between neighbours always sort between them", () => {
    let keys = keysAfter(null, 5);
    expect([...keys].sort()).toEqual(keys);
    // Repeatedly insert at the front, the back and the middle.
    for (let i = 0; i < 200; i++) {
      const at = i % 3;
      if (at === 0) {
        keys = [keyBetween(null, keys[0]), ...keys];
      } else if (at === 1) {
        keys = [...keys, keyBetween(keys[keys.length - 1], null)];
      } else {
        const mid = Math.floor(keys.length / 2);
        keys = [
          ...keys.slice(0, mid),
          keyBetween(keys[mid - 1], keys[mid]),
          ...keys.slice(mid),
        ];
      }
      expect([...keys].sort()).toEqual(keys);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
