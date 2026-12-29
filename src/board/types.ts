/** Colours are stored by name. Each viewer's theme decides what "ink" looks like: dark on white, light on chalkboard. */
export const COLORS = ["ink", "red", "amber", "green", "blue", "violet"] as const;
export type Color = (typeof COLORS)[number];

export const FILLS = ["none", "tint", "solid"] as const;
export type Fill = (typeof FILLS)[number];

export const SIZES = [2, 4, 8] as const;
export type Size = (typeof SIZES)[number];

export const TYPES = ["pen", "rect", "ellipse", "diamond", "line", "arrow", "sticky", "text"] as const;
export type ElementType = (typeof TYPES)[number];

/**
 * Read-only picture of one element. A new object is made on every change, so identity can be used as a cache key.
 *
 * `w` and `h` are signed for lines and arrows (the vector from start to end), derived for pen and text,
 * and positive for everything else.
 */
export interface BoardElement {
  readonly id: string;
  readonly type: ElementType;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Fractional index: a string that sorts between its neighbours. */
  readonly z: string;
  readonly color: Color;
  readonly fill: Fill;
  readonly size: Size;
  readonly text: string;
  readonly fontSize: number;
  /** Pen only: x0, y0, x1, y1... relative to (x, y), in tenths of a unit. */
  readonly points: readonly number[];
  /** Pen only: resizing changes these two numbers instead of rewriting every point. */
  readonly sx: number;
  readonly sy: number;
}

export type ElementPatch = Partial<Pick<BoardElement, "x" | "y" | "w" | "h" | "z" | "color" | "fill" | "size" | "fontSize" | "sx" | "sy">>;
export type NewElement = Pick<BoardElement, "type" | "x" | "y"> & ElementPatch & { text?: string; points?: readonly number[] };

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export const hasLabel = (type: ElementType) => type !== "pen" && type !== "line" && type !== "arrow";
export const isLinear = (type: ElementType) => type === "line" || type === "arrow";
