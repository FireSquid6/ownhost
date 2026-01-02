// Protocol for multiplexing TCP connections through a control channel
// Uses a simple binary format for efficiency

export enum MessageType {
  OPEN_PORT = 0x00,
  NEW_CONNECTION = 0x01,
  DATA = 0x02,
  CLOSE_PORT = 0x03,
}

export interface Message {
  type: MessageType;
  connectionId: number;
  port: number;
  data?: Uint8Array;
}

export function encodeMessage(msg: Message): Uint8Array {
  const dataLen = msg.data?.length || 0;
  const buffer = new Uint8Array(11 + dataLen);
  const view = new DataView(buffer.buffer);

  view.setUint8(0, msg.type);

  view.setUint32(1, msg.connectionId, true);

  view.setUint16(5, msg.port, true);

  view.setUint32(7, dataLen, true);

  if (msg.data) {
    buffer.set(msg.data, 11);
  }

  return buffer;
}

export class MessageDecoder {
  private buffer = new Uint8Array(0);

  decode(chunk: Uint8Array): Message[] {
    const newBuffer = new Uint8Array(this.buffer.length + chunk.length);
    newBuffer.set(this.buffer);
    newBuffer.set(chunk, this.buffer.length);
    this.buffer = newBuffer;

    const messages: Message[] = [];

    while (this.buffer.length >= 11) {
      const view = new DataView(this.buffer.buffer, this.buffer.byteOffset);

      const type = view.getUint8(0);
      const connectionId = view.getUint32(1, true);
      const port = view.getUint16(5, true);
      const dataLen = view.getUint32(7, true);

      const totalLen = 11 + dataLen;

      if (this.buffer.length < totalLen) {
        break;
      }

      const message: Message = {
        type,
        connectionId,
        port,
      };

      if (dataLen > 0) {
        message.data = this.buffer.slice(11, totalLen);
      }

      messages.push(message);

      this.buffer = this.buffer.slice(totalLen);
    }

    return messages;
  }

  reset() {
    this.buffer = new Uint8Array(0);
  }
}
