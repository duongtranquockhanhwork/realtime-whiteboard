import type { Awareness } from "y-protocols/awareness";
import type { Point, Rect } from "../../board/types";

const INTERVAL_MS = 40;

interface Shown {
  cursor: Point | null;
  selection: readonly string[];
  /** The part of the board on this user's screen, for people who follow them. */
  view: Rect;
}

/** Tells the others where this user points and looks, in at most 25 messages a second. */
export class Presence {
  private waiting: Partial<Shown> = {};
  private lastSent = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly awareness: Awareness) {}

  show(change: Partial<Shown>) {
    Object.assign(this.waiting, change);
    if (this.timer) return;
    const wait = this.lastSent + INTERVAL_MS - performance.now();
    if (wait <= 0) this.send();
    else this.timer = setTimeout(this.send, wait);
  }

  destroy() {
    clearTimeout(this.timer);
  }

  private send = () => {
    this.timer = undefined;
    this.lastSent = performance.now();
    this.awareness.setLocalState({ ...this.awareness.getLocalState(), ...this.waiting });
    this.waiting = {};
  };
}
