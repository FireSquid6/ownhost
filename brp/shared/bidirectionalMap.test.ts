import { test, expect, describe } from "bun:test";
import { BidirectionalMap } from "./bidirectionalMap";

describe("BidirectionalMap", () => {
  describe("set and getValue", () => {
    test("sets and gets a single key-value pair", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      expect(map.getValue("a")).toBe(1);
    });

    test("sets multiple key-value pairs", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 2);
      map.set("c", 3);

      expect(map.getValue("a")).toBe(1);
      expect(map.getValue("b")).toBe(2);
      expect(map.getValue("c")).toBe(3);
    });

    test("overwrites value when setting same key", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("a", 2);

      expect(map.getValue("a")).toBe(2);
    });

    test("returns undefined for non-existent key", () => {
      const map = new BidirectionalMap<string, number>();
      expect(map.getValue("a")).toBeUndefined();
    });

    test("handles different key types", () => {
      const map = new BidirectionalMap<number, string>();
      map.set(1, "one");
      map.set(2, "two");

      expect(map.getValue(1)).toBe("one");
      expect(map.getValue(2)).toBe("two");
    });
  });

  describe("getKeys", () => {
    test("returns empty array for non-existent value", () => {
      const map = new BidirectionalMap<string, number>();
      expect(map.getKeys(1)).toEqual([]);
    });

    test("returns single key for single mapping", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      expect(map.getKeys(1)).toEqual(["a"]);
    });

    test("returns multiple keys for same value", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 1);
      map.set("c", 1);

      const keys = map.getKeys(1);
      expect(keys.length).toBe(3);
      expect(keys).toContain("a");
      expect(keys).toContain("b");
      expect(keys).toContain("c");
    });

    test("returns correct keys for different values", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 1);
      map.set("c", 2);
      map.set("d", 2);

      const keys1 = map.getKeys(1);
      expect(keys1.length).toBe(2);
      expect(keys1).toContain("a");
      expect(keys1).toContain("b");

      const keys2 = map.getKeys(2);
      expect(keys2.length).toBe(2);
      expect(keys2).toContain("c");
      expect(keys2).toContain("d");
    });

    test("updates keys when key is reassigned to new value", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 1);
      map.set("c", 1);

      // Reassign "b" to value 2
      map.set("b", 2);

      const keys1 = map.getKeys(1);
      expect(keys1.length).toBe(2);
      expect(keys1).toContain("a");
      expect(keys1).toContain("c");
      expect(keys1).not.toContain("b");

      const keys2 = map.getKeys(2);
      expect(keys2).toEqual(["b"]);
    });

    test("returns empty array after all keys for value are deleted", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 1);

      map.delete("a");
      map.delete("b");

      expect(map.getKeys(1)).toEqual([]);
    });
  });

  describe("keyExists", () => {
    test("returns false for non-existent key", () => {
      const map = new BidirectionalMap<string, number>();
      expect(map.keyExists("a")).toBe(false);
    });

    test("returns true for existing key", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      expect(map.keyExists("a")).toBe(true);
    });

    test("returns false after key is deleted", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.delete("a");
      expect(map.keyExists("a")).toBe(false);
    });

    test("returns true after key is updated", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("a", 2);
      expect(map.keyExists("a")).toBe(true);
    });
  });

  describe("valueExists", () => {
    test("returns false for non-existent value", () => {
      const map = new BidirectionalMap<string, number>();
      expect(map.valueExists(1)).toBe(false);
    });

    test("returns true for existing value", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      expect(map.valueExists(1)).toBe(true);
    });

    test("returns true when multiple keys map to same value", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 1);
      expect(map.valueExists(1)).toBe(true);
    });

    test("returns false after all keys for value are deleted", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 1);

      map.delete("a");
      map.delete("b");

      expect(map.valueExists(1)).toBe(false);
    });

    test("returns true after some but not all keys are deleted", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 1);

      map.delete("a");

      expect(map.valueExists(1)).toBe(true);
    });

    test("returns false after key is reassigned to different value", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("a", 2);

      expect(map.valueExists(1)).toBe(false);
      expect(map.valueExists(2)).toBe(true);
    });
  });

  describe("delete", () => {
    test("deletes existing key", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.delete("a");

      expect(map.getValue("a")).toBeUndefined();
      expect(map.keyExists("a")).toBe(false);
    });

    test("removes key from value's key set", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 1);

      map.delete("a");

      expect(map.getKeys(1)).toEqual(["b"]);
    });

    test("removes value when last key is deleted", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.delete("a");

      expect(map.valueExists(1)).toBe(false);
      expect(map.getKeys(1)).toEqual([]);
    });

    test("does nothing when deleting non-existent key", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);

      // Should not throw
      map.delete("b");

      expect(map.getValue("a")).toBe(1);
      expect(map.getKeys(1)).toEqual(["a"]);
    });

    test("handles deleting key twice", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);

      map.delete("a");
      map.delete("a"); // Should not throw

      expect(map.keyExists("a")).toBe(false);
    });
  });

  describe("complex scenarios", () => {
    test("handles reassigning key from one value to another", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);
      map.set("b", 1);
      map.set("c", 2);

      // Reassign "a" from 1 to 2
      map.set("a", 2);

      expect(map.getValue("a")).toBe(2);
      expect(map.getKeys(1)).toEqual(["b"]);
      expect(map.getKeys(2).length).toBe(2);
      expect(map.getKeys(2)).toContain("a");
      expect(map.getKeys(2)).toContain("c");
    });

    test("handles multiple reassignments", () => {
      const map = new BidirectionalMap<string, number>();
      map.set("a", 1);

      map.set("a", 2);
      expect(map.getValue("a")).toBe(2);
      expect(map.getKeys(1)).toEqual([]);
      expect(map.getKeys(2)).toEqual(["a"]);

      map.set("a", 3);
      expect(map.getValue("a")).toBe(3);
      expect(map.getKeys(2)).toEqual([]);
      expect(map.getKeys(3)).toEqual(["a"]);
    });

    test("handles many keys to one value", () => {
      const map = new BidirectionalMap<number, string>();

      // Map many numbers to the same string
      for (let i = 0; i < 100; i++) {
        map.set(i, "common");
      }

      const keys = map.getKeys("common");
      expect(keys.length).toBe(100);

      for (let i = 0; i < 100; i++) {
        expect(keys).toContain(i);
        expect(map.getValue(i)).toBe("common");
      }
    });

    test("handles many values with one key each", () => {
      const map = new BidirectionalMap<string, number>();

      for (let i = 0; i < 100; i++) {
        map.set(`key${i}`, i);
      }

      for (let i = 0; i < 100; i++) {
        expect(map.getValue(`key${i}`)).toBe(i);
        expect(map.getKeys(i)).toEqual([`key${i}`]);
      }
    });

    test("maintains consistency after complex operations", () => {
      const map = new BidirectionalMap<string, string>();

      map.set("a", "group1");
      map.set("b", "group1");
      map.set("c", "group2");
      map.set("d", "group2");

      // Reassign
      map.set("b", "group2");

      expect(map.getKeys("group1")).toEqual(["a"]);
      expect(map.getKeys("group2").length).toBe(3);
      expect(map.getKeys("group2")).toContain("b");
      expect(map.getKeys("group2")).toContain("c");
      expect(map.getKeys("group2")).toContain("d");

      // Delete
      map.delete("a");
      expect(map.valueExists("group1")).toBe(false);

      map.delete("c");
      expect(map.getKeys("group2").length).toBe(2);
      expect(map.getKeys("group2")).toContain("b");
      expect(map.getKeys("group2")).toContain("d");
    });
  });

  describe("object keys and values", () => {
    test("works with object values", () => {
      const map = new BidirectionalMap<string, { name: string }>();

      const obj1 = { name: "obj1" };
      const obj2 = { name: "obj2" };

      map.set("a", obj1);
      map.set("b", obj1);
      map.set("c", obj2);

      expect(map.getValue("a")).toBe(obj1);
      expect(map.getKeys(obj1)).toEqual(["a", "b"]);
      expect(map.getKeys(obj2)).toEqual(["c"]);
    });

    test("works with object keys", () => {
      const map = new BidirectionalMap<{ id: number }, string>();

      const key1 = { id: 1 };
      const key2 = { id: 2 };

      map.set(key1, "value1");
      map.set(key2, "value1");

      expect(map.getValue(key1)).toBe("value1");
      expect(map.getValue(key2)).toBe("value1");

      const keys = map.getKeys("value1");
      expect(keys.length).toBe(2);
      expect(keys).toContain(key1);
      expect(keys).toContain(key2);
    });
  });
});
