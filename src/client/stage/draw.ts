/** Paints elements. Knows nothing about tools, people or the network, so the screen and the PNG export share it. */
import { getStroke } from "perfect-freehand";
import { boundsOf, grow, intersects, lineLabelBox, POINT_SCALE } from "../../board/geometry";
import { isLinear, type BoardElement, type Rect } from "../../board/types";
import { bitmapOf } from "./bitmaps";
import type { Palette } from "./palette";
import { BOARD_FONT, layoutLabel, LINE_HEIGHT } from "./text";

const penPaths = new WeakMap<readonly number[], { key: string; path: Path2D }>();

/** Turning a stroke into an outline is the slowest step, so it is redone only when its shape changes, not on moves. */
function penPath(el: BoardElement): Path2D {
  const key = `${el.size} ${el.sx} ${el.sy}`;
  const cached = penPaths.get(el.points);
  if (cached?.key === key) return cached.path;

  const input: [number, number][] = [];
  for (let i = 0; i + 1 < el.points.length; i += 2) {
    input.push([(el.points[i]! / POINT_SCALE) * el.sx, (el.points[i + 1]! / POINT_SCALE) * el.sy]);
  }
  const outline = getStroke(input, { size: el.size * 1.9, thinning: 0.45, smoothing: 0.5, streamline: 0.35 });
  const path = new Path2D();
  outline.forEach(([x, y], i) => {
    const [nextX, nextY] = outline[(i + 1) % outline.length]!;
    if (i === 0) path.moveTo((x! + nextX!) / 2, (y! + nextY!) / 2);
    else path.quadraticCurveTo(x!, y!, (x! + nextX!) / 2, (y! + nextY!) / 2);
  });
  path.closePath();
  penPaths.set(el.points, { key, path });
  return path;
}

function shapePath(el: BoardElement): Path2D {
  const path = new Path2D();
  const { x, y, w, h } = el;
  if (el.type === "rect") path.roundRect(x, y, w, h, Math.min(10, w / 4, h / 4));
  else if (el.type === "ellipse") path.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else {
    path.moveTo(x + w / 2, y);
    path.lineTo(x + w, y + h / 2);
    path.lineTo(x + w / 2, y + h);
    path.lineTo(x, y + h / 2);
    path.closePath();
  }
  return path;
}

