import { test, expect, describe } from "bun:test";
import type {
  RegisterPortsMessage,
  PortAllocatedMessage,
  PortDeniedMessage,
  NewConnectionMessage,
  DataMessage,
  CloseMessage,
} from "./protocol";
import {
  MessageType,
  encodeMessage,
  decodeMessage,
} from "./protocol";

describe("Protocol", () => {
  describe("RegisterPortsMessage", () => {
    test("encodes and decodes correctly", () => {
      const msg: RegisterPortsMessage = {
        type: MessageType.REGISTER_PORTS,
        ports: [3000, 3001, 3002],
      };

      const encoded = encodeMessage(msg);
      const decoded = decodeMessage(encoded.slice(4));

      expect(decoded).toEqual(msg);
    });
  });

  describe("PortAllocatedMessage", () => {
    test("encodes and decodes correctly", () => {
      const msg: PortAllocatedMessage = {
        type: MessageType.PORT_ALLOCATED,
        port: 3000,
      };

      const encoded = encodeMessage(msg);
      const decoded = decodeMessage(encoded.slice(4));

      expect(decoded).toEqual(msg);
    });
  });

  describe("PortDeniedMessage", () => {
    test("encodes and decodes correctly", () => {
      const msg: PortDeniedMessage = {
        type: MessageType.PORT_DENIED,
        port: 3000,
        reason: "Port already allocated",
      };

      const encoded = encodeMessage(msg);
      const decoded = decodeMessage(encoded.slice(4));

      expect(decoded).toEqual(msg);
    });
  });

  describe("NewConnectionMessage", () => {
    test("encodes and decodes correctly", () => {
      const msg: NewConnectionMessage = {
        type: MessageType.NEW_CONNECTION,
        connectionId: "test-conn-id-123",
        port: 3000,
      };

      const encoded = encodeMessage(msg);
      const decoded = decodeMessage(encoded.slice(4));

      expect(decoded).toEqual(msg);
    });
  });

  describe("DataMessage", () => {
    test("encodes and decodes correctly with binary data", () => {
      const testData = new Uint8Array([1, 2, 3, 4, 5, 255, 0, 128]);
      const msg: DataMessage = {
        type: MessageType.DATA,
        connectionId: "test-conn-id-123",
        port: 3000,
        data: testData,
      };

      const encoded = encodeMessage(msg);
      const decoded = decodeMessage(encoded.slice(4)) as DataMessage;

      expect(decoded.type).toBe(msg.type);
      expect(decoded.connectionId).toBe(msg.connectionId);
      expect(decoded.port).toBe(msg.port);
      expect(decoded.data).toEqual(testData);
    });

    test("encodes and decodes correctly with text data", () => {
      const encoder = new TextEncoder();
      const testData = encoder.encode("Hello, World!");
      const msg: DataMessage = {
        type: MessageType.DATA,
        connectionId: "test-conn-id-456",
        port: 3001,
        data: testData,
      };

      const encoded = encodeMessage(msg);
      const decoded = decodeMessage(encoded.slice(4)) as DataMessage;

      const decoder = new TextDecoder();
      expect(decoder.decode(decoded.data)).toBe("Hello, World!");
    });
  });

  describe("CloseMessage", () => {
    test("encodes and decodes correctly", () => {
      const msg: CloseMessage = {
        type: MessageType.CLOSE,
        connectionId: "test-conn-id-789",
        port: 3002,
      };

      const encoded = encodeMessage(msg);
      const decoded = decodeMessage(encoded.slice(4));

      expect(decoded).toEqual(msg);
    });
  });

  describe("Message framing", () => {
    test("includes length prefix", () => {
      const msg: PortAllocatedMessage = {
        type: MessageType.PORT_ALLOCATED,
        port: 3000,
      };

      const encoded = encodeMessage(msg);
      const length = new DataView(encoded.buffer).getUint32(0, false);

      expect(encoded.length).toBe(4 + length);
    });

    test("handles multiple messages in sequence", () => {
      const msg1: PortAllocatedMessage = {
        type: MessageType.PORT_ALLOCATED,
        port: 3000,
      };

      const msg2: NewConnectionMessage = {
        type: MessageType.NEW_CONNECTION,
        connectionId: "conn-1",
        port: 3000,
      };

      const msg3: CloseMessage = {
        type: MessageType.CLOSE,
        connectionId: "conn-1",
        port: 3000,
      };

      const encoded1 = encodeMessage(msg1);
      const encoded2 = encodeMessage(msg2);
      const encoded3 = encodeMessage(msg3);

      const decoded1 = decodeMessage(encoded1.slice(4));
      const decoded2 = decodeMessage(encoded2.slice(4));
      const decoded3 = decodeMessage(encoded3.slice(4));

      expect(decoded1).toEqual(msg1);
      expect(decoded2).toEqual(msg2);
      expect(decoded3).toEqual(msg3);
    });
  });
});
