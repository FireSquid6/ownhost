// Protocol for multiplexing TCP connections through a control channel
// Uses a simple binary format for efficiency

export enum MessageType {
  OPEN_PORT = 0x00,
  NEW_CONNECTION = 0x01,
  DATA = 0x02,
  CLOSE_PORT = 0x03,
  CLOSED_CONNECTION = 0x04,
  ERROR = 0x05,
}

export type Message =
  | {
      type: MessageType.OPEN_PORT;
      port: number;
      authToken?: string;
    }
  | {
      type: MessageType.NEW_CONNECTION;
      port: number;
      connectionId: number;
    }
  | {
      type: MessageType.DATA;
      port: number;
      connectionId: number;
      data: Uint8Array;
    }
  | {
      type: MessageType.CLOSE_PORT;
      port: number;
    }
  | {
      type: MessageType.CLOSED_CONNECTION;
      port: number;
      connectionId: number;
    }
  | {
      type: MessageType.ERROR;
      reason: string;
    };

export function encodeMessage(msg: Message): Uint8Array {
  switch (msg.type) {
    case MessageType.OPEN_PORT: {
      // Format: [type:1][port:2][hasToken:1][tokenLen:4][token:N]
      if (msg.authToken) {
        const encoder = new TextEncoder();
        const tokenBytes = encoder.encode(msg.authToken);
        const buffer = new Uint8Array(8 + tokenBytes.length);
        const view = new DataView(buffer.buffer);
        view.setUint8(0, msg.type);
        view.setUint16(1, msg.port, true);
        view.setUint8(3, 1); // hasToken = 1
        view.setUint32(4, tokenBytes.length, true);
        buffer.set(tokenBytes, 8);
        return buffer;
      } else {
        // Format: [type:1][port:2][hasToken:1]
        const buffer = new Uint8Array(4);
        const view = new DataView(buffer.buffer);
        view.setUint8(0, msg.type);
        view.setUint16(1, msg.port, true);
        view.setUint8(3, 0); // hasToken = 0
        return buffer;
      }
    }

    case MessageType.CLOSE_PORT: {
      // Format: [type:1][port:2]
      const buffer = new Uint8Array(3);
      const view = new DataView(buffer.buffer);
      view.setUint8(0, msg.type);
      view.setUint16(1, msg.port, true);
      return buffer;
    }

    case MessageType.NEW_CONNECTION:
    case MessageType.CLOSED_CONNECTION: {
      // Format: [type:1][port:2][connectionId:4]
      const buffer = new Uint8Array(7);
      const view = new DataView(buffer.buffer);
      view.setUint8(0, msg.type);
      view.setUint16(1, msg.port, true);
      view.setUint32(3, msg.connectionId, true);
      return buffer;
    }

    case MessageType.DATA: {
      // Format: [type:1][port:2][connectionId:4][dataLen:4][data:N]
      const dataLen = msg.data.length;
      const buffer = new Uint8Array(11 + dataLen);
      const view = new DataView(buffer.buffer);
      view.setUint8(0, msg.type);
      view.setUint16(1, msg.port, true);
      view.setUint32(3, msg.connectionId, true);
      view.setUint32(7, dataLen, true);
      buffer.set(msg.data, 11);
      return buffer;
    }

    case MessageType.ERROR: {
      // Format: [type:1][reasonLen:4][reason:N]
      const encoder = new TextEncoder();
      const reasonBytes = encoder.encode(msg.reason);
      const buffer = new Uint8Array(5 + reasonBytes.length);
      const view = new DataView(buffer.buffer);
      view.setUint8(0, msg.type);
      view.setUint32(1, reasonBytes.length, true);
      buffer.set(reasonBytes, 5);
      return buffer;
    }
  }
}

export class MessageDecoder {
  private buffer = new Uint8Array(0);

  decode(chunk: Uint8Array): Message[] {
    const newBuffer = new Uint8Array(this.buffer.length + chunk.length);
    newBuffer.set(this.buffer);
    newBuffer.set(chunk, this.buffer.length);
    this.buffer = newBuffer;

    const messages: Message[] = [];

    while (this.buffer.length >= 3) {
      const view = new DataView(this.buffer.buffer, this.buffer.byteOffset);
      const type = view.getUint8(0) as MessageType;

      if (type === MessageType.OPEN_PORT) {
        // Format: [type:1][port:2][hasToken:1][tokenLen:4][token:N]
        if (this.buffer.length < 4) break;

        const port = view.getUint16(1, true);
        const hasToken = view.getUint8(3);

        if (hasToken === 1) {
          // Has auth token
          if (this.buffer.length < 8) break;

          const tokenLen = view.getUint32(4, true);
          const totalLen = 8 + tokenLen;

          if (this.buffer.length < totalLen) break;

          const decoder = new TextDecoder();
          const tokenBytes = this.buffer.slice(8, totalLen);
          const authToken = decoder.decode(tokenBytes);
          messages.push({ type, port, authToken });
          this.buffer = this.buffer.slice(totalLen);
        } else {
          // No auth token
          messages.push({ type, port });
          this.buffer = this.buffer.slice(4);
        }
      } else if (type === MessageType.CLOSE_PORT) {
        // Format: [type:1][port:2]
        if (this.buffer.length < 3) break;

        const port = view.getUint16(1, true);
        messages.push({ type, port });
        this.buffer = this.buffer.slice(3);
      } else if (
        type === MessageType.NEW_CONNECTION ||
        type === MessageType.CLOSED_CONNECTION
      ) {
        // Format: [type:1][port:2][connectionId:4]
        if (this.buffer.length < 7) break;

        const port = view.getUint16(1, true);
        const connectionId = view.getUint32(3, true);
        messages.push({ type, port, connectionId });
        this.buffer = this.buffer.slice(7);
      } else if (type === MessageType.DATA) {
        // Format: [type:1][port:2][connectionId:4][dataLen:4][data:N]
        if (this.buffer.length < 11) break;

        const port = view.getUint16(1, true);
        const connectionId = view.getUint32(3, true);
        const dataLen = view.getUint32(7, true);
        const totalLen = 11 + dataLen;

        if (this.buffer.length < totalLen) break;

        const data = this.buffer.slice(11, totalLen);
        messages.push({ type, port, connectionId, data });
        this.buffer = this.buffer.slice(totalLen);
      } else if (type === MessageType.ERROR) {
        // Format: [type:1][reasonLen:4][reason:N]
        if (this.buffer.length < 5) break;

        const reasonLen = view.getUint32(1, true);
        const totalLen = 5 + reasonLen;

        if (this.buffer.length < totalLen) break;

        const decoder = new TextDecoder();
        const reasonBytes = this.buffer.slice(5, totalLen);
        const reason = decoder.decode(reasonBytes);
        messages.push({ type, reason });
        this.buffer = this.buffer.slice(totalLen);
      } else {
        // Unknown message type - skip this byte and try again
        this.buffer = this.buffer.slice(1);
      }
    }

    return messages;
  }

  reset() {
    this.buffer = new Uint8Array(0);
  }
}
