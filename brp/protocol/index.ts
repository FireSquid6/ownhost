// Protocol for multiplexing TCP connections through a control channel
// Uses a simple binary format for efficiency

export enum MessageType {
  NEW_CONNECTION = 0x01,
  DATA = 0x02,
  CLOSE = 0x03,
}

export interface Message {
  type: MessageType;
  connectionId: number;
  data?: Uint8Array;
}

// Encode a message to bytes
export function encodeMessage(msg: Message): Uint8Array {
  const dataLen = msg.data?.length || 0;
  const buffer = new Uint8Array(9 + dataLen);
  const view = new DataView(buffer.buffer);

  // Message type (1 byte)
  view.setUint8(0, msg.type);

  // Connection ID (4 bytes)
  view.setUint32(1, msg.connectionId, true);

  // Data length (4 bytes)
  view.setUint32(5, dataLen, true);

  // Data (variable length)
  if (msg.data) {
    buffer.set(msg.data, 9);
  }

  return buffer;
}

// Decode messages from a stream
export class MessageDecoder {
  private buffer = new Uint8Array(0);

  // Add data to the internal buffer and return any complete messages
  decode(chunk: Uint8Array): Message[] {
    // Append new chunk to buffer
    const newBuffer = new Uint8Array(this.buffer.length + chunk.length);
    newBuffer.set(this.buffer);
    newBuffer.set(chunk, this.buffer.length);
    this.buffer = newBuffer;

    const messages: Message[] = [];

    // Try to extract complete messages
    while (this.buffer.length >= 9) {
      const view = new DataView(this.buffer.buffer, this.buffer.byteOffset);

      const type = view.getUint8(0);
      const connectionId = view.getUint32(1, true);
      const dataLen = view.getUint32(5, true);

      const totalLen = 9 + dataLen;

      // Check if we have the complete message
      if (this.buffer.length < totalLen) {
        break;
      }

      // Extract message
      const message: Message = {
        type,
        connectionId,
      };

      if (dataLen > 0) {
        message.data = this.buffer.slice(9, totalLen);
      }

      messages.push(message);

      // Remove processed message from buffer
      this.buffer = this.buffer.slice(totalLen);
    }

    return messages;
  }

  // Clear any buffered data
  reset() {
    this.buffer = new Uint8Array(0);
  }
}
