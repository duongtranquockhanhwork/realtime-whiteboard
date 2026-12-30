/** Elements as text, for the clipboard, for files, and for copying a whole board. */
import { fromBase64, toBase64 } from "lib0/buffer";
import * as Y from "yjs";
import { fromShared, toShared, type MeasureText } from "./schema";
import type { BoardElement, NewElement } from "./types";

const MAX_ELEMENTS = 5000;

export interface BoardFile {
  title: string;
  elements: BoardElement[];
}

export function writeBoardFile({ title, elements }: BoardFile): string {
  const packed = elements.map(({ image, label: _derived, ...rest }) => (image ? { ...rest, image: toBase64(image) } : rest));
  return JSON.stringify({ app: "phan", version: 1, title, elements: packed });
}

/**
 * Null if this is not a board file. Elements are put into a scratch document and read back, so a file or a clipboard
 * goes through exactly the checks that protect a board from the network.
 */
export function readBoardFile(json: string, measure: MeasureText): BoardFile | null {
  let file: { app?: unknown; title?: unknown; elements?: unknown };
  try {
    file = JSON.parse(json);
  } catch {
    return null;
  }
  if (file?.app !== "phan" || !Array.isArray(file.elements)) return null;
  const scratch = new Y.Doc().getMap("elements");
  const elements = file.elements.slice(0, MAX_ELEMENTS).flatMap((packed) => {
    try {
      const { id, z, text, points, image, ...rest } = packed;
      const element: NewElement = { ...rest, text: String(text ?? ""), points, image: image ? fromBase64(image) : null };
      scratch.set(String(id), toShared(element, z));
      return fromShared(String(id), scratch.get(String(id)), measure) ?? [];
    } catch {
      return []; // one broken element should not cost the others
    }
  });
  scratch.doc!.destroy();
  return { title: typeof file.title === "string" ? file.title : "", elements };
}
