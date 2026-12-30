import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { Board } from "../../src/board/board";
import { startServer, type ServerOptions } from "../../src/server/app";
import { SyncClient, type SyncOptions } from "../../src/sync/syncClient";

/** The key of the board that a test uses unless it needs another one. */
export const KEY = "aBoardForTesting";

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

  /** `link` is what comes after /ws/: the key of a board, or "view/" and its room id. */
  url(link: string, port = this.port) {
    return `ws://localhost:${port}/ws/${link}`;
  }

  client(link = KEY, options: SyncOptions = {}, port = this.port) {
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    const readOnly = link.startsWith("view/");
    const sync = new SyncClient(this.url(link, port), doc, awareness, {
      checkpointDelayMs: 10, baseBackoffMs: 20, maxBackoffMs: 100, readOnly, ...options,
    });
    const board = new Board(doc, { readOnly });
    const destroy = () => {
      sync.destroy();
      awareness.destroy();
    };
    this.cleanups.push(destroy);
    sync.connect();
    return { doc, awareness, sync, board, destroy };
  }

  /** A way to the server that lets only so many bytes a second through, in each direction. Returns its port. */
  async slowNetwork(bytesPerSecond: number): Promise<number> {
    const TICK_MS = 5;
    const sockets = new Set<Socket>();
    const pass = (from: Socket, to: Socket) => {
      from.on("data", (data) => {
        from.pause();
        to.write(data);
        setTimeout(() => from.resume(), (data.length / bytesPerSecond) * 1000);
      });
      from.on("close", () => to.destroy());
      from.on("error", () => to.destroy());
      sockets.add(from);
    };
    const proxy = createServer({ highWaterMark: Math.ceil((bytesPerSecond * TICK_MS) / 1000) }, (client) => {
      const server = connect({ port: this.port, host: "localhost" });
      pass(client, server);
      pass(server, client);
    });
    await new Promise<void>((resolve) => proxy.listen(0, resolve));
    this.cleanups.push(() => {
      sockets.forEach((socket) => socket.destroy());
      proxy.close();
    });
    return (proxy.address() as AddressInfo).port;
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
