/**
 * One gesture lives from pointer down to pointer up. Each gesture is one undo step: the stage calls
 * board.checkpoint() before creating it. `cancel` runs instead of `end` on Escape or when a pinch starts.
 */
import type { Board } from "../../board/board";
import { attachEnd, canAttach } from "../../board/connect";
import {
  boundsOf, distanceToSegment, dragCorner, hits, intersects, normalize, POINT_SCALE, resizeWithin, unionOf, type Corner,
} from "../../board/geometry";
import { snap, type Guide } from "../../board/snap";
import { isLinear, type Anchor, type BoardElement, type NewElement, type Point, type Rect } from "../../board/types";
import type { UiStore } from "../store";

export interface Keys {
  /** Straight lines, squares, one direction only. */
  shift: boolean;
  /** Ctrl or Cmd: nothing snaps or attaches. */
  free: boolean;
}

/** What a gesture shows on top of the board, on this screen only. */
export interface Overlay {
  /** Rubber band. */
  marquee?: Rect;
  /** Lines that show what is lined up. */
  guides?: readonly Guide[];
  /** What an arrow is about to attach to. */
  targets?: readonly string[];
  /** Under the eraser, but not gone yet. */
  faded?: ReadonlySet<string>;
}

export interface Gesture {
  /** `points` are board positions, several when the pointer reports faster than the screen refreshes. */
  move(points: Point[], keys: Keys): void;
  end(): void;
  cancel(): void;
  readonly overlay: Overlay;
}

/** Text sizes behind the three width buttons. */
export const TEXT_SIZES = { 2: 20, 4: 28, 8: 44 } as const;
export const NOTE_SIZE = { w: 164, h: 148 };
const CLICK_SHAPE = { w: 160, h: 100 };

const between = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const idsOf = (...ends: (Anchor | null)[]) => ends.flatMap((end) => end?.id ?? []);

/** Points go into the document while drawing: others see the stroke grow, and a crash keeps what was drawn. */
export function penGesture(board: Board, ui: UiStore, start: Point, zoom: number): Gesture {
  const { color, size } = ui.get();
  const id = board.add({ type: "pen", x: start.x, y: start.y, color, size, points: [0, 0] });
  const origin = board.get(id)!; // the position as stored, after rounding
  let last = start;
  return {
    overlay: {},
    move(points) {
      const added: number[] = [];
      for (const point of points) {
        if (between(point, last) * zoom < 1.5) continue;
        added.push(Math.round((point.x - origin.x) * POINT_SCALE), Math.round((point.y - origin.y) * POINT_SCALE));
        last = point;
      }
      board.appendPoints(id, added);
    },
    end() {},
    cancel: () => board.remove([id]),
  };
}

/** Writing starts when the pointer is let go: phones open their keyboard only then, and a pinch can still cancel it. */
export function textGesture(write: () => void): Gesture {
  return { overlay: {}, move() {}, end: write, cancel() {} };
}

export function shapeGesture(board: Board, ui: UiStore, start: Point, zoom: number): Gesture {
  const { tool, color, noteColor, fill, size } = ui.get();
  const type = tool as "rect" | "ellipse" | "diamond" | "sticky";
  let id: string | null = null;
  const create = (rest: Partial<NewElement>) =>
    board.add({ type, x: start.x, y: start.y, color: type === "sticky" ? noteColor : color, fill, size, ...rest });

  return {
    overlay: {},
    move(points, { shift }) {
      const to = points.at(-1)!;
      if (!id && between(start, to) * zoom < 4) return; // still a click
      let [w, h] = [to.x - start.x, to.y - start.y];
      if (shift) {
        const side = Math.max(Math.abs(w), Math.abs(h));
        [w, h] = [side * (Math.sign(w) || 1), side * (Math.sign(h) || 1)];
      }
      const box = normalize({ x: start.x, y: start.y, w, h });
      if (id) board.update(id, box);
      else id = create(box);
    },
    end() {
      if (!id) {
        const { w, h } = type === "sticky" ? NOTE_SIZE : CLICK_SHAPE;
        id = create({ x: start.x - w / 2, y: start.y - h / 2, w, h });
      }
      ui.set({ tool: "select", selection: [id], editing: type === "sticky" ? id : null });
    },
    cancel: () => id && board.remove([id]),
  };
}

/** Draws a line or arrow. An end put on something attaches to it. */
export function lineGesture(board: Board, ui: UiStore, start: Point, zoom: number, tolerance: number): Gesture {
  const { tool, color, size } = ui.get();
  const type = tool as "line" | "arrow";
  let id: string | null = null;
  const overlay: Overlay = {};
  return {
    overlay,
    move(points, { shift, free }) {
      let to = points.at(-1)!;
      if (!id && between(start, to) * zoom < 4) return;
      if (shift) to = straighten(start, to);
      const attach = (p: Point, other: Point) => (free ? null : attachEnd(board.all(), p, other, tolerance));
      const [from, target] = [attach(start, to), attach(to, start)];
      const line = { x: start.x, y: start.y, w: to.x - start.x, h: to.y - start.y, from, to: target };
      if (id) board.update(id, line);
      else id = board.add({ type, color, size, ...line });
      overlay.targets = idsOf(from, target);
    },
    end() {
      if (id) ui.set({ tool: "select", selection: [id] });
    },
    cancel: () => id && board.remove([id]),
  };
}

