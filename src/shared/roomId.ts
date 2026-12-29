const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"; // no 0/O, 1/l/I
const LENGTH = 16;

/** The id is the only key to a board, so it comes from the crypto RNG (about 93 bits). */
export function createRoomId(): string {
  let id = "";
  while (id.length < LENGTH) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0]! & 63;
    if (byte < ALPHABET.length) id += ALPHABET[byte]; // skip, never wrap: wrapping would bias the first letters
  }
  return id;
}

/** Also what keeps a room id safe to use as a file name. */
export const isRoomId = (value: string) => /^[A-Za-z0-9_-]{6,64}$/.test(value);
