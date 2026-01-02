import { test, expect, describe } from "bun:test";
import { PortRange, portRangeFromString } from "./portrange";

describe("PortRange", () => {
  describe("addRange", () => {
    test("adds a single port range", () => {
      const pr = new PortRange();
      pr.addRange(8080, 8080);
      expect(pr.has(8080)).toBe(true);
      expect(pr.has(8081)).toBe(false);
    });

    test("adds a multi-port range", () => {
      const pr = new PortRange();
      pr.addRange(8000, 8100);
      expect(pr.has(7999)).toBe(false);
      expect(pr.has(8000)).toBe(true);
      expect(pr.has(8050)).toBe(true);
      expect(pr.has(8100)).toBe(true);
      expect(pr.has(8101)).toBe(false);
    });

    test("adds multiple ranges", () => {
      const pr = new PortRange();
      pr.addRange(80, 80);
      pr.addRange(443, 443);
      pr.addRange(8000, 9000);

      expect(pr.has(80)).toBe(true);
      expect(pr.has(81)).toBe(false);
      expect(pr.has(443)).toBe(true);
      expect(pr.has(444)).toBe(false);
      expect(pr.has(8500)).toBe(true);
      expect(pr.has(9001)).toBe(false);
    });

    test("throws error when start > end", () => {
      const pr = new PortRange();
      expect(() => pr.addRange(8080, 8000)).toThrow(
        "Start port must be less than or equal to end port"
      );
    });

    test("throws error for port < 0", () => {
      const pr = new PortRange();
      expect(() => pr.addRange(-1, 8080)).toThrow(
        "Port numbers must be between 0 and 65535"
      );
    });

    test("throws error for port > 65535", () => {
      const pr = new PortRange();
      expect(() => pr.addRange(8080, 65536)).toThrow(
        "Port numbers must be between 0 and 65535"
      );
    });

    test("allows valid port range 0-65535", () => {
      const pr = new PortRange();
      pr.addRange(0, 65535);
      expect(pr.has(0)).toBe(true);
      expect(pr.has(32767)).toBe(true);
      expect(pr.has(65535)).toBe(true);
    });
  });

  describe("has", () => {
    test("returns false for empty range", () => {
      const pr = new PortRange();
      expect(pr.has(8080)).toBe(false);
    });

    test("checks port in single range", () => {
      const pr = new PortRange();
      pr.addRange(8080, 8090);

      for (let port = 8080; port <= 8090; port++) {
        expect(pr.has(port)).toBe(true);
      }

      expect(pr.has(8079)).toBe(false);
      expect(pr.has(8091)).toBe(false);
    });

    test("checks port in multiple ranges", () => {
      const pr = new PortRange();
      pr.addRange(80, 81);
      pr.addRange(443, 444);
      pr.addRange(8000, 8002);

      expect(pr.has(80)).toBe(true);
      expect(pr.has(81)).toBe(true);
      expect(pr.has(82)).toBe(false);
      expect(pr.has(443)).toBe(true);
      expect(pr.has(444)).toBe(true);
      expect(pr.has(445)).toBe(false);
      expect(pr.has(8000)).toBe(true);
      expect(pr.has(8001)).toBe(true);
      expect(pr.has(8002)).toBe(true);
      expect(pr.has(8003)).toBe(false);
    });

    test("handles overlapping ranges", () => {
      const pr = new PortRange();
      pr.addRange(8000, 8100);
      pr.addRange(8050, 8150);

      expect(pr.has(7999)).toBe(false);
      expect(pr.has(8000)).toBe(true);
      expect(pr.has(8050)).toBe(true);
      expect(pr.has(8100)).toBe(true);
      expect(pr.has(8150)).toBe(true);
      expect(pr.has(8151)).toBe(false);
    });
  });

  describe("forEach", () => {
    test("does nothing on empty range", () => {
      const pr = new PortRange();
      const ports: number[] = [];
      pr.forEach((port) => ports.push(port));
      expect(ports).toEqual([]);
    });

    test("iterates over single port", () => {
      const pr = new PortRange();
      pr.addRange(8080, 8080);
      const ports: number[] = [];
      pr.forEach((port) => ports.push(port));
      expect(ports).toEqual([8080]);
    });

    test("iterates over single range", () => {
      const pr = new PortRange();
      pr.addRange(8080, 8085);
      const ports: number[] = [];
      pr.forEach((port) => ports.push(port));
      expect(ports).toEqual([8080, 8081, 8082, 8083, 8084, 8085]);
    });

    test("iterates over multiple ranges in order", () => {
      const pr = new PortRange();
      pr.addRange(80, 81);
      pr.addRange(443, 444);
      pr.addRange(8080, 8082);

      const ports: number[] = [];
      pr.forEach((port) => ports.push(port));
      expect(ports).toEqual([80, 81, 443, 444, 8080, 8081, 8082]);
    });

    test("calls callback with correct port values", () => {
      const pr = new PortRange();
      pr.addRange(100, 102);

      const receivedPorts: number[] = [];
      pr.forEach((port) => {
        receivedPorts.push(port);
        expect(typeof port).toBe("number");
        expect(port >= 100 && port <= 102).toBe(true);
      });

      expect(receivedPorts.length).toBe(3);
    });

    test("allows callback to modify external state", () => {
      const pr = new PortRange();
      pr.addRange(1, 5);

      let sum = 0;
      pr.forEach((port) => {
        sum += port;
      });

      expect(sum).toBe(1 + 2 + 3 + 4 + 5);
    });

    test("handles overlapping ranges (includes duplicates)", () => {
      const pr = new PortRange();
      pr.addRange(100, 103);
      pr.addRange(102, 105);

      const ports: number[] = [];
      pr.forEach((port) => ports.push(port));

      // Note: overlapping ranges will include duplicates
      expect(ports).toEqual([100, 101, 102, 103, 102, 103, 104, 105]);
    });

    test("can be used to collect ports into array", () => {
      const pr = new PortRange();
      pr.addRange(8000, 8002);
      pr.addRange(9000, 9001);

      const ports: number[] = [];
      pr.forEach((port) => ports.push(port));

      expect(ports).toEqual([8000, 8001, 8002, 9000, 9001]);
    });

    test("can be used to filter ports", () => {
      const pr = new PortRange();
      pr.addRange(8000, 8010);

      const evenPorts: number[] = [];
      pr.forEach((port) => {
        if (port % 2 === 0) {
          evenPorts.push(port);
        }
      });

      expect(evenPorts).toEqual([8000, 8002, 8004, 8006, 8008, 8010]);
    });

    test("handles large range efficiently", () => {
      const pr = new PortRange();
      pr.addRange(1000, 2000);

      let count = 0;
      pr.forEach(() => {
        count++;
      });

      expect(count).toBe(1001); // 1000 to 2000 inclusive
    });
  });
});

