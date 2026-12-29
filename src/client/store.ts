import { useSyncExternalStore } from "react";
import type { Color, ElementType, Fill, Rect, Size } from "../board/types";

export type Tool = "select" | "hand" | "eraser" | ElementType;

export interface UiState {
  tool: Tool;
  color: Color;
  noteColor: Color;
  fill: Fill;
  size: Size;
  selection: readonly string[];
  /** Element whose text is being typed. */
  editing: string | null;
  zoom: number;
  /** Selection box in screen pixels, or null while there is none or it is being dragged. */
  selectionBox: Rect | null;
}

const INITIAL: UiState = {
  tool: "select",
  color: "ink",
  noteColor: "amber",
  fill: "none",
  size: 4,
  selection: [],
  editing: null,
  zoom: 1,
  selectionBox: null,
};

/** State of this user's interface. Deliberately outside the shared document: nobody else should see my tool change. */
export class UiStore {
  private state = INITIAL;
  private readonly listeners = new Set<() => void>();

  get = () => this.state;

  set(change: Partial<UiState>) {
    const keys = Object.keys(change) as (keyof UiState)[];
    if (keys.every((key) => Object.is(this.state[key], change[key]))) return;
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
}

export const useUi = <T>(ui: UiStore, select: (state: UiState) => T): T =>
  useSyncExternalStore(ui.subscribe, () => select(ui.get()));
