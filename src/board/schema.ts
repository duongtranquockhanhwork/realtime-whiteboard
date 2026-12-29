/**
 * How an element is laid out inside the shared document, and how to read it back safely.
 *
 * Anybody with the link can write anything into the document, and older app versions may have written it too.
 * So nothing read from it is trusted: a broken element is skipped, never thrown on.
 */
import * as Y from "yjs";
import { boundsOf } from "./geometry";
import { COLORS, FILLS, hasLabel, SIZES, TYPES, type BoardElement, type NewElement } from "./types";

export type SharedElement = Y.Map<unknown>;
export type MeasureText = (text: string, fontSize: number) => { w: number; h: number };

const COORDINATE_LIMIT = 1e7;
const ORDER_KEY = /^[A-Za-z][0-9A-Za-z]{0,400}$/;

/** Quarter units: finer than a pixel at 400% zoom, and Yjs stores them in 4 bytes instead of 8. */
export const quantize = (value: number) => Math.round(value * 4) / 4;

const number = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === "number" && value >= min && value <= max ? value : undefined;

const oneOf = <T>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

export function toShared(element: NewElement, z: string): SharedElement {
  const { text, points, ...fields } = element;
  const map: SharedElement = new Y.Map();
  for (const [key, value] of Object.entries({ ...fields, z })) map.set(key, value);
  if (hasLabel(element.type)) map.set("text", new Y.Text(text ?? ""));
  if (element.type === "pen") map.set("points", Y.Array.from([...(points ?? [])]));
  return map;
}

export function fromShared(id: string, map: unknown, measure: MeasureText, previous?: BoardElement): BoardElement | null {
  if (!(map instanceof Y.Map)) return null;
  const type = TYPES.find((known) => known === map.get("type"));
  const x = number(map.get("x"), -COORDINATE_LIMIT, COORDINATE_LIMIT);
  const y = number(map.get("y"), -COORDINATE_LIMIT, COORDINATE_LIMIT);
  const z = map.get("z");
  if (!type || x === undefined || y === undefined || typeof z !== "string" || !ORDER_KEY.test(z)) return null;

  const sharedText = map.get("text");
  const text = hasLabel(type) && sharedText instanceof Y.Text ? sharedText.toString() : "";
  const fontSize = number(map.get("fontSize"), 8, 400) ?? 24;
  const points = type === "pen" ? readPoints(map.get("points"), previous?.points) : [];
  if (!points) return null;

  const linear = type === "line" || type === "arrow";
  const smallest = linear ? -COORDINATE_LIMIT : 0;
  const element: BoardElement = {
    id,
    type,
    x,
    y,
    z,
    text,
    fontSize,
    points,
    w: number(map.get("w"), smallest, COORDINATE_LIMIT) ?? 0,
    h: number(map.get("h"), smallest, COORDINATE_LIMIT) ?? 0,
    color: oneOf(COLORS, map.get("color"), "ink"),
    fill: oneOf(FILLS, map.get("fill"), "none"),
    size: oneOf(SIZES, map.get("size"), 4),
    sx: number(map.get("sx"), 0.001, 1000) ?? 1,
    sy: number(map.get("sy"), 0.001, 1000) ?? 1,
  };
  if (type === "text") return { ...element, ...measure(text, fontSize) };
  if (type === "pen") {
    const { w, h } = boundsOf(element);
    return { ...element, w, h };
  }
  return element;
}

/** Strokes only ever grow, so an unchanged length means unchanged points, and the old array (a cache key) can stay. */
function readPoints(shared: unknown, previous: readonly number[] | undefined): readonly number[] | null {
  if (!(shared instanceof Y.Array)) return null;
  if (previous && previous.length === shared.length) return previous;
  const points = shared.toArray();
  return points.every((value) => Number.isFinite(value)) ? (points as number[]) : null;
}
