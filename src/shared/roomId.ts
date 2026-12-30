/**
 * Every board has two links.
 *
 * The edit link holds a random key. The view link holds the room id, a one-way hash of that key: it is enough to find
 * the board, and useless for working out the key. The server stores boards under the room id, so neither its files
 * nor its logs contain anything that lets somebody edit.
 */
import { toHexString } from "lib0/buffer";
import { digest } from "lib0/hash/sha256";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"; // no 0/O, 1/l/I

/** Letters from the crypto RNG. `crypto.randomUUID` would be shorter, but browsers hide it on plain http pages. */
export function randomId(length: number): string {
  let id = "";
  while (id.length < length) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0]! & 63;
    if (byte < ALPHABET.length) id += ALPHABET[byte]; // skip, never wrap: wrapping would bias the first letters
  }
  return id;
}

/** About 93 random bits, which is all that protects a board. */
export const createKey = () => randomId(16);

/** Strict, so that somebody with a link that was cut off hears about it instead of getting an empty board. */
export const isKey = (value: string) => /^[A-Za-z0-9]{16}$/.test(value);

/** Also the name of the board's file, so it must not depend on capitals: Windows and macOS ignore those. */
export const roomIdOf = (key: string) => toHexString(digest(new TextEncoder().encode(`phan:${key}`)).subarray(0, 16));

export const isRoomId = (value: string) => /^[0-9a-f]{32}$/.test(value);
