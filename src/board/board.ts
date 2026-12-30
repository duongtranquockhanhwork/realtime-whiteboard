import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import * as Y from "yjs";
import { randomId } from "../shared/roomId";
import { canAttach, connect } from "./connect";
import { boundsOf, unionOf } from "./geometry";
import { fromShared, quantize, toShared, type MeasureText, type SharedElement } from "./schema";
import { isLinear, type Anchor, type BoardElement, type ElementPatch, type NewElement } from "./types";

const roughMeasure: MeasureText = (text, fontSize) => {
  const lines = text.split("\n");
  return { w: Math.max(...lines.map((line) => line.length)) * fontSize * 0.5, h: lines.length * fontSize * 1.25 };
};

export interface BoardOptions {
  measureText?: MeasureText;
  /** For view links. Every write throws, so a forgotten check in the interface cannot make the copies drift apart. */
  readOnly?: boolean;
}

/** Bottom to top. Equal order keys (two people adding at the same moment) fall back to the id, so all agree. */
export const byOrder = (a: BoardElement, b: BoardElement) => (a.z === b.z ? (a.id < b.id ? -1 : 1) : a.z < b.z ? -1 : 1);

/**
 * The whiteboard's API over the shared document. All writes go through here.
 *
 * Reads come from a plain-object copy that is refreshed only for the elements each change touched, so drawing
 * a frame never walks CRDT structures.
 */
export class Board {
  readonly undoManager: Y.UndoManager;
  private readonly elements: Y.Map<SharedElement>;
  private readonly meta: Y.Map<unknown>;
  private readonly copies = new Map<string, BoardElement>();
  /** Arrows with an attached end: they change when what they are attached to does. */
  private readonly attached = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly measureText: MeasureText;
  readonly readOnly: boolean;
  private sorted: BoardElement[] | null = null;
  /** Marks a change as made by this user on this device. Undo looks only at these. */
  private readonly local = Symbol("local edit");

  constructor(
    readonly doc: Y.Doc,
    options: BoardOptions = {},
  ) {
    this.measureText = options.measureText ?? roughMeasure;
    this.readOnly = options.readOnly ?? false;
    this.elements = doc.getMap("elements");
    this.meta = doc.getMap("meta");
    this.undoManager = new Y.UndoManager(this.elements, {
      trackedOrigins: new Set([this.local]),
      // Steps are split by checkpoint(), not by time: a slow stroke is one step, two quick clicks are two.
      captureTimeout: Infinity,
    });
    this.elements.observeDeep(this.onChange);
    this.meta.observe(this.notify);
    this.refresh(this.elements.keys());
  }

  // --- reading ---------------------------------------------------------------------------------------------------

  /** Bottom to top. */
  all(): readonly BoardElement[] {
    return (this.sorted ??= [...this.copies.values()].sort(byOrder));
  }

  get(id: string) {
    return this.copies.get(id);
  }

  getMany(ids: Iterable<string>): BoardElement[] {
    return [...ids].flatMap((id) => this.copies.get(id) ?? []);
  }

  boundsOf(ids?: Iterable<string>) {
    return unionOf((ids ? this.getMany(ids) : [...this.copies.values()]).map(boundsOf));
  }

  textOf(id: string): Y.Text | undefined {
    const text = this.elements.get(id)?.get("text");
    return text instanceof Y.Text ? text : undefined;
  }

