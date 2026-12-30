import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { Board } from "../../src/board/board";
import type { NewElement } from "../../src/board/types";
import { pair, step } from "./helpers";

const rect = (x = 0, y = 0): NewElement => ({ type: "rect", x, y, w: 100, h: 60, color: "ink" });

describe("merging", () => {
  it("keeps both changes when two people edit different fields of one element", () => {
    const { a, b, sync } = pair();
    const id = a.add(rect());
    sync();
    a.update(id, { x: 500 });
    b.update(id, { color: "red" });
    sync();
    for (const board of [a, b]) expect(board.get(id)).toMatchObject({ x: 500, color: "red" });
  });

  it("agrees on one value when two people move the same element", () => {
    const { a, b, sync } = pair();
    const id = a.add(rect());
    sync();
    a.update(id, { x: 10 });
    b.update(id, { x: 20 });
    sync();
    expect(a.get(id)!.x).toBe(b.get(id)!.x);
    expect([10, 20]).toContain(a.get(id)!.x);
  });

  it("lets a delete win over a move made at the same time", () => {
    const { a, b, sync } = pair();
    const id = a.add(rect());
    sync();
    a.remove([id]);
    b.update(id, { x: 20 });
    sync();
    expect(a.all()).toEqual([]);
    expect(b.all()).toEqual([]);
  });

  it("gives everybody the same stacking order even when order keys collide", () => {
    const { a, b, sync } = pair();
    for (let i = 0; i < 5; i++) {
      a.add(rect(i));
      b.add(rect(-i));
    }
    sync();
    const order = a.all().map((el) => el.id);
    expect(new Set(a.all().map((el) => el.z)).size).toBeLessThan(10); // they really did collide
    expect(b.all().map((el) => el.id)).toEqual(order);
  });

  it("merges two people typing in one note", () => {
    const { a, b, sync } = pair();
    const id = a.add({ type: "sticky", x: 0, y: 0, w: 160, h: 160, text: "milk" });
    sync();
    a.transact(() => a.textOf(id)!.insert(4, ", eggs"));
    b.transact(() => b.textOf(id)!.insert(0, "buy "));
    sync();
    expect(a.get(id)!.text).toBe("buy milk, eggs");
    expect(b.get(id)!.text).toBe("buy milk, eggs");
  });
});

it("shows the points a stroke has now, also when as many came as went", () => {
  const { a, b, sync } = pair();
  const id = step(a, () => a.add({ type: "pen", x: 0, y: 0, points: [0, 0] }));
  step(a, () => a.appendPoints(id, [9, 9]));
  sync();
  a.undoManager.undo();
  a.appendPoints(id, [5, 5]);
  sync();
  for (const board of [a, b]) expect(board.get(id)).toMatchObject({ points: [0, 0, 5, 5], w: 0.5 });
});

describe("undo", () => {
  it("undoes only my own change", () => {
    const { a, b, sync } = pair();
    const mine = step(a, () => a.add(rect(1)));
    sync();
    const theirs = step(b, () => b.add(rect(2)));
    sync();
    a.undoManager.undo();
    sync();
    for (const board of [a, b]) expect(board.all().map((el) => el.id)).toEqual([theirs]);
    a.undoManager.redo();
    sync();
    expect(b.get(mine)).toBeDefined();
  });

  it("does not take back a later change by somebody else to the same field", () => {
    const { a, b, sync } = pair();
    const id = b.add(rect());
    sync();
    step(a, () => a.update(id, { x: 10 }));
    sync();
    step(b, () => b.update(id, { x: 99 }));
    sync();
    a.undoManager.undo();
    sync();
    expect(a.get(id)!.x).toBe(99);
    expect(b.get(id)!.x).toBe(99);
  });

  it("makes one step of a whole gesture", () => {
    const { a } = pair();
    const id = step(a, () => a.add(rect()));
    step(a, () => {
      for (let x = 1; x <= 50; x++) a.update(id, { x });
    });
    a.undoManager.undo();
    expect(a.get(id)!.x).toBe(0);
    a.undoManager.undo();
    expect(a.get(id)).toBeUndefined();
  });

  it("brings a deleted note back with its text and a stroke with its points", () => {
    const { a, b, sync } = pair();
    const note = a.add({ type: "sticky", x: 0, y: 0, w: 160, h: 160, text: "keep me" });
    const pen = a.add({ type: "pen", x: 0, y: 0, points: [0, 0, 50, 50] });
    step(a, () => a.remove([note, pen]));
    sync();
    a.undoManager.undo();
    sync();
    for (const board of [a, b]) {
      expect(board.get(note)!.text).toBe("keep me");
      expect(board.get(pen)!.points).toEqual([0, 0, 50, 50]);
    }
  });
});

