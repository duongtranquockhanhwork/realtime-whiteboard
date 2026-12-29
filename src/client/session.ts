import { IndexeddbPersistence } from "y-indexeddb";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { Board } from "../board/board";
import { SyncClient } from "../sync/syncClient";
import { loadProfile } from "./profile";
import { loadBoardFont, measureText } from "./stage/text";
import { UiStore } from "./store";

export interface Session {
  roomId: string;
  board: Board;
  sync: SyncClient;
  awareness: Awareness;
  ui: UiStore;
  destroy(): void;
}

/** Everything that lives exactly as long as one open board. */
export function openSession(roomId: string): Session {
  const doc = new Y.Doc();
  const board = new Board(doc, { measureText });
  const ui = new UiStore();
  const awareness = new Awareness(doc);
  awareness.setLocalState({ profile: loadProfile(), cursor: null, selection: [] });

  // Two copies are kept: IndexedDB survives a closed tab without a network, the server shares with others.
  // Which one loads first does not matter, both are merged into the same document.
  const local = new IndexeddbPersistence(`phan:${roomId}`, doc);
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const sync = new SyncClient(`${scheme}://${location.host}/ws/${roomId}`, doc, awareness);

  const events = new AbortController();
  const { signal } = events;
  addEventListener("offline", () => sync.disconnect(), { signal });
  addEventListener("online", () => sync.connect(), { signal });
  // Background tabs have slow timers, so do not make a returning user wait for the backoff.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && navigator.onLine && sync.getState().status === "offline") sync.connect();
  }, { signal });
  if (navigator.onLine) sync.connect();

  void loadBoardFont().then(() => board.remeasure());

  return {
    roomId,
    board,
    sync,
    awareness,
    ui,
    destroy() {
      events.abort();
      sync.destroy();
      board.destroy();
      awareness.destroy();
      void local.destroy();
      doc.destroy();
    },
  };
}
