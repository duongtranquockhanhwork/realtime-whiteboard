import { describe, expect, it } from "vitest";
import { snap } from "../../src/board/snap";

const still = { x: 0, y: 0, w: 100, h: 50 };

describe("snap", () => {
  it("lines up edges and middles that are close, and shows where", () => {
    expect(snap({ x: 3, y: 200, w: 80, h: 50 }, [still], 5)).toEqual({ dx: -3, dy: 0, guides: [{ x1: 0, y1: 0, x2: 0, y2: 250 }] });
    expect(snap({ x: 32, y: 200, w: 40, h: 50 }, [still], 5)).toMatchObject({ dx: -2, guides: [{ x1: 50, x2: 50 }] });
    expect(snap({ x: 300, y: 48, w: 40, h: 40 }, [still], 5)).toMatchObject({ dx: 0, dy: 2, guides: [{ y1: 50, y2: 50 }] });
  });

  it("takes the closest of several, and nothing that is too far away", () => {
    const other = { x: 1, y: 900, w: 500, h: 50 };
    expect(snap({ x: 2, y: 300, w: 333, h: 50 }, [still, other], 5).dx).toBe(-1);
    expect(snap({ x: 20, y: 300, w: 333, h: 50 }, [still, other], 5)).toEqual({ dx: 0, dy: 0, guides: [] });
    expect(snap({ x: 20, y: 300, w: 333, h: 50 }, [], 5)).toEqual({ dx: 0, dy: 0, guides: [] });
  });
});