/** Moves one end of a line or arrow and leaves the other where, or on what, it is. */
export function endpointGesture(board: Board, el: BoardElement, moving: "from" | "to", tolerance: number): Gesture {
  const [tail, tip] = [{ x: el.x, y: el.y }, { x: el.x + el.w, y: el.y + el.h }];
  const fixed = moving === "from" ? tip : tail;
  const fixedTo = moving === "from" ? el.to : el.from;
  const overlay: Overlay = { targets: idsOf(el.from, el.to) };
  return {
    overlay,
    move(points, { shift, free }) {
      const p = shift ? straighten(fixed, points.at(-1)!) : points.at(-1)!;
      const target = free ? null : attachEnd(board.all(), p, fixed, tolerance, fixedTo?.id);
      const [a, b] = moving === "from" ? [p, fixed] : [fixed, p];
      board.update(el.id, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y, [moving]: target });
      overlay.targets = idsOf(fixedTo, target);
    },
    end() {},
    cancel: () => board.move([el], 0, 0),
  };
}

/** The point nearest to `to` that lies straight across, down or diagonally from `from`. */
function straighten(from: Point, to: Point): Point {
  const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * (Math.PI / 4);
  const length = between(from, to);
  return { x: from.x + length * Math.cos(angle), y: from.y + length * Math.sin(angle) };
}

/** What the eraser touches fades, and goes when the pointer is let go. Until then Escape brings all of it back. */
export function eraseGesture(board: Board, start: Point, tolerance: number): Gesture {
  const faded = new Set<string>();
  let last = start;
  const wipe = (point: Point) => {
    // A fast pointer jumps over thin lines, so test along the way as well.
    const steps = Math.max(1, Math.ceil(between(point, last) / tolerance));
    for (let i = 1; i <= steps; i++) {
      const at = { x: last.x + ((point.x - last.x) * i) / steps, y: last.y + ((point.y - last.y) * i) / steps };
      for (const el of board.all()) if (!faded.has(el.id) && hits(el, at, tolerance)) faded.add(el.id);
    }
    last = point;
  };
  wipe(start);
  return { overlay: { faded }, move: (points) => points.forEach(wipe), end: () => board.remove(faded), cancel() {} };
}

/** `still` are the boxes of everything around that the moved elements can line up with. */
export function moveGesture(board: Board, ids: readonly string[], start: Point, zoom: number, still: readonly Rect[]): Gesture {
  const originals = board.getMany(ids);
  const box = unionOf(originals.filter(canAttach).map(boundsOf));
  const overlay: Overlay = {};
  let dragging = false;
  return {
    overlay,
    move(points, { shift, free }) {
      const to = points.at(-1)!;
      let [dx, dy] = [to.x - start.x, to.y - start.y];
      dragging ||= Math.hypot(dx, dy) * zoom >= 3;
      if (!dragging) return;
      overlay.guides = [];
      if (shift) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      else if (box && !free) {
        const found = snap({ ...box, x: box.x + dx, y: box.y + dy }, still, 6 / zoom);
        [dx, dy] = [dx + found.dx, dy + found.dy];
        overlay.guides = found.guides;
      }
      board.move(originals, dx, dy);
    },
    end() {},
    cancel: () => dragging && board.move(originals, 0, 0),
  };
}

export function resizeGesture(board: Board, ids: readonly string[], box: Rect, corner: Corner, start: Point): Gesture {
  const originals = board.getMany(ids);
  const keepRatio = originals.some((el) => el.type === "text" || el.type === "image");
  const fit = (to: Rect) =>
    board.transact(() => originals.forEach((el) => board.update(el.id, resizeWithin(el, box, to))));
  // The handle sits a little outside the box: keep that distance, or the corner would jump to the pointer.
  const offsetX = start.x - (corner.endsWith("e") ? box.x + box.w : box.x);
  const offsetY = start.y - (corner.startsWith("s") ? box.y + box.h : box.y);
  return {
    overlay: {},
    move(points, { shift }) {
      const p = points.at(-1)!;
      fit(dragCorner(box, corner, { x: p.x - offsetX, y: p.y - offsetY }, keepRatio || shift));
    },
    end() {},
    cancel: () => fit(box),
  };
}

export function marqueeGesture(board: Board, ui: UiStore, start: Point, add: boolean): Gesture {
  const before = add ? ui.get().selection : [];
  const overlay: Overlay = {};
  ui.set({ selection: before });
  return {
    overlay,
    move(points) {
      const to = points.at(-1)!;
      const area = normalize({ x: start.x, y: start.y, w: to.x - start.x, h: to.y - start.y });
      overlay.marquee = area;
      const inside = board.all().filter((el) => (isLinear(el.type) ? lineCrosses(el, area) : intersects(boundsOf(el), area)));
      ui.set({ selection: [...new Set([...before, ...inside.map((el) => el.id)])] });
    },
    end() {},
    cancel: () => ui.set({ selection: before }),
  };
}

/** The box around a diagonal line is mostly empty, so it is not good enough for lines. */
function lineCrosses(el: BoardElement, area: Rect): boolean {
  const start = { x: el.x, y: el.y };
  const end = { x: el.x + el.w, y: el.y + el.h };
  const steps = Math.max(1, Math.ceil(Math.hypot(el.w, el.h) / 8));
  for (let i = 0; i <= steps; i++) {
    const p = { x: start.x + (el.w * i) / steps, y: start.y + (el.h * i) / steps };
    const nearest = {
      x: Math.max(area.x, Math.min(area.x + area.w, p.x)),
      y: Math.max(area.y, Math.min(area.y + area.h, p.y)),
    };
    if (distanceToSegment(nearest, start, end) < 0.5) return true;
  }
  return false;
}