  get title(): string {
    const title = this.meta.get("title");
    return typeof title === "string" ? title.slice(0, 80) : "";
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  // --- writing ---------------------------------------------------------------------------------------------------

  /** Starts a new undo step. Call it once at the start of every gesture. */
  checkpoint() {
    this.undoManager.stopCapturing();
  }

  transact<T>(change: () => T): T {
    if (this.readOnly) throw new Error("This board was opened from a view link");
    return this.doc.transact(change, this.local);
  }

  setTitle(title: string) {
    this.transact(() => this.meta.set("title", title));
  }

  add(element: NewElement): string {
    return this.addAll([element])[0]!;
  }

  /** Adds elements on top, the last one topmost. */
  addAll(elements: readonly NewElement[], ids = elements.map(() => randomId(12))): string[] {
    const keys = this.keysAtEnd("top", elements.length);
    this.transact(() => elements.forEach((element, i) => this.elements.set(ids[i]!, toShared(quantizePatch(element), keys[i]!))));
    return ids;
  }

  /** Writes only the fields that differ, so that untouched fields cannot overwrite somebody else's change. */
  update(id: string, patch: ElementPatch) {
    const shared = this.elements.get(id);
    if (!shared) return; // deleted by somebody else in the middle of our gesture
    this.transact(() => {
      for (const [key, value] of Object.entries(quantizePatch(patch))) {
        if (!isSame(shared.get(key), value)) shared.set(key, value);
      }
    });
  }

  updateMany(ids: Iterable<string>, patch: (element: BoardElement) => ElementPatch) {
    const elements = this.getMany(ids);
    this.transact(() => elements.forEach((element) => this.update(element.id, patch(element))));
  }

  /**
   * Puts elements `dx, dy` away from where `originals` were. An arrow that moves together with something it is
   * attached to stays attached. One that is dragged away on its own lets go.
   */
  move(originals: readonly BoardElement[], dx: number, dy: number) {
    const moving = new Set(originals.map((el) => el.id));
    const comesAlong = (end: Anchor | null) => end !== null && moving.has(end.id);
    this.transact(() => {
      for (const { id, type, x, y, w, h, from, to } of originals) {
        const place = { x: x + dx, y: y + dy };
        const stays = comesAlong(from) || comesAlong(to) || (dx === 0 && dy === 0);
        this.update(id, isLinear(type) ? { ...place, w, h, from: stays ? from : null, to: stays ? to : null } : place);
      }
    });
  }

  appendPoints(id: string, points: number[]) {
    const shared = this.elements.get(id)?.get("points");
    if (shared instanceof Y.Array && points.length > 0) this.transact(() => shared.push(points));
  }

  /** Arrows that pointed at something removed stay where they are. */
  remove(ids: Iterable<string>) {
    const gone = new Set([...ids].filter((id) => this.elements.has(id)));
    if (gone.size === 0) return;
    this.transact(() => {
      for (const { id, x, y, w, h, from, to } of this.getMany(this.attached)) {
        const isCut = (end: Anchor | null) => end !== null && gone.has(end.id);
        if (gone.has(id) || !(isCut(from) || isCut(to))) continue;
        this.update(id, { x, y, w, h, from: isCut(from) ? null : from, to: isCut(to) ? null : to });
      }
      gone.forEach((id) => this.elements.delete(id));
    });
  }

  /** Copies keep their relative order and land on top. Arrows between them join the copies, not the originals. */
  duplicate(sources: readonly BoardElement[], dx: number, dy: number): string[] {
    const ordered = [...sources].sort(byOrder);
    const ids = ordered.map(() => randomId(12));
    const newIds = new Map(ordered.map(({ id }, i) => [id, ids[i]!]));
    const follow = (end: Anchor | null) => {
      const id = end && newIds.get(end.id);
      return id ? { ...end, id } : null;
    };
    const copies = ordered.map(({ id: _id, z: _z, label: _label, ...rest }) => ({
      ...rest,
      x: rest.x + dx,
      y: rest.y + dy,
      from: follow(rest.from),
      to: follow(rest.to),
    }));
    return this.addAll(copies, ids);
  }

  restack(ids: Iterable<string>, end: "top" | "bottom") {
    const chosen = this.getMany(ids).sort(byOrder);
    const keys = this.keysAtEnd(end, chosen.length);
    this.transact(() => chosen.forEach(({ id }, i) => this.update(id, { z: keys[i]! })));
  }

  destroy() {
    this.elements.unobserveDeep(this.onChange);
    this.meta.unobserve(this.notify);
    this.undoManager.destroy();
    this.listeners.clear();
  }

  /** Text boxes depend on font metrics, so they are measured again once the web font has loaded. */
  remeasure() {
    this.copies.clear();
    this.refresh(this.elements.keys());
    this.notify();
  }

  /** `count` ascending order keys beyond everything on the board. */
  private keysAtEnd(end: "top" | "bottom", count: number): string[] {
    let edge: string | null = null;
    // Read from the document: inside a transaction the copies are not refreshed yet.
    for (const shared of this.elements.values()) {
      const z = shared instanceof Y.Map ? shared.get("z") : undefined;
      if (typeof z !== "string" || (edge !== null && (end === "top" ? z <= edge : z >= edge))) continue;
      if (isOrderKey(z)) edge = z;
    }
    return end === "top" ? generateNKeysBetween(edge, null, count) : generateNKeysBetween(null, edge, count);
  }

  private onChange = (events: Y.YEvent<any>[]) => {
    const touched = new Set<string>();
    for (const event of events) {
      if (event.target === this.elements) event.keys.forEach((_change, id) => touched.add(id));
      else touched.add(String(event.path[0]));
    }
    this.refresh(touched);
    this.notify();
  };

  private refresh(ids: Iterable<string>) {
    const stale = new Set(ids);
    for (const { id, from, to } of this.getMany(this.attached)) {
      if ((from && stale.has(from.id)) || (to && stale.has(to.id))) stale.add(id);
    }
    for (const id of stale) {
      const copy = fromShared(id, this.elements.get(id), this.measureText, this.copies.get(id));
      if (copy) this.copies.set(id, copy);
      else this.copies.delete(id);
      if (copy?.from || copy?.to) this.attached.add(id);
      else this.attached.delete(id);
    }
    // Only now is everything an arrow may be attached to up to date.
    const find = (id: string) => this.getMany([id]).find(canAttach);
    for (const id of stale) if (this.attached.has(id)) this.copies.set(id, connect(this.copies.get(id)!, find));
    this.sorted = null;
  }

  private notify = () => this.listeners.forEach((listener) => listener());
}

function isOrderKey(key: string) {
  try {
    generateKeyBetween(key, null);
    return true;
  } catch {
    return false; // a hostile or damaged key must not break adding elements for everybody
  }
}

/** Anchors are small objects; everything else an element stores is a plain value. */
const isSame = (a: unknown, b: unknown) =>
  a === b || (typeof b === "object" && JSON.stringify(a ?? null) === JSON.stringify(b ?? null));

const COORDINATES: readonly string[] = ["x", "y", "w", "h", "fontSize"] satisfies (keyof ElementPatch)[];

function quantizePatch<T extends ElementPatch>(patch: T): T {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  return Object.fromEntries(entries.map(([key, value]) => [key, COORDINATES.includes(key) ? quantize(value as number) : value])) as T;
}