describe("restacking and copying", () => {
  it("moves elements to the front and back without changing their own order", () => {
    const { a } = pair();
    const [one, two, three, four] = [1, 2, 3, 4].map((x) => a.add(rect(x))) as [string, string, string, string];
    a.restack([one, two], "top");
    expect(a.all().map((el) => el.id)).toEqual([three, four, one, two]);
    a.restack([one, two], "bottom");
    expect(a.all().map((el) => el.id)).toEqual([one, two, three, four]);
  });

  it("copies everything about an element except its id", () => {
    const { a } = pair();
    const pen = a.add({ type: "pen", x: 5, y: 5, points: [0, 0, 30, 40], color: "blue", size: 8, sx: 2 });
    const [copy] = a.duplicate(a.getMany([pen]), 10, 10);
    const { id: _a, z: _b, x, y, ...rest } = a.get(copy!)!;
    expect({ x, y }).toEqual({ x: 15, y: 15 });
    expect(a.get(pen)).toMatchObject(rest);
  });
});

describe("a board from a view link", () => {
  it("shows every change and refuses to make any", () => {
    const { a } = pair();
    const viewer = new Board(new Y.Doc(), { readOnly: true });
    const id = a.add(rect(1));
    Y.applyUpdate(viewer.doc, Y.encodeStateAsUpdate(a.doc));
    expect(viewer.get(id)).toEqual(a.get(id));
    for (const change of [() => viewer.add(rect()), () => viewer.update(id, { x: 5 }), () => viewer.remove([id]), () => viewer.setTitle("mine")]) {
      expect(change).toThrow("view link");
    }
    expect(viewer.all()).toEqual(a.all());
  });
});

describe("damaged or hostile data", () => {
  it("skips broken elements and keeps working", () => {
    const { a, b, sync } = pair();
    const good = a.add(rect());
    const elements = b.doc.getMap<unknown>("elements");
    const broken: Record<string, unknown>[] = [
      {},
      { type: "rect", x: NaN, y: 0, z: "a0" },
      { type: "rect", x: 1e300, y: 0, z: "a0" },
      { type: "virus", x: 0, y: 0, z: "a0" },
      { type: "rect", x: 0, y: 0, z: "../../" },
      { type: "pen", x: 0, y: 0, z: "a0", points: "none" },
      { type: "image", x: 0, y: 0, z: "a0", w: 10, h: 10, image: "https://evil.example/track.png" },
      { type: "image", x: 0, y: 0, z: "a0", w: 10, h: 10, image: new Uint8Array(2 * 1024 * 1024).fill(0xff) },
      { type: "image", x: 0, y: 0, z: "a0", w: 10, h: 10, image: new TextEncoder().encode("<svg onload='alert(1)'>") },
    ];
    broken.forEach((fields, i) => elements.set(`bad${i}`, new Y.Map(Object.entries(fields))));
    elements.set("text", "not even a map");
    elements.set("odd", new Y.Map(Object.entries({ type: "rect", x: 0, y: 0, z: "zz", color: "plaid", w: -5 })));
    sync();
    expect(a.get(good)).toBeDefined();
    expect(a.all().filter((el) => el.id.startsWith("bad"))).toEqual([]);
    expect(a.get("odd")).toMatchObject({ color: "ink", w: 0 });
    expect(a.get(a.add(rect()))).toBeDefined();
  });
});
