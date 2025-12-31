import { z } from "zod";

export enum MessageType {
  REGISTER_PORTS = "REGISTER_PORTS",
  PORT_ALLOCATED = "PORT_ALLOCATED",
  PORT_DENIED = "PORT_DENIED",
  DATA = "DATA",
  CLOSE = "CLOSE",
  NEW_CONNECTION = "NEW_CONNECTION",
}

// Zod schemas for each message type
export const RegisterPortsMessageSchema = z.object({
  type: z.literal(MessageType.REGISTER_PORTS),
  ports: z.array(z.number().int().positive()),
});

export const PortAllocatedMessageSchema = z.object({
  type: z.literal(MessageType.PORT_ALLOCATED),
  port: z.number().int().positive(),
});

export const PortDeniedMessageSchema = z.object({
  type: z.literal(MessageType.PORT_DENIED),
  port: z.number().int().positive(),
  reason: z.string(),
});

export const NewConnectionMessageSchema = z.object({
  type: z.literal(MessageType.NEW_CONNECTION),
  connectionId: z.string().uuid(),
  port: z.number().int().positive(),
});

export const DataMessageSchema = z.object({
  type: z.literal(MessageType.DATA),
  connectionId: z.string().uuid(),
  port: z.number().int().positive(),
  data: z.array(z.number()), // Will be converted to/from Uint8Array
});

export const CloseMessageSchema = z.object({
  type: z.literal(MessageType.CLOSE),
  connectionId: z.string().uuid(),
  port: z.number().int().positive(),
});

// Union schema for all message types
export const MessageSchema = z.discriminatedUnion("type", [
  RegisterPortsMessageSchema,
  PortAllocatedMessageSchema,
  PortDeniedMessageSchema,
  NewConnectionMessageSchema,
  DataMessageSchema,
  CloseMessageSchema,
]);

// TypeScript types inferred from Zod schemas
export type RegisterPortsMessage = z.infer<typeof RegisterPortsMessageSchema>;
export type PortAllocatedMessage = z.infer<typeof PortAllocatedMessageSchema>;
export type PortDeniedMessage = z.infer<typeof PortDeniedMessageSchema>;
export type NewConnectionMessage = z.infer<typeof NewConnectionMessageSchema>;
export type DataMessage = Omit<z.infer<typeof DataMessageSchema>, "data"> & { data: Uint8Array };
export type CloseMessage = z.infer<typeof CloseMessageSchema>;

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