describe("portRangeFromString", () => {
  describe("single ranges", () => {
    test("parses single port", () => {
      const pr = portRangeFromString("8080");
      expect(pr.has(8080)).toBe(true);
      expect(pr.has(8081)).toBe(false);
    });

    test("parses single range", () => {
      const pr = portRangeFromString("8000-8100");
      expect(pr.has(7999)).toBe(false);
      expect(pr.has(8000)).toBe(true);
      expect(pr.has(8050)).toBe(true);
      expect(pr.has(8100)).toBe(true);
      expect(pr.has(8101)).toBe(false);
    });
  });

  describe("multiple ranges", () => {
    test("parses multiple ports", () => {
      const pr = portRangeFromString("80,443,8080");
      expect(pr.has(80)).toBe(true);
      expect(pr.has(443)).toBe(true);
      expect(pr.has(8080)).toBe(true);
      expect(pr.has(81)).toBe(false);
    });

    test("parses multiple ranges", () => {
      const pr = portRangeFromString("80-81,443-444,8000-8002");
      expect(pr.has(80)).toBe(true);
      expect(pr.has(81)).toBe(true);
      expect(pr.has(443)).toBe(true);
      expect(pr.has(444)).toBe(true);
      expect(pr.has(8000)).toBe(true);
      expect(pr.has(8001)).toBe(true);
      expect(pr.has(8002)).toBe(true);
      expect(pr.has(82)).toBe(false);
      expect(pr.has(445)).toBe(false);
    });

    test("parses mixed ports and ranges", () => {
      const pr = portRangeFromString("80,443-444,8080");
      expect(pr.has(80)).toBe(true);
      expect(pr.has(443)).toBe(true);
      expect(pr.has(444)).toBe(true);
      expect(pr.has(8080)).toBe(true);
      expect(pr.has(81)).toBe(false);
    });
  });

  describe("whitespace handling", () => {
    test("handles leading spaces", () => {
      const pr = portRangeFromString("  8080-8090");
      expect(pr.has(8080)).toBe(true);
      expect(pr.has(8090)).toBe(true);
    });

    test("handles trailing spaces", () => {
      const pr = portRangeFromString("8080-8090  ");
      expect(pr.has(8080)).toBe(true);
      expect(pr.has(8090)).toBe(true);
    });

    test("handles spaces around commas", () => {
      const pr = portRangeFromString("80 , 443 , 8080");
      expect(pr.has(80)).toBe(true);
      expect(pr.has(443)).toBe(true);
      expect(pr.has(8080)).toBe(true);
    });

    test("handles spaces in ranges", () => {
      const pr = portRangeFromString("8000 - 8100");
      expect(pr.has(8000)).toBe(true);
      expect(pr.has(8100)).toBe(true);
    });

    test("handles mixed whitespace", () => {
      const pr = portRangeFromString("  80 - 81 , 443 - 444  ,  8080  ");
      expect(pr.has(80)).toBe(true);
      expect(pr.has(81)).toBe(true);
      expect(pr.has(443)).toBe(true);
      expect(pr.has(444)).toBe(true);
      expect(pr.has(8080)).toBe(true);
    });
  });

  describe("trailing comma handling", () => {
    test("handles single trailing comma", () => {
      const pr = portRangeFromString("8080,");
      expect(pr.has(8080)).toBe(true);
    });

    test("handles trailing comma with space", () => {
      const pr = portRangeFromString("8080, ");
      expect(pr.has(8080)).toBe(true);
    });

    test("handles multiple trailing commas", () => {
      const pr = portRangeFromString("8080,,");
      expect(pr.has(8080)).toBe(true);
    });

    test("handles trailing comma with ranges", () => {
      const pr = portRangeFromString("80-81,443-444,");
      expect(pr.has(80)).toBe(true);
      expect(pr.has(81)).toBe(true);
      expect(pr.has(443)).toBe(true);
      expect(pr.has(444)).toBe(true);
    });
  });

  describe("edge cases", () => {
    test("handles empty string", () => {
      const pr = portRangeFromString("");
      expect(pr.has(8080)).toBe(false);
    });

    test("handles only comma", () => {
      const pr = portRangeFromString(",");
      expect(pr.has(8080)).toBe(false);
    });

    test("handles only spaces", () => {
      const pr = portRangeFromString("   ");
      expect(pr.has(8080)).toBe(false);
    });

    test("handles port 0", () => {
      const pr = portRangeFromString("0");
      expect(pr.has(0)).toBe(true);
    });

    test("handles port 65535", () => {
      const pr = portRangeFromString("65535");
      expect(pr.has(65535)).toBe(true);
    });

    test("handles full range", () => {
      const pr = portRangeFromString("0-65535");
      expect(pr.has(0)).toBe(true);
      expect(pr.has(32767)).toBe(true);
      expect(pr.has(65535)).toBe(true);
    });
  });

  describe("error handling", () => {
    test("throws on invalid port number", () => {
      expect(() => portRangeFromString("abc")).toThrow(
        "Invalid port number: abc"
      );
    });

    test("throws on invalid range", () => {
      expect(() => portRangeFromString("80-abc")).toThrow(
        "Invalid port range: 80-abc"
      );
    });

    test("throws on port out of range (negative)", () => {
      expect(() => portRangeFromString("-1")).toThrow("Invalid port range");
    });

    test("throws on port out of range (too high)", () => {
      expect(() => portRangeFromString("65536")).toThrow(
        "Port numbers must be between 0 and 65535"
      );
    });

    test("throws on negative port in range", () => {
      expect(() => portRangeFromString("-1-10")).toThrow(
        "Invalid port range"
      );
    });

    test("throws when start > end", () => {
      expect(() => portRangeFromString("8080-8000")).toThrow(
        "Start port must be less than or equal to end port"
      );
    });

    test("throws on invalid range in list", () => {
      expect(() => portRangeFromString("80,abc,443")).toThrow(
        "Invalid port number: abc"
      );
    });
  });

  describe("real-world examples", () => {
    test("common web ports", () => {
      const pr = portRangeFromString("80,443,8080,8443");
      expect(pr.has(80)).toBe(true);
      expect(pr.has(443)).toBe(true);
      expect(pr.has(8080)).toBe(true);
      expect(pr.has(8443)).toBe(true);
      expect(pr.has(81)).toBe(false);
    });

    test("ephemeral port range", () => {
      const pr = portRangeFromString("49152-65535");
      expect(pr.has(49151)).toBe(false);
      expect(pr.has(49152)).toBe(true);
      expect(pr.has(60000)).toBe(true);
      expect(pr.has(65535)).toBe(true);
    });

    test("development ports", () => {
      const pr = portRangeFromString("3000-3010,5000-5010,8000-8010");
      expect(pr.has(3005)).toBe(true);
      expect(pr.has(5005)).toBe(true);
      expect(pr.has(8005)).toBe(true);
      expect(pr.has(4000)).toBe(false);
    });
  });
});
