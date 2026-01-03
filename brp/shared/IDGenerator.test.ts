import { test, expect, describe } from "bun:test";
import { IDGenerator } from "./IDGenerator";

describe("IDGenerator", () => {
  describe("get", () => {
    test("generates sequential IDs starting from 0", () => {
      const generator = new IDGenerator();

      expect(generator.get()).toBe(0);
      expect(generator.get()).toBe(1);
      expect(generator.get()).toBe(2);
      expect(generator.get()).toBe(3);
    });

    test("generates many sequential IDs", () => {
      const generator = new IDGenerator();
      const ids: number[] = [];

      for (let i = 0; i < 1000; i++) {
        ids.push(generator.get());
      }

      // Verify they're sequential and unique
      for (let i = 0; i < 1000; i++) {
        expect(ids[i]).toBe(i);
      }
    });

    test("generates unique IDs", () => {
      const generator = new IDGenerator();
      const ids = new Set<number>();

      for (let i = 0; i < 100; i++) {
        const id = generator.get();
        expect(ids.has(id)).toBe(false);
        ids.add(id);
      }

      expect(ids.size).toBe(100);
    });
  });

  describe("relinquish", () => {
    test("allows relinquished ID to be reused", () => {
      const generator = new IDGenerator();

      const id1 = generator.get(); // 0
      const id2 = generator.get(); // 1
      const id3 = generator.get(); // 2

      generator.relinquish(id2); // Relinquish 1

      const id4 = generator.get(); // Should reuse 1
      expect(id4).toBe(1);

      const id5 = generator.get(); // Should be new: 3
      expect(id5).toBe(3);
    });

    test("reuses multiple relinquished IDs", () => {
      const generator = new IDGenerator();

      const id1 = generator.get(); // 0
      const id2 = generator.get(); // 1
      const id3 = generator.get(); // 2
      const id4 = generator.get(); // 3

      generator.relinquish(id1); // Relinquish 0
      generator.relinquish(id3); // Relinquish 2

      const reused1 = generator.get();
      const reused2 = generator.get();

      // Should reuse 0 and 2 (order may vary)
      const reusedSet = new Set([reused1, reused2]);
      expect(reusedSet.has(0)).toBe(true);
      expect(reusedSet.has(2)).toBe(true);

      const id5 = generator.get(); // Should be new: 4
      expect(id5).toBe(4);
    });

    test("handles relinquishing same ID multiple times", () => {
      const generator = new IDGenerator();

      const id1 = generator.get(); // 0
      generator.relinquish(id1);
      generator.relinquish(id1); // Relinquish again

      const reused1 = generator.get(); // Should be 0
      expect(reused1).toBe(0);

      const id2 = generator.get(); // Should be 1 (not 0 again)
      expect(id2).toBe(1);
    });

    test("can relinquish and reuse many times", () => {
      const generator = new IDGenerator();

      for (let i = 0; i < 100; i++) {
        const id = generator.get();
        expect(id).toBe(0); // Always reuses the same ID
        generator.relinquish(id);
      }
    });
  });

  describe("mixed operations", () => {
    test("handles alternating get and relinquish", () => {
      const generator = new IDGenerator();

      const id1 = generator.get(); // 0
      expect(id1).toBe(0);

      generator.relinquish(id1);

      const id2 = generator.get(); // Reuse 0
      expect(id2).toBe(0);

      const id3 = generator.get(); // New: 1
      expect(id3).toBe(1);

      generator.relinquish(id2);
      generator.relinquish(id3);

      const id4 = generator.get(); // Reuse 0 or 1
      const id5 = generator.get(); // Reuse 0 or 1

      const reusedSet = new Set([id4, id5]);
      expect(reusedSet.has(0)).toBe(true);
      expect(reusedSet.has(1)).toBe(true);
    });

    test("prioritizes relinquished IDs over new IDs", () => {
      const generator = new IDGenerator();

      // Get 10 IDs
      const ids: number[] = [];
      for (let i = 0; i < 10; i++) {
        ids.push(generator.get());
      }

      // Relinquish 5 IDs
      generator.relinquish(ids[2]!);
      generator.relinquish(ids[4]!);
      generator.relinquish(ids[6]!);
      generator.relinquish(ids[8]!);
      generator.relinquish(ids[9]!);

      // Get 5 new IDs - should all be reused
      const newIds: number[] = [];
      for (let i = 0; i < 5; i++) {
        newIds.push(generator.get());
      }

      // All new IDs should be from the relinquished set
      const relinquishedSet = new Set([2, 4, 6, 8, 9]);
      for (const id of newIds) {
        expect(relinquishedSet.has(id)).toBe(true);
      }

      // Next ID should be new (10)
      const id11 = generator.get();
      expect(id11).toBe(10);
    });

    test("handles complex pattern of gets and relinquishes", () => {
      const generator = new IDGenerator();
      const activeIds = new Set<number>();

      // Get 100 IDs
      for (let i = 0; i < 100; i++) {
        activeIds.add(generator.get());
      }
      expect(activeIds.size).toBe(100);

      // Relinquish even IDs
      for (let i = 0; i < 100; i += 2) {
        generator.relinquish(i);
        activeIds.delete(i);
      }

      // Get 50 IDs - should reuse the even ones
      const newIds: number[] = [];
      for (let i = 0; i < 50; i++) {
        const id = generator.get();
        newIds.push(id);
        activeIds.add(id);
      }

      // All should be even (0-98)
      for (const id of newIds) {
        expect(id % 2).toBe(0);
        expect(id).toBeLessThan(100);
      }

      // Active IDs should be all 100 IDs (0-99)
      expect(activeIds.size).toBe(100);

      // Next ID should be 100
      expect(generator.get()).toBe(100);
    });
  });

  describe("edge cases", () => {
    test("handles relinquishing ID 0", () => {
      const generator = new IDGenerator();

      const id1 = generator.get(); // 0
      expect(id1).toBe(0);

      generator.relinquish(0);

      const id2 = generator.get(); // Should reuse 0
      expect(id2).toBe(0);
    });

    test("handles empty generator", () => {
      const generator = new IDGenerator();

      // Relinquishing before getting should not cause issues
      generator.relinquish(100);

      const id1 = generator.get(); // Should be 100 (reused)
      expect(id1).toBe(100);

      const id2 = generator.get(); // Should be 0 (first new ID)
      expect(id2).toBe(0);
    });

    test("handles large ID values", () => {
      const generator = new IDGenerator();

      // Generate many IDs
      for (let i = 0; i < 10000; i++) {
        generator.get();
      }

      const largeId = generator.get();
      expect(largeId).toBe(10000);

      generator.relinquish(largeId);

      const reused = generator.get();
      expect(reused).toBe(10000);
    });
  });

  describe("performance", () => {
    test("handles many gets efficiently", () => {
      const generator = new IDGenerator();
      const start = performance.now();

      for (let i = 0; i < 100000; i++) {
        generator.get();
      }

      const duration = performance.now() - start;
      // Should complete in reasonable time (< 100ms for 100k ops)
      expect(duration).toBeLessThan(100);
    });

    test("handles many relinquishes efficiently", () => {
      const generator = new IDGenerator();
      const ids: number[] = [];

      for (let i = 0; i < 10000; i++) {
        ids.push(generator.get());
      }

      const start = performance.now();

      for (const id of ids) {
        generator.relinquish(id);
      }

      const duration = performance.now() - start;
      // Should complete in reasonable time (< 50ms for 10k ops)
      expect(duration).toBeLessThan(50);
    });

    test("handles mixed operations efficiently", () => {
      const generator = new IDGenerator();
      const start = performance.now();

      for (let i = 0; i < 10000; i++) {
        const id = generator.get();
        if (i % 2 === 0) {
          generator.relinquish(id);
        }
      }

      const duration = performance.now() - start;
      // Should complete in reasonable time (< 50ms for 10k ops)
      expect(duration).toBeLessThan(50);
    });

    test("reuses relinquished IDs efficiently", () => {
      const generator = new IDGenerator();

      // Create a pool of 1000 relinquished IDs
      for (let i = 0; i < 1000; i++) {
        const id = generator.get();
        generator.relinquish(id);
      }

      const start = performance.now();

      // Reuse them all
      for (let i = 0; i < 1000; i++) {
        generator.get();
      }

      const duration = performance.now() - start;
      // Should complete in reasonable time (< 10ms for 1k ops)
      expect(duration).toBeLessThan(10);
    });
  });

  describe("correctness", () => {
    test("never generates duplicate active IDs", () => {
      const generator = new IDGenerator();
      const activeIds = new Set<number>();

      // Complex operations
      for (let i = 0; i < 1000; i++) {
        const id = generator.get();
        expect(activeIds.has(id)).toBe(false);
        activeIds.add(id);

        if (i % 3 === 0) {
          generator.relinquish(id);
          activeIds.delete(id);
        }
      }
    });

    test("maintains correct count of available IDs", () => {
      const generator = new IDGenerator();
      const ids: number[] = [];

      // Get 100 IDs
      for (let i = 0; i < 100; i++) {
        ids.push(generator.get());
      }

      // Relinquish 30 IDs
      for (let i = 0; i < 30; i++) {
        generator.relinquish(ids[i]!);
      }

      // Get 30 IDs - should all be reused
      const reusedIds: number[] = [];
      for (let i = 0; i < 30; i++) {
        reusedIds.push(generator.get());
      }

      // All should be < 100
      for (const id of reusedIds) {
        expect(id).toBeLessThan(100);
      }

      // Next should be 100
      expect(generator.get()).toBe(100);
    });
  });
});
