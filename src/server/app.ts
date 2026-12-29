import { existsSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import sirv from "sirv";
import { WebSocketServer } from "ws";
import { isRoomId } from "../shared/roomId";
import { serveConnection } from "./connection";
import { RoomManager } from "./roomManager";

export interface ServerOptions {
  port: number;
  host?: string;
  dataDir: string;
  /** Folder with the built web app. Leave out to run the sync server alone. */
  staticDir?: string;
  /** Other origins that may connect. The server's own origin always may. */
  allowedOrigins?: string[];
  maxRoomBytes?: number;
  roomIdleMs?: number;
}

export async function startServer(options: ServerOptions) {
  const { dataDir, staticDir, allowedOrigins = [], maxRoomBytes = 20 * 1024 * 1024, roomIdleMs = 30_000 } = options;
  const rooms = new RoomManager(dataDir, maxRoomBytes, roomIdleMs);
  const serveStatic = staticDir && existsSync(staticDir) ? sirv(staticDir, { single: true, gzip: true }) : undefined;

  const http = createServer((request, response) => {
    if (request.url === "/healthz") {
      response.setHeader("content-type", "application/json");
      return response.end(JSON.stringify({ ok: true, rooms: rooms.loadedCount, connections: sockets.clients.size }));
    }
    // The board link is the key to the board, so never leak it to other sites.
    response.setHeader("referrer-policy", "no-referrer");
    response.setHeader("x-content-type-options", "nosniff");
    const notFound = () => {
      response.statusCode = 404;
      response.end("Not found");
    };
    return serveStatic ? serveStatic(request, response, notFound) : notFound();
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024, perMessageDeflate: false });

  /** Browsers do not apply the same-origin policy to WebSockets, so the server has to. */
  const originAllowed = ({ headers }: IncomingMessage) => {
    if (!headers.origin) return true; // not a browser
    if (allowedOrigins.includes(headers.origin)) return true;
    return URL.canParse(headers.origin) && new URL(headers.origin).host === headers.host;
  };

  http.on("upgrade", (request, socket, head) => {
    const id = /^\/ws\/([^/?]+)$/.exec(request.url ?? "")?.[1];
    if (!id || !isRoomId(id) || !originAllowed(request)) {
      return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
    sockets.handleUpgrade(request, socket, head, async (ws) => {
      ws.on("error", () => {}); // "close" always follows and does the cleanup
      const lease = rooms.acquire(id);
      ws.once("close", lease.release);
      // The client talks as soon as the socket opens, possibly before the room has been read from disk.
      const early: Uint8Array[] = [];
      const collect = (data: Buffer) => void early.push(data);
      ws.on("message", collect);
      try {
        const room = await lease.room;
        ws.off("message", collect);
        if (ws.readyState === ws.OPEN) serveConnection(ws, room, early);
      } catch (error) {
        console.error(`Could not open room ${id}`, error);
        ws.close(1011, "Could not open the board");
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(options.port, options.host, resolve);
  });

  return {
    port: (http.address() as AddressInfo).port,
    rooms,
    /** Disconnects everybody, then writes every loaded room to disk. */
    async close() {
      const stopped = new Promise((resolve) => http.close(resolve));
      sockets.clients.forEach((socket) => socket.terminate());
      http.closeAllConnections();
      await rooms.closeAll();
      await stopped;
    },
  };
}
