/** The boards kept in this browser: the list on the home page, new boards made from a file, and unsent changes. */
import { IndexeddbPersistence } from "y-indexeddb";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { Board } from "../board/board";
import type { BoardFile } from "../board/boardFile";
import { createKey } from "../shared/roomId";
import { SyncClient } from "../sync/syncClient";
import { editPath, readLink, socketUrl, type BoardLink } from "./links";

export interface RecentBoard {
  path: string;
  title: string;
  openedAt: number;
  /** The board was closed before the server had everything. */
  unsent: boolean;
}

const KEY = "phan.recent";

export function recentBoards(): RecentBoard[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(list)) return [];
    // Version 1.0 stored the key of a board instead of its address.
    const boards = list.map(({ id, ...board }) => ({ path: editPath(id), unsent: false, ...board }));
    return boards.filter(({ path, openedAt }) => typeof path === "string" && Number.isFinite(openedAt));
  } catch {
    return [];
  }
}

function save(boards: RecentBoard[]) {
  // Never drop a board that still has something to send, however long the list gets.
  localStorage.setItem(KEY, JSON.stringify(boards.filter((board, i) => i < 8 || board.unsent)));
}

export const forgetBoard = (path: string) => save(recentBoards().filter((board) => board.path !== path));

export function rememberBoard(path: string, title: string, unsent: boolean) {
  save([{ path, title, unsent, openedAt: Date.now() }, ...recentBoards().filter((board) => board.path !== path)]);
}

const markSent = (path: string) => save(recentBoards().map((board) => (board.path === path ? { ...board, unsent: false } : board)));

/** IndexedDB keeps a copy of every opened board, so that it can be read and changed without a network. */
export const openLocalCopy = ({ key, roomId }: BoardLink, doc: Y.Doc) =>
  new IndexeddbPersistence(key ? `phan:${key}` : `phan:view:${roomId}`, doc);

/** Stores a new board in this browser and returns its key. Opening it sends it to the server, now or when there is one. */
export async function createBoard({ title, elements }: BoardFile): Promise<string> {
  const key = createKey();
  const doc = new Y.Doc();
  const board = new Board(doc);
  if (title) board.setTitle(title);
  board.duplicate(elements, 0, 0);
  const copy = openLocalCopy({ key, roomId: "" }, doc);
  await copy.whenSynced;
  await copy.destroy();
  board.destroy();
  doc.destroy();
  return key;
}

/**
 * Sends what was drawn offline in boards that have been closed since, so that nobody has to remember to open them
 * again. Runs until `signal` stops it and calls `onSent` after each board.
 */
export function sendUnsentBoards(onSent: () => void, signal: AbortSignal) {
  for (const { path, unsent } of recentBoards()) {
    const link = readLink(path);
    if (!unsent || !link?.key) continue;
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    awareness.setLocalState(null); // nobody is looking at the board, so do not show up on it
    const copy = openLocalCopy(link, doc);
    const sync = new SyncClient(socketUrl(link), doc, awareness);
    const stop = () => {
      sync.destroy();
      awareness.destroy();
      void copy.destroy();
      doc.destroy();
    };
    signal.addEventListener("abort", stop);
    void copy.whenSynced.then(() => {
      if (signal.aborted) return;
      sync.subscribe(() => {
        const { status, saved } = sync.getState();
        if (status !== "online" || !saved) return;
        signal.removeEventListener("abort", stop);
        stop();
        markSent(path);
        onSent();
      });
      sync.connect();
    });
  }
}
