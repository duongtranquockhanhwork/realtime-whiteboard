import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { Board } from "../board/board";
import { SyncClient } from "../sync/syncClient";
import { openLocalCopy } from "./boards";
import { socketUrl, type BoardLink } from "./links";
import { loadProfile } from "./profile";
import { loadBoardFont, measureText } from "./stage/text";
import { UiStore } from "./store";

export interface Session {
  link: BoardLink;
  canEdit: boolean;
  board: Board;
  sync: SyncClient;
  awareness: Awareness;
  ui: UiStore;
  destroy(): void;
}

/** Everything that lives exactly as long as one open board. */
export function openSession(link: BoardLink): Session {
  const canEdit = link.key !== null;
  const doc = new Y.Doc();
  const board = new Board(doc, { measureText, readOnly: !canEdit });
  const ui = new UiStore(canEdit ? {} : { tool: "hand" });
  const awareness = new Awareness(doc);
  awareness.setLocalState({ profile: loadProfile(), cursor: null, selection: [], watching: !canEdit });

  // Two copies are kept: IndexedDB survives a closed tab without a network, the server shares with others.
  // Which one loads first does not matter, both are merged into the same document.
  const local = openLocalCopy(link, doc);
  const sync = new SyncClient(socketUrl(link), doc, awareness, { readOnly: !canEdit });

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
    link,
    canEdit,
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
