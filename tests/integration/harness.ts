import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { Board } from "../../src/board/board";
import { startServer, type ServerOptions } from "../../src/server/app";
import { SyncClient, type SyncOptions } from "../../src/sync/syncClient";

/** Real server, real sockets, real files. Only the canvas is missing. */
export class Harness {
  private readonly cleanups: (() => unknown)[] = [];
  dataDir = "";
  port = 0;
  server!: Awaited<ReturnType<typeof startServer>>;

  async start(options: Partial<ServerOptions> = {}) {
    this.dataDir ||= await mkdtemp(join(tmpdir(), "board-"));
    this.server = await startServer({ port: this.port, dataDir: this.dataDir, roomIdleMs: 50, ...options });
    this.port = this.server.port;
  }

  url(room: string) {
    return `ws://localhost:${this.port}/ws/${room}`;
  }

  client(room = "test-room", options: SyncOptions = {}) {
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    const sync = new SyncClient(this.url(room), doc, awareness, { checkpointDelayMs: 10, baseBackoffMs: 20, maxBackoffMs: 100, ...options });
    const board = new Board(doc);
    const destroy = () => {
      sync.destroy();
      awareness.destroy();
    };
    this.cleanups.push(destroy);
    sync.connect();
    return { doc, awareness, sync, board, destroy };
  }

  async stop() {
    this.cleanups.forEach((cleanup) => cleanup());
    await this.server.close();
    await rm(this.dataDir, { recursive: true, force: true });
  }
}

export type Client = ReturnType<Harness["client"]>;

export async function until(condition: () => boolean, what: string, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting until ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export const saved = ({ sync }: Client) => sync.getState().status === "online" && sync.getState().saved;

export const contentOf = ({ board }: Client) => JSON.stringify(board.all());
