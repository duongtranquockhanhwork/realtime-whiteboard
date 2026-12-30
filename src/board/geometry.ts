import { isLinear, type BoardElement, type ElementPatch, type ElementType, type Point, type Rect } from "./types";

export const POINT_SCALE = 10;
const MIN_SIDE = 8;

const penBoxes = new WeakMap<readonly number[], Rect>();

/** Box of the raw points, before sx and sy. Cached because the points array survives moves and restyles. */
function penBox(points: readonly number[]): Rect {
  let box = penBoxes.get(points);
  if (!box) {
    let [left, top, right, bottom] = [0, 0, 0, 0];
    for (let i = 0; i + 1 < points.length; i += 2) {
      left = Math.min(left, points[i]!);
      right = Math.max(right, points[i]!);
      top = Math.min(top, points[i + 1]!);
      bottom = Math.max(bottom, points[i + 1]!);
    }
    box = { x: left / POINT_SCALE, y: top / POINT_SCALE, w: (right - left) / POINT_SCALE, h: (bottom - top) / POINT_SCALE };
    penBoxes.set(points, box);
  }
  return box;
}

export function boundsOf(el: BoardElement): Rect {
  if (el.type === "pen") {
    const box = penBox(el.points);
    return { x: el.x + box.x * el.sx, y: el.y + box.y * el.sy, w: box.w * el.sx, h: box.h * el.sy };
  }
  const box = normalize({ x: el.x, y: el.y, w: el.w, h: el.h });
  const label = lineLabelBox(el);
  return label ? unionOf([box, label])! : box;
}

/** The text of a line or arrow sits over its middle. */
export function lineLabelBox({ x, y, w, h, label }: BoardElement): Rect | null {
  return label && { x: x + (w - label.w) / 2, y: y + (h - label.h) / 2, w: label.w, h: label.h };
}

export function normalize({ x, y, w, h }: Rect): Rect {
  return { x: w < 0 ? x + w : x, y: h < 0 ? y + h : y, w: Math.abs(w), h: Math.abs(h) };
}

export function unionOf(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
}

export const grow = ({ x, y, w, h }: Rect, by: number): Rect => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });

export const intersects = (a: Rect, b: Rect) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

export const contains = (r: Rect, p: Point) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Shapes without a fill can be clicked through, so that things drawn inside them stay reachable. */
export function hits(el: BoardElement, p: Point, tolerance: number): boolean {
  const reach = tolerance + el.size / 2;
  const box = boundsOf(el);
  if (!contains(grow(box, reach), p)) return false;

  switch (el.type) {
    case "sticky":
    case "text":
    case "image":
      return true;
    case "line":
    case "arrow": {
      const label = lineLabelBox(el);
      return (label && contains(label, p)) || distanceToSegment(p, el, { x: el.x + el.w, y: el.y + el.h }) <= reach;
    }
    case "pen": {
      const at = (i: number): Point => ({
        x: el.x + (el.points[i]! / POINT_SCALE) * el.sx,
        y: el.y + (el.points[i + 1]! / POINT_SCALE) * el.sy,
      });
      if (el.points.length < 4) return true;
      for (let i = 0; i + 3 < el.points.length; i += 2) {
        if (distanceToSegment(p, at(i), at(i + 2)) <= reach) return true;
      }
      return false;
    }
    case "rect":
    case "diamond":
    case "ellipse": {
      const solid = el.fill !== "none" || el.text !== "";
      return insideOutline(el.type, grow(box, reach), p) && (solid || !insideOutline(el.type, grow(box, -reach), p));
    }
  }
}

/** Whether `p` is inside a shape of this type that fills `box`. Everything but ellipses and diamonds is its box. */
export function insideOutline(type: ElementType, box: Rect, p: Point): boolean {
  if (box.w <= 0 || box.h <= 0) return false;
  if (type !== "diamond" && type !== "ellipse") return contains(box, p);
  const nx = Math.abs((p.x - box.x - box.w / 2) / (box.w / 2));
  const ny = Math.abs((p.y - box.y - box.h / 2) / (box.h / 2));
  return type === "diamond" ? nx + ny <= 1 : nx * nx + ny * ny <= 1;
}

export type Corner = "nw" | "ne" | "sw" | "se";

/** The selection box after dragging one corner to `p`. The opposite corner stays where it is. */
export function dragCorner(box: Rect, corner: Corner, p: Point, keepRatio: boolean): Rect {
  const west = corner === "nw" || corner === "sw";
  const north = corner === "nw" || corner === "ne";
  const anchor = { x: west ? box.x + box.w : box.x, y: north ? box.y + box.h : box.y };
  let w = Math.max(MIN_SIDE, west ? anchor.x - p.x : p.x - anchor.x);
  let h = Math.max(MIN_SIDE, north ? anchor.y - p.y : p.y - anchor.y);
  if (keepRatio && box.w > 0 && box.h > 0) {
    const scale = Math.max(w / box.w, h / box.h);
    w = box.w * scale;
    h = box.h * scale;
  }
  return { x: west ? anchor.x - w : anchor.x, y: north ? anchor.y - h : anchor.y, w, h };
}

/** How one element changes when the box around the whole selection goes from `from` to `to`. */
export function resizeWithin(el: BoardElement, from: Rect, to: Rect): ElementPatch {
  const kx = from.w > 0 ? to.w / from.w : 1;
  const ky = from.h > 0 ? to.h / from.h : 1;
  const moved = { x: to.x + (el.x - from.x) * kx, y: to.y + (el.y - from.y) * ky };
  if (el.type === "text") return { ...moved, fontSize: Math.max(8, Math.min(400, el.fontSize * ky)) };
  if (el.type === "pen") return { ...moved, sx: el.sx * kx, sy: el.sy * ky };
  if (isLinear(el.type)) return { ...moved, w: el.w * kx, h: el.h * ky };
  return { ...moved, w: Math.max(MIN_SIDE, el.w * kx), h: Math.max(MIN_SIDE, el.h * ky) };
}
