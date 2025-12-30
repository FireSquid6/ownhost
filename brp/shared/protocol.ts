export enum MessageType {
  REGISTER_PORTS = "REGISTER_PORTS",
  PORT_ALLOCATED = "PORT_ALLOCATED",
  PORT_DENIED = "PORT_DENIED",
  DATA = "DATA",
  CLOSE = "CLOSE",
  NEW_CONNECTION = "NEW_CONNECTION",
}

export interface RegisterPortsMessage {
  type: MessageType.REGISTER_PORTS;
  ports: number[];
}

export interface PortAllocatedMessage {
  type: MessageType.PORT_ALLOCATED;
  port: number;
}

export interface PortDeniedMessage {
  type: MessageType.PORT_DENIED;
  port: number;
  reason: string;
}

export interface NewConnectionMessage {
  type: MessageType.NEW_CONNECTION;
  connectionId: string;
  port: number;
}

export interface DataMessage {
  type: MessageType.DATA;
  connectionId: string;
  port: number;
  data: Uint8Array;
}

export interface CloseMessage {
  type: MessageType.CLOSE;
  connectionId: string;
  port: number;
}

export type Message =
  | RegisterPortsMessage
  | PortAllocatedMessage
  | PortDeniedMessage
  | NewConnectionMessage
  | DataMessage
  | CloseMessage;

export function encodeMessage(msg: Message): Uint8Array {
  const json = JSON.stringify({
    ...msg,
    data: msg.type === MessageType.DATA ? Array.from(msg.data) : undefined,
  });
  const encoder = new TextEncoder();
  const jsonBytes = encoder.encode(json);
  const length = jsonBytes.length;
  const buffer = new Uint8Array(4 + length);
  new DataView(buffer.buffer).setUint32(0, length, false);
  buffer.set(jsonBytes, 4);
  return buffer;
}

export function decodeMessage(buffer: Uint8Array): Message {
  const decoder = new TextDecoder();
  const json = decoder.decode(buffer);
  const obj = JSON.parse(json);

  if (obj.type === MessageType.DATA && obj.data) {
    obj.data = new Uint8Array(obj.data);
  }

  return obj as Message;
}
