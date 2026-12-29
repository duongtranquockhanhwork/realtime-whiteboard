/**
 * One gesture lives from pointer down to pointer up. Each gesture is one undo step: the stage calls
 * board.checkpoint() before creating it. `cancel` runs instead of `end` on Escape or when a pinch starts.
 */
import type { Board } from "../../board/board";
import {
  boundsOf, distanceToSegment, dragCorner, hits, intersects, normalize, POINT_SCALE, resizeWithin, type Corner,
} from "../../board/geometry";
import { isLinear, type BoardElement, type NewElement, type Point, type Rect } from "../../board/types";
import type { UiStore } from "../store";

export interface Gesture {
  /** `points` are board positions, several when the pointer reports faster than the screen refreshes. */
  move(points: Point[], keys: { shift: boolean }): void;
  end(): void;
  cancel(): void;
  /** Rubber band to draw, if any. */
  marquee?: Rect;
}

export const NOTE_SIZE = { w: 164, h: 148 };
const CLICK_SHAPE = { w: 160, h: 100 };

/** Points go into the document while drawing: others see the stroke grow, and a crash keeps what was drawn. */
export function penGesture(board: Board, ui: UiStore, start: Point, zoom: number): Gesture {
  const { color, size } = ui.get();
  const id = board.add({ type: "pen", x: start.x, y: start.y, color, size, points: [0, 0] });
  const origin = board.get(id)!; // the position as stored, after rounding
  let last = start;
  return {
    move(points) {
      const added: number[] = [];
      for (const point of points) {
        if (Math.hypot(point.x - last.x, point.y - last.y) * zoom < 1.5) continue;
        added.push(Math.round((point.x - origin.x) * POINT_SCALE), Math.round((point.y - origin.y) * POINT_SCALE));
        last = point;
      }
      board.appendPoints(id, added);
    },
    end() {},
    cancel: () => board.remove([id]),
  };
}

export function shapeGesture(board: Board, ui: UiStore, start: Point, zoom: number): Gesture {
  const { tool, color, noteColor, fill, size } = ui.get();
  const type = tool as "rect" | "ellipse" | "diamond" | "line" | "arrow" | "sticky";
  let id: string | null = null;
  const create = (rest: Partial<NewElement>) =>
    board.add({ type, x: start.x, y: start.y, color: type === "sticky" ? noteColor : color, fill, size, ...rest });

  return {
    move(points, { shift }) {
      const to = points.at(-1)!;
      let w = to.x - start.x;
      let h = to.y - start.y;
      if (!id && Math.hypot(w, h) * zoom < 4) return; // still a click
      if (shift && isLinear(type)) {
        const angle = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4);
        const length = Math.hypot(w, h);
        [w, h] = [length * Math.cos(angle), length * Math.sin(angle)];
      } else if (shift) {
        const side = Math.max(Math.abs(w), Math.abs(h));
        [w, h] = [side * (Math.sign(w) || 1), side * (Math.sign(h) || 1)];
      }
      const box = isLinear(type) ? { x: start.x, y: start.y, w, h } : normalize({ x: start.x, y: start.y, w, h });
      if (id) board.update(id, box);
      else id = create(box);
    },
    end() {
      if (!id && isLinear(type)) return;
      if (!id) {
        const { w, h } = type === "sticky" ? NOTE_SIZE : CLICK_SHAPE;
        id = create({ x: start.x - w / 2, y: start.y - h / 2, w, h });
      }
      ui.set({ tool: "select", selection: [id], editing: type === "sticky" ? id : null });
    },
    cancel: () => id && board.remove([id]),
  };
}

export function eraseGesture(board: Board, start: Point, tolerance: number): Gesture {
  let last = start;
  const wipe = (point: Point) => {
    // A fast pointer jumps over thin lines, so test along the way as well.
    const steps = Math.max(1, Math.ceil(Math.hypot(point.x - last.x, point.y - last.y) / tolerance));
    const doomed = new Set<string>();
    for (let i = 1; i <= steps; i++) {
      const at = { x: last.x + ((point.x - last.x) * i) / steps, y: last.y + ((point.y - last.y) * i) / steps };
      for (const el of board.all()) if (!doomed.has(el.id) && hits(el, at, tolerance)) doomed.add(el.id);
    }
    board.remove(doomed);
    last = point;
  };
  wipe(start);
  return { move: (points) => points.forEach(wipe), end() {}, cancel() {} };
}

export function moveGesture(board: Board, ids: readonly string[], start: Point, zoom: number): Gesture {
  const originals = board.getMany(ids);
  let dragging = false;
  const shiftBy = (dx: number, dy: number) =>
    board.transact(() => originals.forEach((el) => board.update(el.id, { x: el.x + dx, y: el.y + dy })));
  return {
    move(points, { shift }) {
      const to = points.at(-1)!;
      let dx = to.x - start.x;
      let dy = to.y - start.y;
      dragging ||= Math.hypot(dx, dy) * zoom >= 3;
      if (!dragging) return;
      if (shift) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      shiftBy(dx, dy);
    },
    end() {},
    cancel: () => dragging && shiftBy(0, 0),
  };
}

export function resizeGesture(board: Board, ids: readonly string[], box: Rect, corner: Corner, start: Point): Gesture {
  const originals = board.getMany(ids);
  const keepRatio = originals.some((el) => el.type === "text");
  const fit = (to: Rect) =>
    board.transact(() => originals.forEach((el) => board.update(el.id, resizeWithin(el, box, to))));
  // The handle sits a little outside the box: keep that distance, or the corner would jump to the pointer.
  const offsetX = start.x - (corner.endsWith("e") ? box.x + box.w : box.x);
  const offsetY = start.y - (corner.startsWith("s") ? box.y + box.h : box.y);
  return {
    move(points, { shift }) {
      const p = points.at(-1)!;
      fit(dragCorner(box, corner, { x: p.x - offsetX, y: p.y - offsetY }, keepRatio || shift));
    },
    end() {},
    cancel: () => fit(box),
  };
}

export function endpointGesture(board: Board, el: BoardElement, end: "start" | "end"): Gesture {
  const tip = { x: el.x + el.w, y: el.y + el.h };
  return {
    move(points) {
      const p = points.at(-1)!;
      if (end === "end") board.update(el.id, { w: p.x - el.x, h: p.y - el.y });
      else board.update(el.id, { x: p.x, y: p.y, w: tip.x - p.x, h: tip.y - p.y });
    },
    end() {},
    cancel: () => board.update(el.id, { x: el.x, y: el.y, w: el.w, h: el.h }),
  };
}

export function marqueeGesture(board: Board, ui: UiStore, start: Point, add: boolean): Gesture {
  const before = add ? ui.get().selection : [];
  ui.set({ selection: before });
  const gesture: Gesture = {
    move(points) {
      const to = points.at(-1)!;
      const area = normalize({ x: start.x, y: start.y, w: to.x - start.x, h: to.y - start.y });
      gesture.marquee = area;
      const inside = board.all().filter((el) => (isLinear(el.type) ? lineCrosses(el, area) : intersects(boundsOf(el), area)));
      ui.set({ selection: [...new Set([...before, ...inside.map((el) => el.id)])] });
    },
    end() {},
    cancel: () => ui.set({ selection: before }),
  };
  return gesture;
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
