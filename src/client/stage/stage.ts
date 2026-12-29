import type { Awareness } from "y-protocols/awareness";
import type { Board } from "../../board/board";
import { boundsOf, contains, grow, hits, type Corner } from "../../board/geometry";
import { hasLabel, isLinear, type BoardElement, type Point, type Rect } from "../../board/types";
import { readPeers, type Peer } from "../profile";
import type { Session } from "../session";
import type { UiStore } from "../store";
import { isDark, onThemeChange } from "../theme";
import { drawElements } from "./draw";
import * as gestures from "./gestures";
import { paletteFor, type Palette } from "./palette";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 6;
const HANDLE_REACH = 11;
const SELECTION_GAP = 6;
const PRESENCE_INTERVAL_MS = 40;

/** Screen position = (board position - view position) * zoom. */
export interface View extends Point {
  zoom: number;
}

/** Owns the canvas: what part of the board is visible, pointer input, and painting. */
export class Stage {
  view: View = { x: 0, y: 0, zoom: 1 };
  private readonly ctx: CanvasRenderingContext2D;
  private readonly board: Board;
  private readonly ui: UiStore;
  private readonly awareness: Awareness;
  private readonly cleanup = new AbortController();
  private readonly painted = new Set<() => void>();
  private gesture: gestures.Gesture | null = null;
  private waiting: { points: Point[]; shift: boolean } | null = null;
  private readonly pointers = new Map<number, Point>();
  private pinch: { distance: number; middle: Point; view: View } | null = null;
  private panFrom: { pointer: Point; view: View } | null = null;
  private spaceDown = false;
  private frame = 0;
  private animation = 0;
  private peers: Peer[] = [];
  /**
   * Keeps the content in view while the board loads. Ends with the first full sync, so that somebody else's
   * drawing never moves this user's view, or as soon as the user touches the board.
   */
  private autoFit = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    session: Session,
  ) {
    this.ctx = canvas.getContext("2d")!;
    ({ board: this.board, ui: this.ui, awareness: this.awareness } = session);
    this.peers = readPeers(this.awareness);

    const { signal } = this.cleanup;
    const listen = <K extends keyof HTMLElementEventMap>(type: K, handler: (event: HTMLElementEventMap[K]) => void) =>
      canvas.addEventListener(type, handler, { signal, passive: false });
    listen("pointerdown", this.onPointerDown);
    listen("pointermove", this.onPointerMove);
    listen("pointerup", this.onPointerUp);
    listen("pointercancel", this.onPointerUp);
    listen("pointerleave", () => this.publish(null));
    listen("dblclick", this.onDoubleClick);
    listen("wheel", this.onWheel);
    listen("contextmenu", (event) => event.preventDefault());

    const resize = new ResizeObserver(() => this.resize());
    resize.observe(canvas);
    const stops = [
      this.board.subscribe(this.onBoardChange),
      this.ui.subscribe(this.onUiChange),
      onThemeChange(() => this.requestPaint()),
      () => resize.disconnect(),
    ];
    this.awareness.on("change", this.onPresence);
    signal.addEventListener("abort", () => {
      stops.forEach((stop) => stop());
      this.awareness.off("change", this.onPresence);
      cancelAnimationFrame(this.frame);
      cancelAnimationFrame(this.animation);
    });
    this.resize();
    this.onBoardChange();
    this.updateCursor();
    const endAutoFit = () => (this.autoFit &&= session.sync.getState().status !== "online");
    endAutoFit();
    stops.push(session.sync.subscribe(endAutoFit));
  }

  destroy() {
    this.cleanup.abort();
  }

  /** Runs after every paint, for DOM elements that have to stay glued to the board. */
  onPaint(listener: () => void) {
    this.painted.add(listener);
    return () => void this.painted.delete(listener);
  }

  // --- view --------------------------------------------------------------------------------------------------------

  toBoard = (p: Point): Point => ({ x: p.x / this.view.zoom + this.view.x, y: p.y / this.view.zoom + this.view.y });
  toScreen = (p: Point): Point => ({ x: (p.x - this.view.x) * this.view.zoom, y: (p.y - this.view.y) * this.view.zoom });

  get center(): Point {
    return this.toBoard({ x: this.canvas.clientWidth / 2, y: this.canvas.clientHeight / 2 });
  }

  private setView(view: View) {
    this.view = view;
    this.ui.set({ zoom: view.zoom });
    this.requestPaint();
  }

  /** Zooms so that the board position under `at` (screen) stays under it. */
  zoomTo(zoom: number, at: Point = { x: this.canvas.clientWidth / 2, y: this.canvas.clientHeight / 2 }) {
    this.autoFit = false;
    const fixed = this.toBoard(at);
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    this.setView({ x: fixed.x - at.x / next, y: fixed.y - at.y / next, zoom: next });
  }

  private viewOn(area: Rect): View {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const margin = { side: Math.min(56, width * 0.06), top: 88, bottom: 104 };
    const free = { w: width - 2 * margin.side, h: height - margin.top - margin.bottom };
    const zoom = Math.max(MIN_ZOOM, Math.min(1.25, free.w / Math.max(1, area.w), free.h / Math.max(1, area.h)));
    return {
      zoom,
      x: area.x + area.w / 2 - width / 2 / zoom,
      y: area.y + area.h / 2 - (margin.top + free.h / 2) / zoom,
    };
  }

  fit(animated = true) {
    const area = this.board.boundsOf();
    if (!area) return this.glideTo({ x: -this.canvas.clientWidth / 2, y: -this.canvas.clientHeight / 2, zoom: 1 });
    if (animated) this.glideTo(this.viewOn(area));
    else this.setView(this.viewOn(area));
  }

  lookAt(point: Point) {
    const { zoom } = this.view;
    this.glideTo({ x: point.x - this.canvas.clientWidth / 2 / zoom, y: point.y - this.canvas.clientHeight / 2 / zoom, zoom });
  }

  private glideTo(target: View) {
    this.autoFit = false;
    cancelAnimationFrame(this.animation);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return this.setView(target);
    const from = this.view;
    const startedAt = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - startedAt) / 380));
      const k = 1 - (1 - t) ** 3;
      const mix = (a: number, b: number) => a + (b - a) * k;
      this.setView({ x: mix(from.x, target.x), y: mix(from.y, target.y), zoom: mix(from.zoom, target.zoom) });
      if (t < 1) this.animation = requestAnimationFrame(step);
    };
    this.animation = requestAnimationFrame(step);
  }

  // --- input -------------------------------------------------------------------------------------------------------

  setSpace(down: boolean) {
    this.spaceDown = down;
    this.updateCursor();
  }

  /** Returns whether there was a gesture to cancel. */
  cancelGesture(): boolean {
    if (!this.gesture) return false;
    this.gesture.cancel();
    this.gesture = this.waiting = null;
    this.requestPaint();
    return true;
  }

  get isBusy() {
    return this.gesture !== null;
  }

  private position(event: MouseEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private onPointerDown = (event: PointerEvent) => {
    event.preventDefault();
    // Clicking away has to finish typing first, and preventDefault stops the browser from moving the focus.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.autoFit = false;
    cancelAnimationFrame(this.animation);
    const at = this.position(event);
    this.pointers.set(event.pointerId, at);
    this.canvas.setPointerCapture(event.pointerId);

    if (this.pointers.size === 2) return this.startPinch();
    if (this.pointers.size > 2 || this.gesture) return;
    if (event.button === 1 || this.spaceDown || this.ui.get().tool === "hand") {
      this.panFrom = { pointer: at, view: this.view };
      return this.updateCursor();
    }
    if (event.button !== 0) return;
    this.board.checkpoint();
    this.gesture = this.startGesture(this.toBoard(at), event);
    this.requestPaint();
  };

  private startGesture(p: Point, event: PointerEvent): gestures.Gesture | null {
    const { board, ui } = this;
    const { zoom } = this.view;
    const tolerance = (event.pointerType === "touch" ? 12 : 6) / zoom;
    const { tool } = ui.get();
    switch (tool) {
      case "hand":
        return null;
      case "pen":
        return gestures.penGesture(board, ui, p, zoom);
      case "eraser":
        ui.set({ selection: [] });
        return gestures.eraseGesture(board, p, tolerance);
      case "text":
        this.startText(p);
        return null;
      case "select":
        return this.startSelect(p, tolerance, event.shiftKey);
      default:
        return gestures.shapeGesture(board, ui, p, zoom);
    }
  }

  private startSelect(p: Point, tolerance: number, shift: boolean): gestures.Gesture {
    const { board, ui } = this;
    const { selection } = ui.get();
    const handle = this.handleAt(p);
    if (handle?.kind === "corner") return gestures.resizeGesture(board, selection, handle.box, handle.corner, p);
    if (handle) return gestures.endpointGesture(board, handle.el, handle.end);

    // A selected shape can be dragged by its empty middle, although it cannot be selected there.
    const hit = this.elementAt(p, tolerance) ?? board.getMany(selection).find((el) => !isLinear(el.type) && contains(boundsOf(el), p));
    if (!hit) return gestures.marqueeGesture(board, ui, p, shift);
    let next = selection;
    if (shift) next = selection.includes(hit.id) ? selection.filter((id) => id !== hit.id) : [...selection, hit.id];
    else if (!selection.includes(hit.id)) next = [hit.id];
    ui.set({ selection: next });
    return gestures.moveGesture(board, next, p, this.view.zoom);
  }

  private startText(p: Point) {
    const { color } = this.ui.get();
    const fontSize = 28;
    const id = this.board.add({ type: "text", x: p.x, y: p.y - fontSize * 0.6, color, fontSize });
    this.ui.set({ tool: "select", selection: [id], editing: id });
  }

  private onPointerMove = (event: PointerEvent) => {
    const at = this.position(event);
    if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, at);
    if (this.pinch) return this.movePinch();
    if (this.panFrom) {
      const { pointer, view } = this.panFrom;
      return this.setView({ ...view, x: view.x - (at.x - pointer.x) / view.zoom, y: view.y - (at.y - pointer.y) / view.zoom });
    }
    this.publish(this.toBoard(at));
    if (!this.gesture) return void (this.ui.get().tool === "select" && this.updateCursor(this.toBoard(at)));
    // Collected here, applied once per frame: at most 60 document changes a second whatever the mouse's rate.
    const events = event.getCoalescedEvents?.() ?? [];
    const points = (events.length > 0 ? events : [event]).map((each) => this.toBoard(this.position(each)));
    this.waiting = { points: [...(this.waiting?.points ?? []), ...points], shift: event.shiftKey };
    this.requestPaint();
  };

  private onPointerUp = (event: PointerEvent) => {
    this.pointers.delete(event.pointerId);
    if (this.pinch) {
      if (this.pointers.size === 0) this.pinch = null;
      return;
    }
    if (this.panFrom) {
      this.panFrom = null;
      return this.updateCursor();
    }
    if (!this.gesture) return;
    if (event.type === "pointercancel") return void this.cancelGesture();
    this.applyWaiting();
    const { gesture } = this;
    this.gesture = null;
    gesture.end();
    this.requestPaint();
  };

  private applyWaiting() {
    const { waiting } = this;
    this.waiting = null;
    if (waiting) this.gesture?.move(waiting.points, waiting);
  }

  private onDoubleClick = (event: MouseEvent) => {
    if (this.ui.get().tool !== "select") return;
    const p = this.toBoard(this.position(event));
    const el = this.elementAt(p, 4) ?? this.topmost((each) => hasLabel(each.type) && contains(boundsOf(each), p));
    this.board.checkpoint();
    if (!el) return this.startText(p);
    if (hasLabel(el.type)) this.ui.set({ selection: [el.id], editing: el.id });
  };

  private onWheel = (event: WheelEvent) => {
    event.preventDefault();
    this.autoFit = false;
    cancelAnimationFrame(this.animation);
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 20 : 1;
    const [dx, dy] = [event.deltaX * unit, event.deltaY * unit];
    if (event.ctrlKey || event.metaKey) {
      const factor = Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.008);
      return this.zoomTo(this.view.zoom * factor, this.position(event));
    }
    this.setView({ ...this.view, x: this.view.x + dx / this.view.zoom, y: this.view.y + dy / this.view.zoom });
  };

  private pinchNow() {
    const [a, b] = [...this.pointers.values()] as [Point, Point];
    return { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }

  private startPinch() {
    this.cancelGesture();
    this.panFrom = null;
    this.pinch = { ...this.pinchNow(), view: this.view };
  }

  private movePinch() {
    if (!this.pinch || this.pointers.size < 2) return;
    const { distance, middle } = this.pinchNow();
    const { view } = this.pinch;
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, (view.zoom * distance) / this.pinch.distance));
    const fixed = { x: this.pinch.middle.x / view.zoom + view.x, y: this.pinch.middle.y / view.zoom + view.y };
    this.setView({ x: fixed.x - middle.x / zoom, y: fixed.y - middle.y / zoom, zoom });
  }

  private topmost(matches: (el: BoardElement) => boolean) {
    return this.board.all().findLast(matches);
  }

  private elementAt(p: Point, tolerance: number) {
    return this.topmost((el) => hits(el, p, tolerance));
  }

  private handleAt(p: Point) {
    const selected = this.board.getMany(this.ui.get().selection);
    const near = (q: Point) => Math.hypot(p.x - q.x, p.y - q.y) * this.view.zoom <= HANDLE_REACH;
    const [only] = selected;
    if (selected.length === 1 && only && isLinear(only.type)) {
      if (near({ x: only.x + only.w, y: only.y + only.h })) return { kind: "endpoint", el: only, end: "end" } as const;
      if (near(only)) return { kind: "endpoint", el: only, end: "start" } as const;
      return null;
    }
    const box = this.board.boundsOf(this.ui.get().selection);
    if (!box) return null;
    const corner = corners(grow(box, SELECTION_GAP / this.view.zoom)).find(({ at }) => near(at));
    return corner ? ({ kind: "corner", box, corner: corner.name } as const) : null;
  }

  private updateCursor(p?: Point) {
    const { tool } = this.ui.get();
    let cursor = "crosshair";
    if (this.panFrom) cursor = "grabbing";
    else if (this.spaceDown || tool === "hand") cursor = "grab";
    else if (tool === "text") cursor = "text";
    else if (tool === "select") {
      const handle = p && this.handleAt(p);
      if (handle?.kind === "corner") cursor = handle.corner === "nw" || handle.corner === "se" ? "nwse-resize" : "nesw-resize";
      else if (handle) cursor = "move";
      else cursor = p && this.elementAt(p, 6 / this.view.zoom) ? "move" : "default";
    }
    this.canvas.style.cursor = cursor;
  }

  // --- presence ----------------------------------------------------------------------------------------------------

  private lastPublished = 0;
  private publishTimer: ReturnType<typeof setTimeout> | undefined;

  private publish(cursor: Point | null) {
    clearTimeout(this.publishTimer);
    const send = () => {
      this.lastPublished = performance.now();
      this.awareness.setLocalStateField("cursor", cursor && { x: Math.round(cursor.x), y: Math.round(cursor.y) });
    };
    const wait = this.lastPublished + PRESENCE_INTERVAL_MS - performance.now();
    if (wait <= 0) send();
    else this.publishTimer = setTimeout(() => !this.cleanup.signal.aborted && send(), wait);
  }

  private onPresence = () => {
    this.peers = readPeers(this.awareness);
    if (this.peers.some((peer) => peer.selection.length > 0) || this.hadPeerSelection) this.requestPaint();
    this.hadPeerSelection = this.peers.some((peer) => peer.selection.length > 0);
  };
  private hadPeerSelection = false;

  // --- reacting to changes -------------------------------------------------------------------------------------------

  private onBoardChange = () => {
    const { selection, editing } = this.ui.get();
    // Somebody else, or an undo, may have removed what is selected here.
    if (selection.some((id) => !this.board.get(id))) this.ui.set({ selection: selection.filter((id) => this.board.get(id)) });
    if (editing && !this.board.get(editing)) this.ui.set({ editing: null });
    if (this.autoFit && this.board.all().length > 0) this.fit(false);
    this.requestPaint();
  };

  private sentSelection: readonly string[] = [];

  private onUiChange = () => {
    const { selection } = this.ui.get();
    if (selection !== this.sentSelection) {
      this.sentSelection = selection;
      this.awareness.setLocalStateField("selection", selection.slice(0, 500));
    }
    this.updateCursor();
    this.requestPaint();
  };

  private resize() {
    const ratio = devicePixelRatio || 1;
    const { clientWidth, clientHeight } = this.canvas;
    const empty = this.canvas.width === 300 && this.view.x === 0;
    this.canvas.width = Math.round(clientWidth * ratio);
    this.canvas.height = Math.round(clientHeight * ratio);
    if (empty) this.view = { x: -clientWidth / 2, y: -clientHeight / 2, zoom: 1 };
    this.paint(); // now, not next frame: changing the size has just cleared the canvas
  }

  // --- painting ----------------------------------------------------------------------------------------------------

  requestPaint = () => {
    if (this.cleanup.signal.aborted) return;
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.applyWaiting();
      this.paint();
    });
  };

  private paint() {
    const { ctx, canvas, view } = this;
    const ratio = canvas.width / Math.max(1, canvas.clientWidth);
    const palette = paletteFor(isDark());
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = palette.board;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    this.paintDots(palette, ratio);

    const scale = view.zoom * ratio;
    ctx.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
    const visible = { x: view.x, y: view.y, w: canvas.clientWidth / view.zoom, h: canvas.clientHeight / view.zoom };
    drawElements(ctx, this.board.all(), visible, palette, this.ui.get().editing);
    this.paintSelections(palette);
    this.painted.forEach((listener) => listener());
  }

  private paintDots(palette: Palette, ratio: number) {
    const { ctx, canvas, view } = this;
    let step = 24;
    while (step * view.zoom < 16) step *= 2;
    const gap = step * view.zoom * ratio;
    const size = Math.max(1, Math.round(1.5 * ratio));
    const offset = (at: number) => ((-at * view.zoom * ratio) % gap + gap) % gap;
    ctx.fillStyle = palette.dot;
    for (let y = offset(view.y); y < canvas.height; y += gap) {
      for (let x = offset(view.x); x < canvas.width; x += gap) ctx.fillRect(Math.round(x), Math.round(y), size, size);
    }
  }

  private paintSelections(palette: Palette) {
    const { ctx, view, board, ui } = this;
    const px = 1 / view.zoom;
    const outline = (box: Rect, color: string, width: number, dash: number[] = []) => {
      const { x, y, w, h } = grow(box, SELECTION_GAP * px);
      ctx.strokeStyle = color;
      ctx.lineWidth = width * px;
      ctx.setLineDash(dash.map((length) => length * px));
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    };

    for (const peer of this.peers) {
      for (const el of board.getMany(peer.selection)) outline(boundsOf(el), peer.color, 2, [6, 4]);
    }

    const { selection, editing } = ui.get();
    const selected = board.getMany(selection);
    const box = board.boundsOf(selection);
    if (box) {
      if (selected.length > 1) selected.forEach((el) => outline(boundsOf(el), palette.accent, 1));
      const [only] = selected;
      const line = selected.length === 1 && only && isLinear(only.type) ? only : null;
      if (!line) outline(box, palette.accent, 1.5);
      const handles = line
        ? [{ x: line.x, y: line.y }, { x: line.x + line.w, y: line.y + line.h }]
        : corners(grow(box, SELECTION_GAP * px)).map(({ at }) => at);
      ctx.fillStyle = palette.board;
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.5 * px;
      if (!editing) {
        for (const { x, y } of handles) {
          ctx.beginPath();
          ctx.arc(x, y, 5 * px, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    const marquee = this.gesture?.marquee;
    if (marquee) {
      ctx.strokeStyle = ctx.fillStyle = palette.accent;
      ctx.globalAlpha = 0.1;
      ctx.fillRect(marquee.x, marquee.y, marquee.w, marquee.h);
      ctx.globalAlpha = 1;
      ctx.lineWidth = px;
      ctx.strokeRect(marquee.x, marquee.y, marquee.w, marquee.h);
    }
    this.publishSelectionBox(this.gesture || editing ? null : box);
  }

  private publishSelectionBox(box: Rect | null) {
    const { zoom } = this.view;
    const next = box && { ...this.toScreen(box), w: box.w * zoom, h: box.h * zoom };
    const now = this.ui.get().selectionBox;
    const same = next === now || (next && now && next.x === now.x && next.y === now.y && next.w === now.w && next.h === now.h);
    if (!same) this.ui.set({ selectionBox: next });
  }
}

function corners({ x, y, w, h }: Rect): { name: Corner; at: Point }[] {
  return [
    { name: "nw", at: { x, y } },
    { name: "ne", at: { x: x + w, y } },
    { name: "sw", at: { x, y: y + h } },
    { name: "se", at: { x: x + w, y: y + h } },
  ];
}
