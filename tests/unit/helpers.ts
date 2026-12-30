import * as Y from "yjs";
import { Board } from "../../src/board/board";
import type { BoardElement } from "../../src/board/types";

export const element = (fields: Partial<BoardElement>): BoardElement => ({
  id: "a", type: "rect", x: 0, y: 0, w: 100, h: 100, z: "a0", color: "ink", fill: "none", size: 2,
  text: "", fontSize: 24, points: [], sx: 1, sy: 1, from: null, to: null, label: null, image: null, ...fields,
});

/** Two people with a copy each. `sync` gives both what the other has done. */
export function pair() {
  const a = new Board(new Y.Doc());
  const b = new Board(new Y.Doc());
  const sync = () => {
    const forA = Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc));
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)));
    Y.applyUpdate(a.doc, forA);
  };
  return { a, b, sync };
}

/** Runs a change as one undo step of its own. */
export const step = <T>(board: Board, change: () => T): T => {
  board.checkpoint();
  return change();
};
