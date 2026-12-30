/**
 * Big messages travel in parts.
 *
 * A browser learns about a WebSocket message only once all of it has arrived. On a slow network, a board full of
 * photos would therefore look exactly like a dead connection. With parts, every one that arrives is a sign of life,
 * and the server confirms each one, so that a slow upload shows them too.
 */
import { Kind } from "./protocol";

const PART_BYTES = 64 * 1024;
const HEADER = 2;
export const MAX_FRAME_BYTES = PART_BYTES + HEADER;

/** What to send for one encoded message: itself if it is small, otherwise its parts. */
export function split(message: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer>[] {
  if (message.length <= PART_BYTES) return [message];
  const frames: Uint8Array<ArrayBuffer>[] = [];
  for (let at = 0; at < message.length; at += PART_BYTES) {
    const piece = message.subarray(at, at + PART_BYTES);
    const more = at + PART_BYTES < message.length;
    const frame = new Uint8Array(HEADER + piece.length);
    frame.set([Kind.Part, more ? 1 : 0]);
    frame.set(piece, HEADER);
    frames.push(frame);
  }
  return frames;
}

/** Puts together what one connection receives. */
export class PartReader {
  private pieces: Uint8Array[] = [];
  /** Bytes of the unfinished message. */
  length = 0;

  constructor(private readonly maxBytes = Infinity) {}

  /** Returns the whole message, or null while something is missing. Throws if it gets too big. */
  add(frame: Uint8Array): Uint8Array | null {
    if (frame[0] !== Kind.Part) return frame;
    const piece = frame.subarray(HEADER);
    this.pieces.push(piece);
    this.length += piece.length;
    if (this.length > this.maxBytes) throw new Error("Message too big");
    if (frame[1] === 1) return null;
    const whole = new Uint8Array(this.length);
    let at = 0;
    for (const each of this.pieces) {
      whole.set(each, at);
      at += each.length;
    }
    this.pieces = [];
    this.length = 0;
    return whole;
  }
}
