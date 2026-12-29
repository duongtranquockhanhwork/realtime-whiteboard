import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import * as Y from "yjs";
import { boundsOf, unionOf } from "./geometry";
import { fromShared, quantize, toShared, type MeasureText, type SharedElement } from "./schema";
import type { BoardElement, ElementPatch, NewElement } from "./types";

const roughMeasure: MeasureText = (text, fontSize) => {
  const lines = text.split("\n");
  return { w: Math.max(...lines.map((line) => line.length)) * fontSize * 0.5, h: lines.length * fontSize * 1.25 };
};

export interface BoardOptions {
  measureText?: MeasureText;
}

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
  private readonly listeners = new Set<() => void>();
  private readonly measureText: MeasureText;
  private sorted: BoardElement[] | null = null;
  /** Marks a change as made by this user on this device. Undo looks only at these. */
  private readonly local = Symbol("local edit");

  constructor(
    readonly doc: Y.Doc,
    options: BoardOptions = {},
  ) {
    this.measureText = options.measureText ?? roughMeasure;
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

  /** Bottom to top. Equal order keys (two people adding at the same moment) fall back to the id, so all agree. */
  all(): readonly BoardElement[] {
    return (this.sorted ??= [...this.copies.values()].sort((a, b) =>
      a.z === b.z ? (a.id < b.id ? -1 : 1) : a.z < b.z ? -1 : 1,
    ));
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
    return this.doc.transact(change, this.local);
  }

  setTitle(title: string) {
    this.transact(() => this.meta.set("title", title));
  }

  add(element: NewElement): string {
    return this.addAll([element])[0]!;
  }

  /** Adds elements on top, the last one topmost. */
  addAll(elements: readonly NewElement[]): string[] {
    const keys = this.keysAtEnd("top", elements.length);
    return this.transact(() =>
      elements.map((element, i) => {
        const id = crypto.randomUUID().slice(0, 13);
        this.elements.set(id, toShared(quantizePatch(element), keys[i]!));
        return id;
      }),
    );
  }

  /** Writes only the fields that differ, so that untouched fields cannot overwrite somebody else's change. */
  update(id: string, patch: ElementPatch) {
    const shared = this.elements.get(id);
    if (!shared) return; // deleted by somebody else in the middle of our gesture
    this.transact(() => {
      for (const [key, value] of Object.entries(quantizePatch(patch))) {
        if (shared.get(key) !== value) shared.set(key, value);
      }
    });
  }

  updateMany(ids: Iterable<string>, patch: (element: BoardElement) => ElementPatch) {
    const elements = this.getMany(ids);
    this.transact(() => elements.forEach((element) => this.update(element.id, patch(element))));
  }

  appendPoints(id: string, points: number[]) {
    const shared = this.elements.get(id)?.get("points");
    if (shared instanceof Y.Array && points.length > 0) this.transact(() => shared.push(points));
  }

  remove(ids: Iterable<string>) {
    const present = [...ids].filter((id) => this.elements.has(id));
    if (present.length > 0) this.transact(() => present.forEach((id) => this.elements.delete(id)));
  }

  /** Copies keep their relative order and land on top. */
  duplicate(sources: readonly BoardElement[], dx: number, dy: number): string[] {
    const ordered = [...sources].sort((a, b) => (a.z < b.z ? -1 : 1));
    return this.addAll(ordered.map(({ id: _id, z: _z, ...rest }) => ({ ...rest, x: rest.x + dx, y: rest.y + dy })));
  }

  restack(ids: Iterable<string>, end: "top" | "bottom") {
    const chosen = this.getMany(ids).sort((a, b) => (a.z < b.z ? -1 : 1));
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
    for (const id of ids) {
      const copy = fromShared(id, this.elements.get(id), this.measureText, this.copies.get(id));
      if (copy) this.copies.set(id, copy);
      else this.copies.delete(id);
    }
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

const COORDINATES: readonly string[] = ["x", "y", "w", "h", "fontSize"] satisfies (keyof ElementPatch)[];

function quantizePatch<T extends ElementPatch>(patch: T): T {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  return Object.fromEntries(entries.map(([key, value]) => [key, COORDINATES.includes(key) ? quantize(value as number) : value])) as T;
}
