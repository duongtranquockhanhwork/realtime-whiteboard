import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { Board } from "../../src/board/board";
import { readBoardFile, writeBoardFile } from "../../src/board/boardFile";
import { fillWithSample } from "../../src/board/sample";
import type { BoardElement } from "../../src/board/types";

const measure = (text: string, fontSize: number) => ({ w: text.length * fontSize, h: fontSize });
const newBoard = () => new Board(new Y.Doc(), { measureText: measure });
/** Everything but the ids, with arrow ends named after the text of what they are attached to. */
const shape = (board: Board) => {
  const nameOf = (id?: string) => id && board.get(id)?.text;
  return board.all().map(({ id: _id, z: _z, from, to, ...rest }) => ({ ...rest, from: nameOf(from?.id), to: nameOf(to?.id) }));
};

describe("board files", () => {
  it("bring back a whole board, with its pictures and attached arrows", () => {
    const board = newBoard();
    fillWithSample(board);
    board.add({ type: "image", x: 5, y: 5, w: 40, h: 30, image: Uint8Array.from([0xff, 0xd8, 0xff, 1, 2, 3]) });
    const file = readBoardFile(writeBoardFile({ title: board.title, elements: [...board.all()] }), measure)!;
    const copy = newBoard();
    copy.duplicate(file.elements, 0, 0);
    expect(file.title).toBe("Reading app, first sketch");
    expect(shape(copy)).toEqual(shape(board));
    expect(shape(copy).filter((el) => el.from && el.to)).toHaveLength(4);
  });

  it("are refused if they are something else", () => {
    for (const text of ["", "hello", "null", "[]", "{}", '{"app":"other","elements":[]}', '{"app":"phan","elements":5}']) {
      expect(readBoardFile(text, measure)).toBeNull();
    }
  });

  it("lose only what is broken in them", () => {
    const good = { id: "good", type: "sticky", x: 1, y: 2, w: 10, h: 10, z: "a0", text: "ok" };
    const broken = [
      null, 5, "text", {}, { ...good, id: "no-type", type: "virus" }, { ...good, id: "far", x: 1e99 }, { ...good, id: "order", z: "../" },
      { ...good, id: "pen", type: "pen", points: "all" }, { ...good, id: "image", type: "image", image: "%%%" },
      { ...good, id: "url", type: "image", image: { src: "https://evil.example" } },
    ];
    const file = readBoardFile(JSON.stringify({ app: "phan", title: { not: "text" }, elements: [...broken, good] }), measure)!;
    expect(file.title).toBe("");
    expect(file.elements.map((el: BoardElement) => el.id)).toEqual(["good"]);
    expect(file.elements[0]).toMatchObject({ text: "ok", color: "ink" });
  });

  it("may name two elements the same without breaking the board they are opened in", () => {
    const twin = { id: "twin", type: "rect", x: 1, y: 2, w: 10, h: 10, z: "a0" };
    const file = readBoardFile(JSON.stringify({ app: "phan", elements: [twin, { ...twin, x: 50 }] }), measure)!;
    const board = newBoard();
    board.duplicate(file.elements, 0, 0);
    expect(board.all().map((el) => el.x).sort()).toEqual([1, 50]);
    expect(() => Y.encodeStateAsUpdate(board.doc)).not.toThrow();
  });
});
