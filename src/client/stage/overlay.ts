/** What is painted under and over the elements without being part of the board: dots, selections, guides. */
import type { Board } from "../../board/board";
import { boundsOf, grow, type Corner } from "../../board/geometry";
import { isLinear, type Point, type Rect } from "../../board/types";
import type { Peer } from "../profile";
import type { Overlay } from "./gestures";
import type { Palette } from "./palette";

const SELECTION_GAP = 6;

/** The four handles around a selection, which sit a little outside of it. */
export function handlesOf(box: Rect, zoom: number): { name: Corner; at: Point }[] {
  const { x, y, w, h } = grow(box, SELECTION_GAP / zoom);
  return [
    { name: "nw", at: { x, y } },
    { name: "ne", at: { x: x + w, y } },
    { name: "sw", at: { x, y: y + h } },
    { name: "se", at: { x: x + w, y: y + h } },
  ];
}

/** Paints in canvas pixels, so that the dots stay sharp. */
export function paintDots(ctx: CanvasRenderingContext2D, view: Point & { zoom: number }, ratio: number, color: string) {
  let step = 24;
  while (step * view.zoom < 16) step *= 2;
  const gap = step * view.zoom * ratio;
  const size = Math.max(1, Math.round(1.5 * ratio));
  const offset = (at: number) => (((-at * view.zoom * ratio) % gap) + gap) % gap;
  ctx.fillStyle = color;
  for (let y = offset(view.y); y < ctx.canvas.height; y += gap) {
    for (let x = offset(view.x); x < ctx.canvas.width; x += gap) ctx.fillRect(Math.round(x), Math.round(y), size, size);
  }
}

interface OverlayState {
  board: Board;
  zoom: number;
  palette: Palette;
  peers: readonly Peer[];
  selection: readonly string[];
  editing: boolean;
  overlay: Overlay;
}

/** Paints in board units. Line widths are divided by the zoom, so that they look the same at every zoom. */
export function paintOverlay(ctx: CanvasRenderingContext2D, { board, zoom, palette, peers, selection, editing, overlay }: OverlayState) {
  const px = 1 / zoom;
  const outline = (box: Rect, color: string, width: number, dash: number[] = []) => {
    const { x, y, w, h } = grow(box, SELECTION_GAP * px);
    ctx.strokeStyle = color;
    ctx.lineWidth = width * px;
    ctx.setLineDash(dash.map((length) => length * px));
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
  };

  for (const peer of peers) {
    for (const el of board.getMany(peer.selection)) outline(boundsOf(el), peer.color, 2, [6, 4]);
  }

  const selected = board.getMany(selection);
  const box = board.boundsOf(selection);
  if (box) {
    if (selected.length > 1) selected.forEach((el) => outline(boundsOf(el), palette.accent, 1));
    const [only] = selected;
    const line = selected.length === 1 && only && isLinear(only.type) ? only : null;
    if (!line) outline(box, palette.accent, 1.5);
    if (!editing) {
      const handles = line
        ? [{ x: line.x, y: line.y }, { x: line.x + line.w, y: line.y + line.h }]
        : handlesOf(box, zoom).map(({ at }) => at);
      ctx.fillStyle = palette.board;
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.5 * px;
      for (const { x, y } of handles) {
        ctx.beginPath();
        ctx.arc(x, y, 5 * px, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  const { marquee, guides = [], targets = [] } = overlay;
  for (const el of board.getMany(targets)) outline(boundsOf(el), palette.accent, 3);
  ctx.strokeStyle = ctx.fillStyle = palette.accent;
  ctx.lineWidth = px;
  ctx.beginPath();
  for (const { x1, y1, x2, y2 } of guides) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();
  if (marquee) {
    ctx.globalAlpha = 0.1;
    ctx.fillRect(marquee.x, marquee.y, marquee.w, marquee.h);
    ctx.globalAlpha = 1;
    ctx.strokeRect(marquee.x, marquee.y, marquee.w, marquee.h);
  }
}
