import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { Board } from "../../src/board/board";
import { attachEnd } from "../../src/board/connect";
import type { Anchor, BoardElement } from "../../src/board/types";
import { pair, step } from "./helpers";

const middle = (id: string): Anchor => ({ id, x: 0.5, y: 0.5 });
const box = (board: Board, x: number, y = 0) => board.add({ type: "rect", x, y, w: 100, h: 100, size: 2 });
const ends = (el: BoardElement) => [el.x, el.y, el.x + el.w, el.y + el.h];
/** Coordinates are stored in quarters, so an end may be off by a little. */
const near = (values: number[]) => values.map((value) => expect.closeTo(value, 0));

/** Two boxes 200 apart with an arrow from the left one to the right one. */
function joined(board: Board) {
  const [left, right] = [box(board, 0), box(board, 300)];
  const arrow = board.add({ type: "arrow", x: 100, y: 50, w: 200, h: 0, size: 2, from: middle(left), to: middle(right) });
  return { left, right, arrow };
}

describe("attached arrows", () => {
  it("reach from edge to edge and follow what they are attached to", () => {
    const { a } = pair();
    const { right, arrow } = joined(a);
    expect(ends(a.get(arrow)!).map(Math.round)).toEqual([106, 50, 294, 50]);
    a.update(right, { x: 0, y: 300 });
    expect(ends(a.get(arrow)!).map(Math.round)).toEqual([50, 106, 50, 294]);
  });

  it("are right for everybody when two people move both of its ends at once, and nobody has to send the arrow", () => {
    const { a, b, sync } = pair();
    const { left, right, arrow } = joined(a);
    sync();
    a.update(left, { y: 400 });
    b.update(right, { y: 400 });
    sync();
    for (const board of [a, b]) expect(ends(board.get(arrow)!).map(Math.round)).toEqual([106, 450, 294, 450]);
    const stored = a.doc.getMap<Y.Map<unknown>>("elements").get(arrow)!;
    expect([stored.get("y"), stored.get("h")]).toEqual([50, 0]);
  });

  it("stop at the outline of round and pointed shapes, not at their box", () => {
    const { a } = pair();
    const round = a.add({ type: "ellipse", x: 0, y: 0, w: 100, h: 100, size: 2 });
    const pointed = a.add({ type: "diamond", x: 300, y: 300, w: 100, h: 100, size: 2 });
    const arrow = a.get(a.add({ type: "arrow", x: 0, y: 0, size: 2, from: middle(round), to: middle(pointed) }))!;
    expect(Math.hypot(arrow.x - 50, arrow.y - 50)).toBeCloseTo(56, 0);
    expect(350 - (arrow.x + arrow.w) + 350 - (arrow.y + arrow.h)).toBeCloseTo(56, 0);
  });

  it("come along with a box, and let go when dragged away alone", () => {
    const { a } = pair();
    const { left, arrow } = joined(a);
    a.move(a.getMany([left, arrow]), 0, 30);
    expect(a.get(arrow)).toMatchObject({ from: middle(left) });
    const before = ends(a.get(arrow)!);
    a.move(a.getMany([arrow]), 10, 10);
    expect(a.get(arrow)).toMatchObject({ from: null, to: null });
    expect(ends(a.get(arrow)!)).toEqual(near(before.map((value) => value + 10)));
  });

  it("stay where they are when a box is deleted, and are attached again when that is undone", () => {
    const { a, b, sync } = pair();
    const { left, right, arrow } = joined(a);
    a.update(right, { y: 500 });
    const before = a.get(arrow)!;
    step(a, () => a.remove([right]));
    sync();
    for (const board of [a, b]) {
      expect(board.get(arrow)).toMatchObject({ from: middle(left), to: null });
      ends(board.get(arrow)!).forEach((value, i) => expect(Math.abs(value - ends(before)[i]!)).toBeLessThan(4));
    }
    a.undoManager.undo();
    a.update(right, { y: 0 });
    expect(ends(a.get(arrow)!).map(Math.round)).toEqual([106, 50, 294, 50]);
  });

  it("join the copies when they are copied together with the boxes, and let go when copied alone", () => {
    const { a } = pair();
    const { left, right, arrow } = joined(a);
    const copies = a.duplicate(a.getMany([left, right, arrow]), 0, 500);
    const [newLeft, newRight, newArrow] = copies as [string, string, string];
    expect(a.get(newArrow)).toMatchObject({ from: middle(newLeft), to: middle(newRight) });
    a.update(newRight, { y: 0 });
    expect(a.get(newArrow)!.h).toBeLessThan(-100);
    expect(a.get(arrow)!.h).toBe(0);
    const [alone] = a.duplicate(a.getMany([arrow]), 0, 50);
    expect(a.get(alone!)).toMatchObject({ from: null, to: null });
  });

  it("survive anchors that point at nothing, at themselves or at another arrow", () => {
    const { a } = pair();
    const box1 = box(a, 0);
    const line = a.add({ type: "line", x: 5, y: 6, w: 70, h: 80, from: middle("gone"), to: null });
    a.update(line, { to: middle(line) });
    const other = a.add({ type: "arrow", x: 1, y: 2, w: 3, h: 4, from: middle(line), to: middle(box1) });
    a.doc.getMap<Y.Map<unknown>>("elements").get(line)!.set("from", { id: 5, x: "left" });
    expect(ends(a.get(line)!)).toEqual([5, 6, 75, 86]);
    expect(Object.values(a.get(other)!).some(Number.isNaN)).toBe(false);
  });
});

describe("attaching an end", () => {
  const { a } = pair();
  const [frame, inside] = [box(a, 0), a.add({ type: "sticky", x: 60, y: 60, w: 30, h: 30 })];
  const away = { x: 500, y: 500 };

  it("takes the topmost element, and means its middle when dropped near it", () => {
    expect(attachEnd(a.all(), { x: 74, y: 76 }, away, 0)).toEqual({ id: inside, x: 0.5, y: 0.5 });
    expect(attachEnd(a.all(), { x: 10, y: 45 }, away, 0)).toEqual({ id: frame, x: 0.1, y: 0.5 });
    expect(attachEnd(a.all(), { x: 300, y: 45 }, away, 0)).toBeNull();
    expect(attachEnd(a.all(), { x: 104, y: 45 }, away, 6)?.id).toBe(frame);
  });

  it("leaves lines alone that are drawn inside a frame", () => {
    expect(attachEnd(a.all(), { x: 10, y: 10 }, { x: 40, y: 40 }, 0)).toBeNull();
    expect(attachEnd(a.all(), { x: 10, y: 10 }, away, 0, frame)).toBeNull();
  });
});
