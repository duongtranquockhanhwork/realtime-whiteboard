/**
 * How an element is laid out inside the shared document, and how to read it back safely.
 *
 * Anybody with the link can write anything into the document, and older app versions may have written it too.
 * So nothing read from it is trusted: a broken element is skipped, never thrown on.
 */
import * as Y from "yjs";
import { boundsOf } from "./geometry";
import { COLORS, FILLS, hasLabel, isLinear, SIZES, TYPES, type Anchor, type BoardElement, type NewElement } from "./types";

export type SharedElement = Y.Map<unknown>;
export type MeasureText = (text: string, fontSize: number) => { w: number; h: number };

const COORDINATE_LIMIT = 1e7;
export const MAX_IMAGE_BYTES = 1024 * 1024;
const ORDER_KEY = /^[A-Za-z][0-9A-Za-z]{0,400}$/;

/** Quarter units: finer than a pixel at 400% zoom, and Yjs stores them in 4 bytes instead of 8. */
export const quantize = (value: number) => Math.round(value * 4) / 4;

const number = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === "number" && value >= min && value <= max ? value : undefined;

const oneOf = <T>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

export function toShared(element: NewElement, z: string): SharedElement {
  const { text, points, image, from, to, ...fields } = element;
  const map: SharedElement = new Y.Map();
  for (const [key, value] of Object.entries({ ...fields, z })) map.set(key, value);
  if (from) map.set("from", from);
  if (to) map.set("to", to);
  if (image) map.set("image", image);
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

  const linear = isLinear(type);
  const sharedText = map.get("text");
  const text = hasLabel(type) && sharedText instanceof Y.Text ? sharedText.toString() : "";
  const fontSize = number(map.get("fontSize"), 8, 400) ?? (linear ? 20 : 24);
  const points = type === "pen" ? readPoints(map.get("points"), previous?.points) : [];
  const image = type === "image" ? readImage(map.get("image")) : null;
  if (!points || (type === "image" && !image)) return null;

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
    from: linear ? readAnchor(map.get("from")) : null,
    to: linear ? readAnchor(map.get("to")) : null,
    label: linear && text ? measure(text, fontSize) : null,
    image,
  };
  if (type === "text") return { ...element, ...measure(text, fontSize) };
  if (type === "pen") {
    const { w, h } = boundsOf(element);
    return { ...element, w, h };
  }
  return element;
}

function readAnchor(value: unknown): Anchor | null {
  const { id, x, y } = (value ?? {}) as Partial<Anchor>;
  if (typeof id !== "string" || number(x, 0, 1) === undefined || number(y, 0, 1) === undefined) return null;
  return { id, x: x!, y: y! };
}

/** WebP, JPEG and PNG, by their first bytes. Nothing else is handed to the browser's image decoders. */
const PICTURES = [[0x52, 0x49, 0x46, 0x46], [0xff, 0xd8, 0xff], [0x89, 0x50, 0x4e, 0x47]];

function readImage(value: unknown): Uint8Array | null {
  if (!(value instanceof Uint8Array) || value.length > MAX_IMAGE_BYTES) return null;
  return PICTURES.some((start) => start.every((byte, i) => value[i] === byte)) ? value : null;
}

/** The old array stays as long as its points do: the outline of the stroke is cached under it. */
function readPoints(shared: unknown, previous: readonly number[] | undefined): readonly number[] | null {
  if (!(shared instanceof Y.Array)) return null;
  const points: unknown[] = shared.toArray();
  if (previous?.length === points.length && previous.every((value, i) => value === points[i])) return previous;
  return points.every((value) => Number.isFinite(value)) ? (points as number[]) : null;
}
