import { describe, expect, it } from "vitest";
import { boundsOf, dragCorner, hits, resizeWithin } from "../../src/board/geometry";
import { element } from "./helpers";

describe("hits", () => {
  it("can click through the middle of an unfilled shape but not of a filled or labelled one", () => {
    const middle = { x: 50, y: 50 };
    expect(hits(element({}), middle, 4)).toBe(false);
    expect(hits(element({}), { x: 1, y: 50 }, 4)).toBe(true);
    expect(hits(element({ fill: "tint" }), middle, 4)).toBe(true);
    expect(hits(element({ text: "label" }), middle, 4)).toBe(true);
  });

  it("follows the outline of ellipses and diamonds, not their box", () => {
    for (const type of ["ellipse", "diamond"] as const) {
      expect(hits(element({ type, fill: "solid" }), { x: 4, y: 4 }, 2)).toBe(false);
      expect(hits(element({ type, fill: "solid" }), { x: 50, y: 50 }, 2)).toBe(true);
    }
  });

  it("finds a line by the text over its middle", () => {
    const line = element({ type: "arrow", w: 200, h: 0 });
    const labelled = { ...line, text: "yes", label: { w: 40, h: 30 } };
    expect(hits(line, { x: 110, y: 12 }, 3)).toBe(false);
    expect(hits(labelled, { x: 110, y: 12 }, 3)).toBe(true);
    expect(hits(labelled, { x: 30, y: 12 }, 3)).toBe(false);
    expect(boundsOf(labelled)).toEqual({ x: 0, y: -15, w: 200, h: 30 });
  });

  it("finds lines drawn in any direction and scaled strokes", () => {
    expect(hits(element({ type: "line", x: 100, y: 100, w: -100, h: -100 }), { x: 50, y: 50 }, 3)).toBe(true);
    expect(hits(element({ type: "line", x: 100, y: 100, w: -100, h: -100 }), { x: 80, y: 20 }, 3)).toBe(false);
    const pen = element({ type: "pen", points: [0, 0, 1000, 0], sx: 2 });
    expect(boundsOf(pen)).toMatchObject({ w: 200, h: 0 });
    expect(hits(pen, { x: 150, y: 1 }, 3)).toBe(true);
  });
});

describe("resizing", () => {
  const box = { x: 0, y: 0, w: 100, h: 50 };

  it("keeps the opposite corner fixed and never turns inside out", () => {
    expect(dragCorner(box, "nw", { x: 20, y: 10 }, false)).toEqual({ x: 20, y: 10, w: 80, h: 40 });
    const crossed = dragCorner(box, "nw", { x: 500, y: 500 }, false);
    expect([crossed.x + crossed.w, crossed.y + crossed.h]).toEqual([100, 50]);
    expect(crossed.w).toBeGreaterThan(0);
    const kept = dragCorner(box, "se", { x: 200, y: 60 }, true);
    expect(kept.w / kept.h).toBeCloseTo(2);
  });

  it("scales everything in a selection by the same amount", () => {
    const to = { x: 0, y: 0, w: 200, h: 100 };
    expect(resizeWithin(element({ x: 50, y: 25, w: 50, h: 25 }), box, to)).toEqual({ x: 100, y: 50, w: 100, h: 50 });
    expect(resizeWithin(element({ type: "arrow", x: 100, y: 50, w: -100, h: -50 }), box, to)).toMatchObject({ w: -200, h: -100 });
    expect(resizeWithin(element({ type: "pen", sx: 3 }), box, to)).toMatchObject({ sx: 6, sy: 2 });
    expect(resizeWithin(element({ type: "text" }), box, to)).toMatchObject({ fontSize: 48 });
  });
});
