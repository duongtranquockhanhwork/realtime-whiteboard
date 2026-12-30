import type { Awareness } from "y-protocols/awareness";
import type { Board } from "../../board/board";
import { attachEnd, canAttach } from "../../board/connect";
import { boundsOf, contains, hits, intersects } from "../../board/geometry";
import { hasLabel, isLinear, type BoardElement, type Point, type Rect } from "../../board/types";
import { readPeers, type Peer } from "../profile";
import type { Session } from "../session";
import type { UiStore } from "../store";
import { isDark, onThemeChange } from "../theme";
import { onBitmapReady } from "./bitmaps";
import { drawElements } from "./draw";
import * as gestures from "./gestures";
import { handlesOf, paintDots, paintOverlay } from "./overlay";
import { paletteFor } from "./palette";
import { Presence } from "./presence";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 6;
const HANDLE_REACH = 11;
const NOWHERE: Point = { x: Infinity, y: Infinity };

/** Screen position = (board position - view position) * zoom. */
export interface View extends Point {
  zoom: number;
}

const clampZoom = (zoom: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
const prefersStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The view a share `k` of the way from `a` to `b`. */
const mix = (a: View, b: View, k: number): View => ({
  x: a.x + (b.x - a.x) * k,
  y: a.y + (b.y - a.y) * k,
  zoom: a.zoom + (b.zoom - a.zoom) * k,
});

/** Owns the canvas: what part of the board is visible, pointer input, and painting. */
export class Stage {
  view: View = { x: 0, y: 0, zoom: 1 };
  private readonly ctx: CanvasRenderingContext2D;
  private readonly board: Board;
  private readonly ui: UiStore;
  private readonly awareness: Awareness;
  private readonly presence: Presence;
  private readonly cleanup = new AbortController();
  private readonly painted = new Set<() => void>();
  private gesture: gestures.Gesture | null = null;
  private waiting: { points: Point[]; keys: gestures.Keys } | null = null;
  /** What an arrow started here would attach to, shown before it is drawn. */
  private hovered: string | undefined;
  /** Every finger or button that is down. */
  private readonly pointers = new Map<number, Point>();
  private hoverPoint: Point | null = null;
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
    this.presence = new Presence(this.awareness);
    this.peers = readPeers(this.awareness);

    const { signal } = this.cleanup;
    const listen = <K extends keyof HTMLElementEventMap>(type: K, handler: (event: HTMLElementEventMap[K]) => void) =>
      canvas.addEventListener(type, handler, { signal, passive: false });
    listen("pointerdown", this.onPointerDown);
    listen("pointermove", this.onPointerMove);
    listen("pointerup", this.onPointerUp);
    listen("pointercancel", this.onPointerUp);
    listen("pointerleave", this.onPointerLeave);
    listen("dblclick", this.onDoubleClick);
    listen("wheel", this.onWheel);
    listen("contextmenu", (event) => event.preventDefault());

    const resize = new ResizeObserver(() => this.resize());
    resize.observe(canvas);
    const stops = [
      this.board.subscribe(this.onBoardChange),
      this.ui.subscribe(this.onUiChange),
      onThemeChange(() => this.requestPaint()),
      onBitmapReady(() => this.requestPaint()),
      () => resize.disconnect(),
    ];
    this.awareness.on("change", this.onPresence);
    signal.addEventListener("abort", () => {
      stops.forEach((stop) => stop());
      this.awareness.off("change", this.onPresence);
      this.presence.destroy();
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

  private get middle(): Point {
    return { x: this.canvas.clientWidth / 2, y: this.canvas.clientHeight / 2 };
  }

  /** Where something pasted goes: under the mouse, or in the middle of the screen. */
  get dropPoint(): Point {
    return this.toBoard(this.hoverPoint ?? this.middle);
  }

  /** The part of the board that is on the screen. */
  private get visible(): Rect {
    const { x, y, zoom } = this.view;
    return { x, y, w: this.canvas.clientWidth / zoom, h: this.canvas.clientHeight / zoom };
  }

  private setView(view: View) {
    this.view = view;
    this.ui.set({ zoom: view.zoom });
    this.showView();
    this.requestPaint();
  }

  /** The user takes the view into their own hands. */
  private takeOver() {
    this.autoFit = false;
    cancelAnimationFrame(this.animation);
    this.ui.set({ following: null });
    this.showView();
  }

  /** Zooms so that the board position under `at` (screen) stays under it. */
  zoomTo(zoom: number, at: Point = this.middle) {
    this.takeOver();
    const fixed = this.toBoard(at);
    const next = clampZoom(zoom);
    this.setView({ x: fixed.x - at.x / next, y: fixed.y - at.y / next, zoom: next });
  }

  /** All of `area`, centred, in the part of the screen that no toolbar covers. */
  private viewOn(area: Rect): View {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const margin = { side: Math.min(56, width * 0.06), top: 80, bottom: width < 1260 ? 128 : 92 };
    const free = { w: width - 2 * margin.side, h: Math.max(80, height - margin.top - margin.bottom) };
    const zoom = Math.max(MIN_ZOOM, Math.min(1.25, free.w / Math.max(1, area.w), free.h / Math.max(1, area.h)));
    return {
      zoom,
      x: area.x + area.w / 2 - width / 2 / zoom,
      y: area.y + area.h / 2 - (margin.top + free.h / 2) / zoom,
    };
  }

  fit() {
    const area = this.board.boundsOf();
    const { x, y } = this.middle;
    this.glideTo(area ? this.viewOn(area) : { x: -x, y: -y, zoom: 1 });
  }

  private glideTo(target: View) {
    this.takeOver();
    if (prefersStill()) return this.setView(target);
    const from = this.view;
    const startedAt = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - startedAt) / 380));
      this.setView(mix(from, target, 1 - (1 - t) ** 3));
      if (t < 1) this.animation = requestAnimationFrame(step);
    };
    this.animation = requestAnimationFrame(step);
  }

  /** Looks along with somebody until they leave or this user moves the view. Null stops. */
  follow(clientId: number | null) {
    this.takeOver();
    this.ui.set({ following: clientId });
    this.chase();
  }

  /** Moves a part of the way in every frame: their view arrives in steps, and this makes it one smooth movement. */
  private chase = () => {
    const { following } = this.ui.get();
    if (following === null) return;
    cancelAnimationFrame(this.animation);
    const peer = this.peers.find(({ clientId }) => clientId === following);
    if (!peer) return this.ui.set({ following: null });
    if (!peer.view) return;
    const { x, y } = this.middle;
    const zoom = clampZoom(Math.min((2 * x) / peer.view.w, (2 * y) / peer.view.h));
    const target = { x: peer.view.x + peer.view.w / 2 - x / zoom, y: peer.view.y + peer.view.h / 2 - y / zoom, zoom };
    const next = mix(this.view, target, prefersStill() ? 1 : 0.22);
    const left = Math.hypot(next.x - target.x, next.y - target.y) * zoom + Math.abs(next.zoom / zoom - 1) * 1000;
    this.setView(left < 0.5 ? target : next);
    if (left >= 0.5) this.animation = requestAnimationFrame(this.chase);
  };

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

  /** The board position under the mouse or finger. */
  pointAt = (event: MouseEvent) => this.toBoard(this.position(event));

  private position(event: MouseEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private onPointerDown = (event: PointerEvent) => {
    event.preventDefault();
    // Clicking away has to finish typing first, and preventDefault stops the browser from moving the focus.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.takeOver();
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
        return gestures.textGesture(() => this.startText(p));
      case "line":
      case "arrow":
        return gestures.lineGesture(board, ui, p, zoom, tolerance);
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
    if (handle) return gestures.endpointGesture(board, handle.el, handle.end, tolerance);

    // A selected shape can be dragged by its empty middle, although it cannot be selected there.
    const hit = this.elementAt(p, tolerance) ?? board.getMany(selection).find((el) => !isLinear(el.type) && contains(boundsOf(el), p));
    if (!hit) return gestures.marqueeGesture(board, ui, p, shift);
    let next = selection;
    if (shift) next = selection.includes(hit.id) ? selection.filter((id) => id !== hit.id) : [...selection, hit.id];
    else if (!selection.includes(hit.id)) next = [hit.id];
    ui.set({ selection: next });
    const { visible } = this;
    const still = board.all().filter((el) => canAttach(el) && !next.includes(el.id)).map(boundsOf);
    return gestures.moveGesture(board, next, p, this.view.zoom, still.filter((box) => intersects(box, visible)));
  }

  private startText(p: Point) {
    const { color, size } = this.ui.get();
    const fontSize = gestures.TEXT_SIZES[size];
    const id = this.board.add({ type: "text", x: p.x, y: p.y - fontSize * 0.6, color, fontSize });
    this.ui.set({ tool: "select", selection: [id], editing: id });
  }

  private onPointerMove = (event: PointerEvent) => {
    const at = this.position(event);
    this.hoverPoint = event.pointerType === "mouse" ? at : null;
    if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, at);
    if (this.pinch) return this.movePinch();
    if (this.panFrom) {
      const { pointer, view } = this.panFrom;
      return this.setView({ ...view, x: view.x - (at.x - pointer.x) / view.zoom, y: view.y - (at.y - pointer.y) / view.zoom });
    }
    this.presence.show({ cursor: rounded(this.toBoard(at)) });
    if (!this.gesture) return this.hover(this.toBoard(at));
    // Collected here, applied once per frame: at most 60 document changes a second whatever the mouse's rate.
    const events = event.getCoalescedEvents?.() ?? [];
    const points = (events.length > 0 ? events : [event]).map(this.pointAt);
    const keys = { shift: event.shiftKey, free: event.ctrlKey || event.metaKey };
    this.waiting = { points: [...(this.waiting?.points ?? []), ...points], keys };
    this.requestPaint();
  };

  /** What moving over the board shows before anything is pressed. */
  private hover(p: Point) {
    const { tool } = this.ui.get();
    if (tool === "select") this.updateCursor(p);
    const target = tool === "arrow" || tool === "line" ? attachEnd(this.board.all(), p, NOWHERE, 6 / this.view.zoom)?.id : undefined;
    if (target !== this.hovered) this.requestPaint();
    this.hovered = target;
  }

  private onPointerLeave = () => {
    this.hoverPoint = null;
    this.hovered = undefined;
    this.presence.show({ cursor: null });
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
    if (waiting) this.gesture?.move(waiting.points, waiting.keys);
  }

  private onDoubleClick = (event: MouseEvent) => {
    if (this.ui.get().tool !== "select") return;
    const p = this.pointAt(event);
    const el = this.elementAt(p, 4) ?? this.topmost((each) => canAttach(each) && contains(boundsOf(each), p));
    this.board.checkpoint();
    if (!el) return this.startText(p);
    if (hasLabel(el.type)) this.ui.set({ selection: [el.id], editing: el.id });
  };

  private onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 20 : 1;
    const [dx, dy] = [event.deltaX * unit, event.deltaY * unit];
    if (event.ctrlKey || event.metaKey) {
      const factor = Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.008);
      return this.zoomTo(this.view.zoom * factor, this.position(event));
    }
    this.takeOver();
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
    const zoom = clampZoom((view.zoom * distance) / this.pinch.distance);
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
    const { selection } = this.ui.get();
    const selected = this.board.getMany(selection);
    const near = (q: Point) => Math.hypot(p.x - q.x, p.y - q.y) * this.view.zoom <= HANDLE_REACH;
    const [only] = selected;
    if (selected.length === 1 && only && isLinear(only.type)) {
      if (near({ x: only.x + only.w, y: only.y + only.h })) return { kind: "endpoint", el: only, end: "to" } as const;
      if (near(only)) return { kind: "endpoint", el: only, end: "from" } as const;
      return null;
    }
    const box = this.board.boundsOf(selection);
    const corner = box && handlesOf(box, this.view.zoom).find(({ at }) => near(at));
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

  // --- other people --------------------------------------------------------------------------------------------------

  /** Somebody who is following has no view of their own: two people following each other would never come to rest. */
  private showView() {
    if (this.ui.get().following === null) this.presence.show({ view: rounded(this.visible) });
  }

  private onPresence = () => {
    this.peers = readPeers(this.awareness);
    this.chase();
    const haveSelection = this.peers.some((peer) => peer.selection.length > 0);
    if (haveSelection || this.hadPeerSelection) this.requestPaint();
    this.hadPeerSelection = haveSelection;
  };
  private hadPeerSelection = false;

  // --- reacting to changes -------------------------------------------------------------------------------------------

  private onBoardChange = () => {
    const { selection, editing } = this.ui.get();
    // Somebody else, or an undo, may have removed what is selected here.
    if (selection.some((id) => !this.board.get(id))) this.ui.set({ selection: selection.filter((id) => this.board.get(id)) });
    if (editing && !this.board.get(editing)) this.ui.set({ editing: null });
    const area = this.autoFit && this.board.boundsOf();
    if (area) this.setView(this.viewOn(area));
    this.requestPaint();
  };

  private sentSelection: readonly string[] = [];

  private onUiChange = () => {
    const { selection } = this.ui.get();
    if (selection !== this.sentSelection) {
      this.sentSelection = selection;
      this.presence.show({ selection: selection.slice(0, 500) });
    }
    this.updateCursor();
    this.requestPaint();
  };

  private resize() {
    const ratio = devicePixelRatio || 1;
    const { clientWidth, clientHeight } = this.canvas;
    const isFirst = this.canvas.width === 300 && this.view.x === 0;
    this.canvas.width = Math.round(clientWidth * ratio);
    this.canvas.height = Math.round(clientHeight * ratio);
    if (isFirst) this.view = { x: -clientWidth / 2, y: -clientHeight / 2, zoom: 1 };
    this.showView();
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
    const { ctx, canvas, view, board } = this;
    const { selection, editing } = this.ui.get();
    const ratio = canvas.width / Math.max(1, canvas.clientWidth);
    const palette = paletteFor(isDark());
    const overlay = this.gesture?.overlay ?? { targets: this.hovered ? [this.hovered] : [] };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = palette.board;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    paintDots(ctx, view, ratio, palette.dot);

    const scale = view.zoom * ratio;
    ctx.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
    drawElements(ctx, board.all(), this.visible, palette, { editing, faded: overlay.faded });
    paintOverlay(ctx, { board, zoom: view.zoom, palette, peers: this.peers, selection, editing: editing !== null, overlay });
    this.painted.forEach((listener) => listener());
    this.publishSelectionBox(this.gesture || editing ? null : board.boundsOf(selection));
  }

  private publishSelectionBox(box: Rect | null) {
    const { zoom } = this.view;
    const next = box && { ...this.toScreen(box), w: box.w * zoom, h: box.h * zoom };
    const now = this.ui.get().selectionBox;
    const same = next === now || (next && now && next.x === now.x && next.y === now.y && next.w === now.w && next.h === now.h);
    if (!same) this.ui.set({ selectionBox: next });
  }
}

/** Whole units are precise enough to show others, and shorter to send. */
function rounded<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).map(([key, number]) => [key, Math.round(number)])) as T;
}