function drawLabel(ctx: CanvasRenderingContext2D, el: BoardElement, color: string) {
  if (!el.text) return;
  const { lines, fontSize, box } = layoutLabel(el);
  const lineHeight = fontSize * LINE_HEIGHT;
  ctx.save();
  if (!isLinear(el.type)) {
    ctx.beginPath();
    ctx.rect(el.x, el.y, el.w, el.h);
    ctx.clip();
  }
  ctx.fillStyle = color;
  ctx.font = `${fontSize}px ${BOARD_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const top = el.y + box.y + Math.max(0, (box.h - lines.length * lineHeight) / 2);
  lines.forEach((line, i) => ctx.fillText(line, el.x + box.x + box.w / 2, top + (i + 0.5) * lineHeight));
  ctx.restore();
}

/** Keeps a line from running through its own text, without painting over whatever lies underneath. */
function leaveOut(ctx: CanvasRenderingContext2D, hole: Rect, from: Rect) {
  const around = new Path2D();
  for (const { x, y, w, h } of [grow(from, 100), hole]) around.rect(x, y, w, h);
  ctx.clip(around, "evenodd");
}

/** `editing` means that the text is currently shown by the text editor instead. */
function drawElement(ctx: CanvasRenderingContext2D, el: BoardElement, palette: Palette, editing = false) {
  const ink = palette.ink[el.color];
  ctx.lineWidth = el.size;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = ctx.fillStyle = ink;

  switch (el.type) {
    case "pen":
      ctx.save();
      ctx.translate(el.x, el.y);
      ctx.fill(penPath(el));
      ctx.restore();
      break;
    case "line":
    case "arrow": {
      const endX = el.x + el.w;
      const endY = el.y + el.h;
      const label = lineLabelBox(el);
      ctx.save();
      if (label) leaveOut(ctx, grow(label, 5), boundsOf(el));
      ctx.beginPath();
      ctx.moveTo(el.x, el.y);
      ctx.lineTo(endX, endY);
      if (el.type === "arrow") {
        const angle = Math.atan2(el.h, el.w);
        const head = Math.min(10 + el.size * 2.5, Math.hypot(el.w, el.h) / 2);
        for (const side of [-0.5, 0.5]) {
          ctx.moveTo(endX - head * Math.cos(angle + side), endY - head * Math.sin(angle + side));
          ctx.lineTo(endX, endY);
        }
      }
      ctx.stroke();
      ctx.restore();
      if (!editing) drawLabel(ctx, el, ink);
      break;
    }
    case "image": {
      const bitmap = bitmapOf(el.image!);
      ctx.save();
      ctx.imageSmoothingQuality = "high";
      if (bitmap) ctx.drawImage(bitmap, el.x, el.y, el.w, el.h);
      else {
        ctx.globalAlpha *= 0.12;
        ctx.fillRect(el.x, el.y, el.w, el.h);
      }
      ctx.restore();
      break;
    }
    case "sticky":
      ctx.save();
      ctx.shadowColor = "rgba(10, 24, 18, 0.22)";
      ctx.shadowBlur = 10 * ctx.getTransform().a;
      ctx.shadowOffsetY = 3 * ctx.getTransform().a;
      ctx.fillStyle = palette.paper[el.color];
      ctx.fillRect(el.x, el.y, el.w, el.h);
      ctx.restore();
      if (!editing) drawLabel(ctx, el, palette.paperInk);
      break;
    case "text":
      if (editing) break;
      ctx.font = `${el.fontSize}px ${BOARD_FONT}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      el.text.split("\n").forEach((line, i) => ctx.fillText(line, el.x, el.y + (i + 0.5) * el.fontSize * LINE_HEIGHT));
      break;
    default: {
      const path = shapePath(el);
      if (el.fill !== "none") {
        ctx.save();
        if (el.fill === "tint") ctx.globalAlpha *= 0.17;
        ctx.fill(path);
        ctx.restore();
      }
      ctx.stroke(path);
      if (!editing) drawLabel(ctx, el, el.fill === "solid" ? palette.board : ink);
    }
  }
}

interface DrawOptions {
  editing?: string | null;
  /** Elements under the eraser. */
  faded?: ReadonlySet<string>;
}

export function drawElements(
  ctx: CanvasRenderingContext2D,
  elements: readonly BoardElement[],
  visible: Rect,
  palette: Palette,
  { editing, faded }: DrawOptions = {},
) {
  for (const el of elements) {
    if (!intersects(grow(boundsOf(el), el.size * 2 + 14), visible)) continue;
    ctx.globalAlpha = faded?.has(el.id) ? 0.25 : 1;
    drawElement(ctx, el, palette, el.id === editing);
  }
  ctx.globalAlpha = 1;
}

const MAX_SIDE = 8192; // browsers refuse much larger canvases

/** Draws `elements`, and nothing else on the board, into a new canvas: `width` pixels wide, or else twice the board's units. */
export function renderToCanvas(
  elements: readonly BoardElement[],
  area: Rect,
  palette: Palette,
  padding: number,
  background: boolean,
  width?: number,
) {
  const frame = grow(area, padding);
  const scale = Math.min(width ? width / frame.w : 2, MAX_SIDE / Math.max(frame.w, frame.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(frame.w * scale));
  canvas.height = Math.max(1, Math.ceil(frame.h * scale));
  const ctx = canvas.getContext("2d")!;
  if (background) {
    ctx.fillStyle = palette.board;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.setTransform(scale, 0, 0, scale, -frame.x * scale, -frame.y * scale);
  drawElements(ctx, elements, frame, palette);
  return canvas;
}
