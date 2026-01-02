import { test, expect, describe } from "bun:test";
import {
  MessageType,
  encodeMessage,
  MessageDecoder,
  type Message,
} from "./index";

describe("Protocol", () => {
  describe("encodeMessage", () => {
    test("encodes OPEN_PORT message", () => {
      const msg: Message = {
        type: MessageType.OPEN_PORT,
        connectionId: 0,
        port: 8080,
      };

      const encoded = encodeMessage(msg);
      expect(encoded.length).toBe(11);

      const view = new DataView(encoded.buffer);
      expect(view.getUint8(0)).toBe(MessageType.OPEN_PORT);
      expect(view.getUint32(1, true)).toBe(0);
      expect(view.getUint16(5, true)).toBe(8080);
      expect(view.getUint32(7, true)).toBe(0);
    });

    test("encodes NEW_CONNECTION message", () => {
      const msg: Message = {
        type: MessageType.NEW_CONNECTION,
        connectionId: 123,
        port: 3000,
      };

      const encoded = encodeMessage(msg);
      expect(encoded.length).toBe(11);

      const view = new DataView(encoded.buffer);
      expect(view.getUint8(0)).toBe(MessageType.NEW_CONNECTION);
      expect(view.getUint32(1, true)).toBe(123);
      expect(view.getUint16(5, true)).toBe(3000);
      expect(view.getUint32(7, true)).toBe(0);
    });

    test("encodes DATA message with payload", () => {
      const data = new Uint8Array([1, 2, 3, 4, 5]);
      const msg: Message = {
        type: MessageType.DATA,
        connectionId: 456,
        port: 5000,
        data,
      };

      const encoded = encodeMessage(msg);
      expect(encoded.length).toBe(16); // 11 header + 5 data

      const view = new DataView(encoded.buffer);
      expect(view.getUint8(0)).toBe(MessageType.DATA);
      expect(view.getUint32(1, true)).toBe(456);
      expect(view.getUint16(5, true)).toBe(5000);
      expect(view.getUint32(7, true)).toBe(5);

      const payload = encoded.slice(11);
      expect(payload).toEqual(data);
    });

    test("encodes CLOSE message", () => {
      const msg: Message = {
        type: MessageType.CLOSE,
        connectionId: 789,
        port: 9000,
      };

      const encoded = encodeMessage(msg);
      expect(encoded.length).toBe(11);

      const view = new DataView(encoded.buffer);
      expect(view.getUint8(0)).toBe(MessageType.CLOSE);
      expect(view.getUint32(1, true)).toBe(789);
      expect(view.getUint16(5, true)).toBe(9000);
      expect(view.getUint32(7, true)).toBe(0);
    });

    test("encodes CLOSE_PORT message", () => {
      const msg: Message = {
        type: MessageType.CLOSE_PORT,
        connectionId: 0,
        port: 8080,
      };

      const encoded = encodeMessage(msg);
      expect(encoded.length).toBe(11);

      const view = new DataView(encoded.buffer);
      expect(view.getUint8(0)).toBe(MessageType.CLOSE_PORT);
      expect(view.getUint32(1, true)).toBe(0);
      expect(view.getUint16(5, true)).toBe(8080);
      expect(view.getUint32(7, true)).toBe(0);
    });

    test("encodes DATA message with large payload", () => {
      const data = new Uint8Array(10000);
      for (let i = 0; i < data.length; i++) {
        data[i] = i % 256;
      }

      const msg: Message = {
        type: MessageType.DATA,
        connectionId: 999,
        port: 65535,
        data,
      };

      const encoded = encodeMessage(msg);
      expect(encoded.length).toBe(10011); // 11 header + 10000 data

      const view = new DataView(encoded.buffer);
      expect(view.getUint8(0)).toBe(MessageType.DATA);
      expect(view.getUint32(1, true)).toBe(999);
      expect(view.getUint16(5, true)).toBe(65535);
      expect(view.getUint32(7, true)).toBe(10000);

      const payload = encoded.slice(11);
      expect(payload).toEqual(data);
    });
  });

  describe("MessageDecoder", () => {
    test("decodes single message", () => {
      const msg: Message = {
        type: MessageType.NEW_CONNECTION,
        connectionId: 123,
        port: 3000,
      };

      const encoded = encodeMessage(msg);
      const decoder = new MessageDecoder();
      const messages = decoder.decode(encoded);

      expect(messages.length).toBe(1);
      expect(messages[0].type).toBe(MessageType.NEW_CONNECTION);
      expect(messages[0].connectionId).toBe(123);
      expect(messages[0].port).toBe(3000);
      expect(messages[0].data).toBeUndefined();
    });

    test("decodes DATA message with payload", () => {
      const data = new Uint8Array([10, 20, 30, 40, 50]);
      const msg: Message = {
        type: MessageType.DATA,
        connectionId: 456,
        port: 5000,
        data,
      };

      const encoded = encodeMessage(msg);
      const decoder = new MessageDecoder();
      const messages = decoder.decode(encoded);

      expect(messages.length).toBe(1);
      expect(messages[0].type).toBe(MessageType.DATA);
      expect(messages[0].connectionId).toBe(456);
      expect(messages[0].port).toBe(5000);
      expect(messages[0].data).toEqual(data);
    });

    test("decodes multiple messages in single chunk", () => {
      const msg1: Message = {
        type: MessageType.OPEN_PORT,
        connectionId: 0,
        port: 8080,
      };

      const msg2: Message = {
        type: MessageType.NEW_CONNECTION,
        connectionId: 1,
        port: 8080,
      };

      const msg3: Message = {
        type: MessageType.DATA,
        connectionId: 1,
        port: 8080,
        data: new Uint8Array([1, 2, 3]),
      };

      const encoded1 = encodeMessage(msg1);
      const encoded2 = encodeMessage(msg2);
      const encoded3 = encodeMessage(msg3);

      const combined = new Uint8Array(
        encoded1.length + encoded2.length + encoded3.length
      );
      combined.set(encoded1, 0);
      combined.set(encoded2, encoded1.length);
      combined.set(encoded3, encoded1.length + encoded2.length);

      const decoder = new MessageDecoder();
      const messages = decoder.decode(combined);

      expect(messages.length).toBe(3);

      expect(messages[0].type).toBe(MessageType.OPEN_PORT);
      expect(messages[0].connectionId).toBe(0);
      expect(messages[0].port).toBe(8080);

      expect(messages[1].type).toBe(MessageType.NEW_CONNECTION);
      expect(messages[1].connectionId).toBe(1);
      expect(messages[1].port).toBe(8080);

      expect(messages[2].type).toBe(MessageType.DATA);
      expect(messages[2].connectionId).toBe(1);
      expect(messages[2].port).toBe(8080);
      expect(messages[2].data).toEqual(new Uint8Array([1, 2, 3]));
    });

    test("handles partial messages", () => {
      const msg: Message = {
        type: MessageType.DATA,
        connectionId: 100,
        port: 4000,
        data: new Uint8Array([1, 2, 3, 4, 5]),
      };

      const encoded = encodeMessage(msg);

      const decoder = new MessageDecoder();

      // Send first 8 bytes (partial header)
      let messages = decoder.decode(encoded.slice(0, 8));
      expect(messages.length).toBe(0);

      // Send rest of header and part of data
      messages = decoder.decode(encoded.slice(8, 13));
      expect(messages.length).toBe(0);

      // Send remaining data
      messages = decoder.decode(encoded.slice(13));
      expect(messages.length).toBe(1);
      expect(messages[0].type).toBe(MessageType.DATA);
      expect(messages[0].connectionId).toBe(100);
      expect(messages[0].port).toBe(4000);
      expect(messages[0].data).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
    });

    test("handles partial message followed by complete message", () => {
      const msg1: Message = {
        type: MessageType.DATA,
        connectionId: 1,
        port: 3000,
        data: new Uint8Array([1, 2, 3, 4, 5]),
      };

      const msg2: Message = {
        type: MessageType.CLOSE,
        connectionId: 1,
        port: 3000,
      };

      const encoded1 = encodeMessage(msg1);
      const encoded2 = encodeMessage(msg2);

      const decoder = new MessageDecoder();

      // Send partial first message
      let messages = decoder.decode(encoded1.slice(0, 10));
      expect(messages.length).toBe(0);

      // Send rest of first message and complete second message
      const combined = new Uint8Array(
        encoded1.length - 10 + encoded2.length
      );
      combined.set(encoded1.slice(10), 0);
      combined.set(encoded2, encoded1.length - 10);

      messages = decoder.decode(combined);
      expect(messages.length).toBe(2);

      expect(messages[0].type).toBe(MessageType.DATA);
      expect(messages[0].connectionId).toBe(1);
      expect(messages[0].port).toBe(3000);
      expect(messages[0].data).toEqual(new Uint8Array([1, 2, 3, 4, 5]));

      expect(messages[1].type).toBe(MessageType.CLOSE);
      expect(messages[1].connectionId).toBe(1);
      expect(messages[1].port).toBe(3000);
    });

    test("reset clears internal buffer", () => {
      const msg: Message = {
        type: MessageType.DATA,
        connectionId: 1,
        port: 3000,
        data: new Uint8Array([1, 2, 3, 4, 5]),
      };

      const encoded = encodeMessage(msg);
      const decoder = new MessageDecoder();

      // Send partial message
      decoder.decode(encoded.slice(0, 8));

      // Reset decoder
      decoder.reset();

      // Send complete message
      const messages = decoder.decode(encoded);
      expect(messages.length).toBe(1);
      expect(messages[0].type).toBe(MessageType.DATA);
    });

    test("handles empty chunk", () => {
      const decoder = new MessageDecoder();
      const messages = decoder.decode(new Uint8Array(0));
      expect(messages.length).toBe(0);
    });
  });

  describe("round-trip encoding/decoding", () => {
    test("all message types", () => {
      const testMessages: Message[] = [
        {
          type: MessageType.OPEN_PORT,
          connectionId: 0,
          port: 8080,
        },
        {
          type: MessageType.NEW_CONNECTION,
          connectionId: 1,
          port: 8080,
        },
        {
          type: MessageType.DATA,
          connectionId: 1,
          port: 8080,
          data: new Uint8Array([72, 101, 108, 108, 111]), // "Hello"
        },
        {
          type: MessageType.CLOSE,
          connectionId: 1,
          port: 8080,
        },
        {
          type: MessageType.CLOSE_PORT,
          connectionId: 0,
          port: 8080,
        },
      ];

      const decoder = new MessageDecoder();

      for (const originalMsg of testMessages) {
        const encoded = encodeMessage(originalMsg);
        const decoded = decoder.decode(encoded);

        expect(decoded.length).toBe(1);
        expect(decoded[0].type).toBe(originalMsg.type);
        expect(decoded[0].connectionId).toBe(originalMsg.connectionId);
        expect(decoded[0].port).toBe(originalMsg.port);

        if (originalMsg.data) {
          expect(decoded[0].data).toEqual(originalMsg.data);
        } else {
          expect(decoded[0].data).toBeUndefined();
        }
      }
    });
  });
});
