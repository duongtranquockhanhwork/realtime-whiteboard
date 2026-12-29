/**
 * Wire protocol. Every WebSocket frame is binary: one kind byte, then a payload.
 *
 *   SyncRequest  state vector   "this is what I have, send me the rest"
 *   SyncReply    Yjs update     the answer to a SyncRequest
 *   Update       Yjs update     one live change
 *   Awareness    awareness diff cursors, names, selections (never stored)
 *   Checkpoint   varuint        "tell me when everything I sent before this is on disk"
 *   Ack          varuint        the server's answer to a Checkpoint
 */
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";

export const Kind = {
  SyncRequest: 0,
  SyncReply: 1,
  Update: 2,
  Awareness: 3,
  Checkpoint: 4,
  Ack: 5,
} as const;

export type Message =
  | { kind: typeof Kind.SyncRequest | typeof Kind.SyncReply | typeof Kind.Update | typeof Kind.Awareness; body: Uint8Array }
  | { kind: typeof Kind.Checkpoint | typeof Kind.Ack; seq: number };

/** Close codes the client must not retry after: trying again would fail the same way. */
export const CloseCode = {
  BadMessage: 4400,
  RoomFull: 4413,
  /** Retryable: the client was too fast or too slow and should back off. */
  RateLimited: 4429,
  TooSlow: 4408,
} as const;

export const isFatalClose = (code: number) => code === CloseCode.BadMessage || code === CloseCode.RoomFull;

export function encodeMessage(message: Message): Uint8Array<ArrayBuffer> {
  const encoder = encoding.createEncoder();
  encoding.writeUint8(encoder, message.kind);
  if ("seq" in message) encoding.writeVarUint(encoder, message.seq);
  else encoding.writeVarUint8Array(encoder, message.body);
  return encoding.toUint8Array(encoder) as Uint8Array<ArrayBuffer>;
}

/** Throws on anything that is not exactly one well-formed message. */
export function decodeMessage(data: Uint8Array): Message {
  const decoder = decoding.createDecoder(data);
  const kind = decoding.readUint8(decoder);
  let message: Message;
  switch (kind) {
    case Kind.SyncRequest:
    case Kind.SyncReply:
    case Kind.Update:
    case Kind.Awareness:
      message = { kind, body: decoding.readVarUint8Array(decoder) };
      break;
    case Kind.Checkpoint:
    case Kind.Ack:
      message = { kind, seq: decoding.readVarUint(decoder) };
      break;
    default:
      throw new Error(`Unknown message kind ${kind}`);
  }
  if (decoding.hasContent(decoder)) throw new Error("Trailing bytes after message");
  return message;
}

/** The client ids an awareness diff speaks for. */
export function awarenessClients(body: Uint8Array): number[] {
  const decoder = decoding.createDecoder(body);
  const count = decoding.readVarUint(decoder);
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    ids.push(decoding.readVarUint(decoder));
    decoding.readVarUint(decoder); // clock
    decoding.readVarString(decoder); // state
  }
  return ids;
}
