import { test, expect, describe } from "bun:test";
import { Arraymap } from "./arraymap";

describe("Arraymap", () => {
  describe("get", () => {
    test("returns empty array for non-existent key", () => {
      const map = new Arraymap<string, number>();
      expect(map.get("a")).toEqual([]);
    });

    test("returns array for existing key", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("a", 2);
      expect(map.get("a")).toEqual([1, 2]);
    });

    test("returns independent arrays for different keys", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("b", 2);

      expect(map.get("a")).toEqual([1]);
      expect(map.get("b")).toEqual([2]);
    });

    test("returns array after overwrite", () => {
      const map = new Arraymap<string, number>();
      map.overwrite("a", [1, 2, 3]);
      expect(map.get("a")).toEqual([1, 2, 3]);
    });

    test("modifying returned array affects internal storage", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);

      const arr = map.get("a");
      arr.push(2);

      expect(map.get("a")).toEqual([1, 2]);
    });
  });

  describe("overwrite", () => {
    test("sets array for new key", () => {
      const map = new Arraymap<string, number>();
      map.overwrite("a", [1, 2, 3]);
      expect(map.get("a")).toEqual([1, 2, 3]);
    });

    test("replaces existing array", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("a", 2);

      map.overwrite("a", [3, 4, 5]);
      expect(map.get("a")).toEqual([3, 4, 5]);
    });

    test("can overwrite with empty array", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("a", 2);

      map.overwrite("a", []);
      expect(map.get("a")).toEqual([]);
      expect(map.length("a")).toBe(0);
    });

    test("overwrites only specified key", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("b", 2);

      map.overwrite("a", [10, 20]);

      expect(map.get("a")).toEqual([10, 20]);
      expect(map.get("b")).toEqual([2]);
    });

    test("handles overwriting multiple times", () => {
      const map = new Arraymap<string, number>();

      map.overwrite("a", [1]);
      expect(map.get("a")).toEqual([1]);

      map.overwrite("a", [2, 3]);
      expect(map.get("a")).toEqual([2, 3]);

      map.overwrite("a", [4, 5, 6]);
      expect(map.get("a")).toEqual([4, 5, 6]);
    });
  });

  describe("push", () => {
    test("creates new array for non-existent key", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      expect(map.get("a")).toEqual([1]);
    });

    test("appends to existing array", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("a", 2);
      map.push("a", 3);
      expect(map.get("a")).toEqual([1, 2, 3]);
    });

    test("maintains separate arrays for different keys", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("b", 2);
      map.push("a", 3);
      map.push("b", 4);

      expect(map.get("a")).toEqual([1, 3]);
      expect(map.get("b")).toEqual([2, 4]);
    });

    test("can push after overwrite", () => {
      const map = new Arraymap<string, number>();
      map.overwrite("a", [1, 2]);
      map.push("a", 3);
      expect(map.get("a")).toEqual([1, 2, 3]);
    });

    test("can push many items", () => {
      const map = new Arraymap<string, number>();

      for (let i = 0; i < 100; i++) {
        map.push("a", i);
      }

      const arr = map.get("a");
      expect(arr.length).toBe(100);

      for (let i = 0; i < 100; i++) {
        expect(arr[i]).toBe(i);
      }
    });

    test("handles different value types", () => {
      const map = new Arraymap<string, string>();
      map.push("words", "hello");
      map.push("words", "world");
      expect(map.get("words")).toEqual(["hello", "world"]);
    });

    test("handles object values", () => {
      const map = new Arraymap<string, { id: number }>();
      const obj1 = { id: 1 };
      const obj2 = { id: 2 };

      map.push("objects", obj1);
      map.push("objects", obj2);

      const arr = map.get("objects");
      expect(arr.length).toBe(2);
      expect(arr[0]).toBe(obj1);
      expect(arr[1]).toBe(obj2);
    });
  });

  describe("length", () => {
    test("returns 0 for non-existent key", () => {
      const map = new Arraymap<string, number>();
      expect(map.length("a")).toBe(0);
    });

    test("returns correct length after push", () => {
      const map = new Arraymap<string, number>();
      expect(map.length("a")).toBe(0);

      map.push("a", 1);
      expect(map.length("a")).toBe(1);

      map.push("a", 2);
      expect(map.length("a")).toBe(2);

      map.push("a", 3);
      expect(map.length("a")).toBe(3);
    });

    test("returns correct length after overwrite", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("a", 2);

      map.overwrite("a", [1, 2, 3, 4, 5]);
      expect(map.length("a")).toBe(5);
    });

    test("returns 0 after overwrite with empty array", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("a", 2);

      map.overwrite("a", []);
      expect(map.length("a")).toBe(0);
    });

    test("returns correct lengths for multiple keys", () => {
      const map = new Arraymap<string, number>();
      map.push("a", 1);
      map.push("b", 2);
      map.push("b", 3);
      map.push("c", 4);
      map.push("c", 5);
      map.push("c", 6);

      expect(map.length("a")).toBe(1);
      expect(map.length("b")).toBe(2);
      expect(map.length("c")).toBe(3);
      expect(map.length("d")).toBe(0);
    });
  });

  describe("complex scenarios", () => {
    test("handles mixed operations", () => {
      const map = new Arraymap<string, number>();

      map.push("a", 1);
      expect(map.length("a")).toBe(1);

      map.overwrite("a", [2, 3]);
      expect(map.length("a")).toBe(2);
      expect(map.get("a")).toEqual([2, 3]);

      map.push("a", 4);
      expect(map.length("a")).toBe(3);
      expect(map.get("a")).toEqual([2, 3, 4]);

      map.overwrite("a", []);
      expect(map.length("a")).toBe(0);
      expect(map.get("a")).toEqual([]);

      map.push("a", 5);
      expect(map.length("a")).toBe(1);
      expect(map.get("a")).toEqual([5]);
    });

    test("handles multiple keys with different operations", () => {
      const map = new Arraymap<number, string>();

      map.push(1, "a");
      map.push(2, "b");
      map.push(1, "c");

      expect(map.get(1)).toEqual(["a", "c"]);
      expect(map.get(2)).toEqual(["b"]);

      map.overwrite(2, ["x", "y", "z"]);
      expect(map.get(2)).toEqual(["x", "y", "z"]);
      expect(map.get(1)).toEqual(["a", "c"]);

      map.push(3, "new");
      expect(map.length(1)).toBe(2);
      expect(map.length(2)).toBe(3);
      expect(map.length(3)).toBe(1);
    });

    test("maintains data integrity across many operations", () => {
      const map = new Arraymap<string, number>();

      // Build up arrays
      for (let i = 0; i < 10; i++) {
        map.push("evens", i * 2);
        map.push("odds", i * 2 + 1);
      }

      expect(map.length("evens")).toBe(10);
      expect(map.length("odds")).toBe(10);

      // Overwrite one
      map.overwrite("evens", [0, 2, 4]);
      expect(map.length("evens")).toBe(3);
      expect(map.length("odds")).toBe(10);

      // Continue pushing
      map.push("evens", 6);
      expect(map.get("evens")).toEqual([0, 2, 4, 6]);
    });
  });

  describe("edge cases", () => {
    test("handles undefined and null values", () => {
      const map = new Arraymap<string, number | undefined | null>();

      map.push("a", undefined);
      map.push("a", null);
      map.push("a", 0);

      const arr = map.get("a");
      expect(arr.length).toBe(3);
      expect(arr[0]).toBeUndefined();
      expect(arr[1]).toBeNull();
      expect(arr[2]).toBe(0);
    });

    test("handles duplicate values", () => {
      const map = new Arraymap<string, number>();

      map.push("a", 1);
      map.push("a", 1);
      map.push("a", 1);

      expect(map.get("a")).toEqual([1, 1, 1]);
      expect(map.length("a")).toBe(3);
    });

    test("handles object keys", () => {
      const map = new Arraymap<{ id: number }, string>();

      const key1 = { id: 1 };
      const key2 = { id: 2 };

      map.push(key1, "a");
      map.push(key1, "b");
      map.push(key2, "c");

      expect(map.get(key1)).toEqual(["a", "b"]);
      expect(map.get(key2)).toEqual(["c"]);
      expect(map.length(key1)).toBe(2);
      expect(map.length(key2)).toBe(1);
    });

    test("get returns new empty array each time for non-existent key", () => {
      const map = new Arraymap<string, number>();

      const arr1 = map.get("nonexistent");
      const arr2 = map.get("nonexistent");

      expect(arr1).toEqual([]);
      expect(arr2).toEqual([]);
      expect(arr1).not.toBe(arr2); // Different array instances
    });
  });

  describe("performance", () => {
    test("handles many keys efficiently", () => {
      const map = new Arraymap<number, number>();

      for (let i = 0; i < 1000; i++) {
        map.push(i, i * 2);
      }

      for (let i = 0; i < 1000; i++) {
        expect(map.get(i)).toEqual([i * 2]);
        expect(map.length(i)).toBe(1);
      }
    });

    test("handles large arrays efficiently", () => {
      const map = new Arraymap<string, number>();

      for (let i = 0; i < 10000; i++) {
        map.push("large", i);
      }

      expect(map.length("large")).toBe(10000);
      expect(map.get("large")[0]).toBe(0);
      expect(map.get("large")[9999]).toBe(9999);
    });
  });
});
