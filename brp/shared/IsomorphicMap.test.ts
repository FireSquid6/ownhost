import { test, expect, describe } from "bun:test";
import { IsomorphicMap } from "./IsomorphicMap";

describe("IsomorphicMap", () => {
  describe("set and get", () => {
    test("sets and gets a single key-value pair", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);

      expect(map.getValue("a")).toBe(1);
      expect(map.getKey(1)).toBe("a");
    });

    test("sets multiple independent pairs", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      map.set("b", 2);
      map.set("c", 3);

      expect(map.getValue("a")).toBe(1);
      expect(map.getValue("b")).toBe(2);
      expect(map.getValue("c")).toBe(3);

      expect(map.getKey(1)).toBe("a");
      expect(map.getKey(2)).toBe("b");
      expect(map.getKey(3)).toBe("c");
    });

    test("returns undefined for non-existent key", () => {
      const map = new IsomorphicMap<string, number>();
      expect(map.getValue("a")).toBeUndefined();
    });

    test("returns undefined for non-existent value", () => {
      const map = new IsomorphicMap<string, number>();
      expect(map.getKey(1)).toBeUndefined();
    });
  });

  describe("1-1 mapping enforcement", () => {
    test("overwrites old value when setting same key", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      map.set("a", 2);

      expect(map.getValue("a")).toBe(2);
      expect(map.getKey(1)).toBeUndefined(); // Old value mapping removed
      expect(map.getKey(2)).toBe("a");
    });

    test("overwrites old key when setting same value", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      map.set("b", 1); // Value 1 now maps to "b"

      expect(map.getValue("a")).toBeUndefined(); // Old key mapping removed
      expect(map.getValue("b")).toBe(1);
      expect(map.getKey(1)).toBe("b");
    });

    test("maintains 1-1 after complex reassignments", () => {
      const map = new IsomorphicMap<string, number>();

      map.set("a", 1);
      map.set("b", 2);
      map.set("c", 3);

      // Reassign "a" to value 2 (which was mapped to "b")
      map.set("a", 2);

      expect(map.getValue("a")).toBe(2);
      expect(map.getValue("b")).toBeUndefined(); // "b" removed
      expect(map.getValue("c")).toBe(3);

      expect(map.getKey(1)).toBeUndefined(); // 1 removed
      expect(map.getKey(2)).toBe("a");
      expect(map.getKey(3)).toBe("c");

      expect(map.size).toBe(2); // Only 2 pairs remain
    });

    test("handles swapping key-value pairs", () => {
      const map = new IsomorphicMap<string, number>();

      map.set("a", 1);
      map.set("b", 2);

      // Try to swap: a->2, b->1
      map.set("a", 2); // a->2, removes b->2, so b is gone
      map.set("b", 1); // b->1, removes old a->1 mapping (already gone)

      expect(map.getValue("a")).toBe(2);
      expect(map.getValue("b")).toBe(1);
      expect(map.getKey(1)).toBe("b");
      expect(map.getKey(2)).toBe("a");
      expect(map.size).toBe(2);
    });

    test("ensures no duplicate keys", () => {
      const map = new IsomorphicMap<string, number>();

      map.set("a", 1);
      map.set("a", 2);
      map.set("a", 3);

      expect(map.getValue("a")).toBe(3);
      expect(map.getKey(1)).toBeUndefined();
      expect(map.getKey(2)).toBeUndefined();
      expect(map.getKey(3)).toBe("a");
      expect(map.size).toBe(1);
    });

    test("ensures no duplicate values", () => {
      const map = new IsomorphicMap<string, number>();

      map.set("a", 1);
      map.set("b", 1);
      map.set("c", 1);

      expect(map.getValue("a")).toBeUndefined();
      expect(map.getValue("b")).toBeUndefined();
      expect(map.getValue("c")).toBe(1);
      expect(map.getKey(1)).toBe("c");
      expect(map.size).toBe(1);
    });
  });

  describe("hasKey and hasValue", () => {
    test("hasKey returns false for non-existent key", () => {
      const map = new IsomorphicMap<string, number>();
      expect(map.hasKey("a")).toBe(false);
    });

    test("hasKey returns true for existing key", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      expect(map.hasKey("a")).toBe(true);
    });

    test("hasValue returns false for non-existent value", () => {
      const map = new IsomorphicMap<string, number>();
      expect(map.hasValue(1)).toBe(false);
    });

    test("hasValue returns true for existing value", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      expect(map.hasValue(1)).toBe(true);
    });

    test("hasKey returns false after key is overwritten by value reassignment", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      map.set("b", 1); // Overwrites "a"->1

      expect(map.hasKey("a")).toBe(false);
      expect(map.hasKey("b")).toBe(true);
    });

    test("hasValue returns false after value is overwritten by key reassignment", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      map.set("a", 2); // Overwrites "a"->1

      expect(map.hasValue(1)).toBe(false);
      expect(map.hasValue(2)).toBe(true);
    });
  });

  describe("deleteByKey", () => {
    test("deletes existing key-value pair", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);

      const result = map.deleteByKey("a");

      expect(result).toBe(true);
      expect(map.hasKey("a")).toBe(false);
      expect(map.hasValue(1)).toBe(false);
      expect(map.getValue("a")).toBeUndefined();
      expect(map.getKey(1)).toBeUndefined();
    });

    test("returns false when deleting non-existent key", () => {
      const map = new IsomorphicMap<string, number>();
      const result = map.deleteByKey("a");
      expect(result).toBe(false);
    });

    test("only deletes specified key-value pair", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      map.set("b", 2);
      map.set("c", 3);

      map.deleteByKey("b");

      expect(map.hasKey("a")).toBe(true);
      expect(map.hasKey("b")).toBe(false);
      expect(map.hasKey("c")).toBe(true);
      expect(map.hasValue(2)).toBe(false);
      expect(map.size).toBe(2);
    });

    test("handles deleting same key twice", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);

      expect(map.deleteByKey("a")).toBe(true);
      expect(map.deleteByKey("a")).toBe(false);
    });
  });

  describe("deleteByValue", () => {
    test("deletes existing key-value pair", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);

      const result = map.deleteByValue(1);

      expect(result).toBe(true);
      expect(map.hasKey("a")).toBe(false);
      expect(map.hasValue(1)).toBe(false);
      expect(map.getValue("a")).toBeUndefined();
      expect(map.getKey(1)).toBeUndefined();
    });

    test("returns false when deleting non-existent value", () => {
      const map = new IsomorphicMap<string, number>();
      const result = map.deleteByValue(1);
      expect(result).toBe(false);
    });

    test("only deletes specified key-value pair", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      map.set("b", 2);
      map.set("c", 3);

      map.deleteByValue(2);

      expect(map.hasValue(1)).toBe(true);
      expect(map.hasValue(2)).toBe(false);
      expect(map.hasValue(3)).toBe(true);
      expect(map.hasKey("b")).toBe(false);
      expect(map.size).toBe(2);
    });

    test("handles deleting same value twice", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);

      expect(map.deleteByValue(1)).toBe(true);
      expect(map.deleteByValue(1)).toBe(false);
    });
  });

  describe("size", () => {
    test("returns 0 for empty map", () => {
      const map = new IsomorphicMap<string, number>();
      expect(map.size).toBe(0);
    });

    test("returns correct size after additions", () => {
      const map = new IsomorphicMap<string, number>();

      map.set("a", 1);
      expect(map.size).toBe(1);

      map.set("b", 2);
      expect(map.size).toBe(2);

      map.set("c", 3);
      expect(map.size).toBe(3);
    });

    test("maintains correct size after overwrites", () => {
      const map = new IsomorphicMap<string, number>();

      map.set("a", 1);
      map.set("b", 2);
      expect(map.size).toBe(2);

      map.set("a", 3); // Overwrites "a"->1
      expect(map.size).toBe(2); // Still 2 pairs

      map.set("c", 2); // Overwrites "b"->2
      expect(map.size).toBe(2); // Still 2 pairs: a->3, c->2
    });

    test("decreases after deletions", () => {
      const map = new IsomorphicMap<string, number>();

      map.set("a", 1);
      map.set("b", 2);
      map.set("c", 3);
      expect(map.size).toBe(3);

      map.deleteByKey("b");
      expect(map.size).toBe(2);

      map.deleteByValue(3);
      expect(map.size).toBe(1);

      map.deleteByKey("a");
      expect(map.size).toBe(0);
    });
  });

  describe("clear", () => {
    test("clears empty map", () => {
      const map = new IsomorphicMap<string, number>();
      map.clear();
      expect(map.size).toBe(0);
    });

    test("removes all mappings", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      map.set("b", 2);
      map.set("c", 3);

      map.clear();

      expect(map.size).toBe(0);
      expect(map.hasKey("a")).toBe(false);
      expect(map.hasKey("b")).toBe(false);
      expect(map.hasKey("c")).toBe(false);
      expect(map.hasValue(1)).toBe(false);
      expect(map.hasValue(2)).toBe(false);
      expect(map.hasValue(3)).toBe(false);
    });

    test("can add mappings after clear", () => {
      const map = new IsomorphicMap<string, number>();
      map.set("a", 1);
      map.clear();
      map.set("b", 2);

      expect(map.size).toBe(1);
      expect(map.getValue("b")).toBe(2);
      expect(map.getKey(2)).toBe("b");
    });
  });

  describe("complex scenarios", () => {
    test("maintains isomorphism through many operations", () => {
      const map = new IsomorphicMap<string, number>();

      map.set("a", 1);
      map.set("b", 2);
      map.set("c", 3);
      expect(map.size).toBe(3);

      // Reassign "a" to 2 (removes "b")
      map.set("a", 2);
      expect(map.size).toBe(2); // a->2, c->3

      // Add new pair
      map.set("d", 4);
      expect(map.size).toBe(3); // a->2, c->3, d->4

      // Reassign value 3 to key "e" (removes "c")
      map.set("e", 3);
      expect(map.size).toBe(3); // a->2, d->4, e->3

      // Verify all mappings
      expect(map.getValue("a")).toBe(2);
      expect(map.getValue("d")).toBe(4);
      expect(map.getValue("e")).toBe(3);
      expect(map.getKey(2)).toBe("a");
      expect(map.getKey(4)).toBe("d");
      expect(map.getKey(3)).toBe("e");

      // Verify removed mappings
      expect(map.hasKey("b")).toBe(false);
      expect(map.hasKey("c")).toBe(false);
      expect(map.hasValue(1)).toBe(false);
    });

    test("handles circular reassignment", () => {
      const map = new IsomorphicMap<string, number>();

      map.set("a", 1);
      map.set("b", 2);
      map.set("c", 3);

      // Try to create a->2, b->3, c->1
      map.set("a", 2); // Removes b->2
      map.set("b", 3); // Removes c->3
      map.set("c", 1); // Uses old value 1

      expect(map.getValue("a")).toBe(2);
      expect(map.getValue("b")).toBe(3);
      expect(map.getValue("c")).toBe(1);
      expect(map.size).toBe(3);
    });

    test("maintains 1-1 with many pairs", () => {
      const map = new IsomorphicMap<number, number>();

      // Create 100 pairs
      for (let i = 0; i < 100; i++) {
        map.set(i, i + 1000);
      }

      expect(map.size).toBe(100);

      // Verify all mappings
      for (let i = 0; i < 100; i++) {
        expect(map.getValue(i)).toBe(i + 1000);
        expect(map.getKey(i + 1000)).toBe(i);
      }

      // Reassign some
      for (let i = 0; i < 50; i++) {
        map.set(i, i + 2000);
      }

      expect(map.size).toBe(100); // Still 100 pairs

      // Verify reassignments
      for (let i = 0; i < 50; i++) {
        expect(map.getValue(i)).toBe(i + 2000);
        expect(map.getKey(i + 1000)).toBeUndefined();
      }
    });
  });

  describe("different types", () => {
    test("works with string keys and object values", () => {
      const map = new IsomorphicMap<string, { id: number }>();

      const obj1 = { id: 1 };
      const obj2 = { id: 2 };

      map.set("a", obj1);
      map.set("b", obj2);

      expect(map.getValue("a")).toBe(obj1);
      expect(map.getKey(obj1)).toBe("a");
      expect(map.getValue("b")).toBe(obj2);
      expect(map.getKey(obj2)).toBe("b");

      // Reassign
      map.set("a", obj2); // Removes "b"->obj2

      expect(map.getValue("a")).toBe(obj2);
      expect(map.getKey(obj2)).toBe("a");
      expect(map.hasKey("b")).toBe(false);
    });

    test("works with object keys and string values", () => {
      const map = new IsomorphicMap<{ id: number }, string>();

      const key1 = { id: 1 };
      const key2 = { id: 2 };

      map.set(key1, "a");
      map.set(key2, "b");

      expect(map.getValue(key1)).toBe("a");
      expect(map.getKey("a")).toBe(key1);

      // Reassign value "a" to key2
      map.set(key2, "a"); // Removes key1->"a"

      expect(map.getValue(key2)).toBe("a");
      expect(map.getKey("a")).toBe(key2);
      expect(map.hasKey(key1)).toBe(false);
    });
  });

  describe("edge cases", () => {
    test("handles 0 and empty string", () => {
      const map = new IsomorphicMap<number, string>();

      map.set(0, "");
      expect(map.getValue(0)).toBe("");
      expect(map.getKey("")).toBe(0);
      expect(map.hasKey(0)).toBe(true);
      expect(map.hasValue("")).toBe(true);
    });

    test("distinguishes undefined from non-existent", () => {
      const map = new IsomorphicMap<string, number>();

      expect(map.getValue("a")).toBeUndefined();
      expect(map.hasKey("a")).toBe(false);

      map.set("a", 1);
      expect(map.getValue("a")).toBe(1);
      expect(map.hasKey("a")).toBe(true);

      map.deleteByKey("a");
      expect(map.getValue("a")).toBeUndefined();
      expect(map.hasKey("a")).toBe(false);
    });
  });
});
