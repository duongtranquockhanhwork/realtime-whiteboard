/** Images are stored as files inside the board and have to be decoded once before they can be painted. */
import type { BoardElement } from "../../board/types";

const bitmaps = new WeakMap<Uint8Array, ImageBitmap>();
const decoding = new WeakMap<Uint8Array, Promise<void>>();
const listeners = new Set<() => void>();

export function onBitmapReady(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Null while the image is being decoded, and for ever if somebody put something else in its place. */
export function bitmapOf(image: Uint8Array): ImageBitmap | null {
  void decode(image);
  return bitmaps.get(image) ?? null;
}

/** Waits until everything that can be decoded has been, for pictures that are painted only once. */
export const decodeAll = (elements: readonly BoardElement[]) => Promise.all(elements.map((el) => el.image && decode(el.image)));

function decode(image: Uint8Array): Promise<void> {
  let done = decoding.get(image);
  if (!done) {
    done = createImageBitmap(new Blob([image as Uint8Array<ArrayBuffer>])).then(
      (bitmap) => {
        bitmaps.set(image, bitmap);
        listeners.forEach((listener) => listener());
      },
      () => {},
    );
    decoding.set(image, done);
  }
  return done;
}
