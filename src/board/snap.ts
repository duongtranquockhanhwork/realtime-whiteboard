/** Lines things up while they are being dragged: edges with edges, middles with middles. */
import type { Rect } from "./types";

/** A line to draw where something lines up. */
export interface Guide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface Match {
  shift: number;
  at: number;
  other: Rect;
}

/** How far `moving` has to shift to line up with one of `others`, and which lines show it. */
export function snap(moving: Rect, others: readonly Rect[], reach: number): { dx: number; dy: number; guides: Guide[] } {
  const x = closest(moving, others, reach, ({ x: at, w }) => [at, at + w / 2, at + w]);
  const y = closest(moving, others, reach, ({ y: at, h }) => [at, at + h / 2, at + h]);
  const [dx, dy] = [x?.shift ?? 0, y?.shift ?? 0];
  const placed = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const guides: Guide[] = [];
  if (x) {
    const [top, bottom] = span(placed.y, placed.h, x.other.y, x.other.h);
    guides.push({ x1: x.at, y1: top, x2: x.at, y2: bottom });
  }
  if (y) {
    const [left, right] = span(placed.x, placed.w, y.other.x, y.other.w);
    guides.push({ x1: left, y1: y.at, x2: right, y2: y.at });
  }
  return { dx, dy, guides };
}

function closest(moving: Rect, others: readonly Rect[], reach: number, linesOf: (rect: Rect) => number[]): Match | null {
  let best: Match | null = null;
  const mine = linesOf(moving);
  for (const other of others) {
    for (const at of linesOf(other)) {
      for (const line of mine) {
        const shift = at - line;
        if (Math.abs(shift) <= reach && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, at, other };
      }
    }
  }
  return best;
}

const span = (a: number, aLength: number, b: number, bLength: number) => [Math.min(a, b), Math.max(a + aLength, b + bLength)] as const;
