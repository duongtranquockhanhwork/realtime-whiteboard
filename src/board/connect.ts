/**
 * Arrows that stay attached.
 *
 * An arrow stores which element each end belongs to, not where that element is. Every browser works the end points
 * out from where the elements are now. So when one person moves the left box while another moves the right one, there
 * is nothing to merge: the arrow is right on every screen, and no change has to be sent for it.
 */
import { boundsOf, grow, insideOutline } from "./geometry";
import { isLinear, type Anchor, type BoardElement, type Point } from "./types";

/** Space between the tip and the outline it points at. */
const GAP = 4;
/** An end dropped this close to the middle of a side (or of the whole element) means the middle. */
const CENTER_PULL = 0.2;

export const canAttach = (el: BoardElement) => el.type !== "pen" && !isLinear(el.type);

function anchorIn(el: BoardElement, p: Point): Anchor {
  const box = boundsOf(el);
  const share = (at: number, from: number, length: number) => {
    const exact = length > 0 ? Math.max(0, Math.min(1, (at - from) / length)) : 0.5;
    return Math.abs(exact - 0.5) < CENTER_PULL ? 0.5 : Math.round(exact * 100) / 100;
  };
  return { id: el.id, x: share(p.x, box.x, box.w), y: share(p.y, box.y, box.h) };
}

/**
 * What a line end at `p` attaches to: the topmost element there. Not if the line's `other` end is inside the same
 * element or attached to it (`except`), so that arrows can still be drawn inside a frame.
 */
export function attachEnd(elements: readonly BoardElement[], p: Point, other: Point, tolerance: number, except?: string) {
  const el = elements.findLast((each) => canAttach(each) && insideOutline(each.type, grow(boundsOf(each), tolerance), p));
  return el && el.id !== except && !insideOutline(el.type, boundsOf(el), other) ? anchorIn(el, p) : null;
}

/** The arrow with its attached ends where they belong now. */
export function connect(arrow: BoardElement, find: (id: string) => BoardElement | undefined): BoardElement {
  const from = arrow.from ? find(arrow.from.id) : undefined;
  const to = arrow.to ? find(arrow.to.id) : undefined;
  if (!from && !to) return arrow;
  const a = from ? placeIn(from, arrow.from!) : { x: arrow.x, y: arrow.y };
  const b = to ? placeIn(to, arrow.to!) : { x: arrow.x + arrow.w, y: arrow.y + arrow.h };
  let start = (from && edgeTowards(b, from, a, arrow.size)) ?? a;
  let end = (to && edgeTowards(a, to, b, arrow.size)) ?? b;
  // Between elements that nearly touch, the two edges can pass each other. Then the arrow goes from place to place.
  const forwards = (end.x - start.x) * (b.x - a.x) + (end.y - start.y) * (b.y - a.y) > 0;
  if (!forwards) [start, end] = [a, b];
  return { ...arrow, x: start.x, y: start.y, w: end.x - start.x, h: end.y - start.y };
}

function placeIn(el: BoardElement, { x, y }: Anchor): Point {
  const box = boundsOf(el);
  return { x: box.x + box.w * x, y: box.y + box.h * y };
}

/** Where the straight line from `inside` to `target` leaves `el`, or null if it never does. */
function edgeTowards(target: Point, el: BoardElement, inside: Point, lineWidth: number): Point | null {
  const outline = grow(boundsOf(el), GAP + (lineWidth + el.size) / 2);
  if (insideOutline(el.type, outline, target)) return null;
  const at = (t: number) => ({ x: inside.x + (target.x - inside.x) * t, y: inside.y + (target.y - inside.y) * t });
  // All outlines are convex, so the line leaves exactly once. Halving finds that place for every kind of shape.
  let [still, left] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const middle = (still + left) / 2;
    if (insideOutline(el.type, outline, at(middle))) still = middle;
    else left = middle;
  }
  return at(left);
}
