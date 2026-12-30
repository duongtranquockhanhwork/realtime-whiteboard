import { existsSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import sirv from "sirv";
import { WebSocketServer } from "ws";
import { MAX_FRAME_BYTES } from "../shared/parts";
import { MAX_BOARD_BYTES } from "../shared/protocol";
import { isKey, isRoomId, roomIdOf } from "../shared/roomId";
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

const PAGE_HEADERS = {
  // The board link is the key to the board, so never leak it to other sites.
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy":
    "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

/** Built files have a hash of their content in the name, so they never change. Everything else is asked for again. */
const cacheRule = (path: string) => (path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");

export async function startServer(options: ServerOptions) {
  const { dataDir, staticDir, allowedOrigins = [], maxRoomBytes = MAX_BOARD_BYTES, roomIdleMs = 30_000 } = options;
  const rooms = new RoomManager(dataDir, maxRoomBytes, roomIdleMs);
  const serveStatic =
    staticDir && existsSync(staticDir)
      ? sirv(staticDir, {
          single: true, // every page address gets index.html
          etag: true,
          brotli: true, // compressed when the app is built
          gzip: true,
          setHeaders: (response, path) => response.setHeader("cache-control", cacheRule(path)),
        })
      : undefined;

  const http = createServer((request, response) => {
    if (request.url === "/healthz") {
      response.setHeader("content-type", "application/json");
      return response.end(JSON.stringify({ ok: true, rooms: rooms.loadedCount, connections: sockets.clients.size }));
    }
    for (const [name, value] of Object.entries(PAGE_HEADERS)) response.setHeader(name, value);
    const notFound = () => {
      response.statusCode = 404;
      response.end("Not found");
    };
    return serveStatic ? serveStatic(request, response, notFound) : notFound();
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES, perMessageDeflate: false });

  /** Browsers do not apply the same-origin policy to WebSockets, so the server has to. */
  const originAllowed = ({ headers }: IncomingMessage) => {
    if (!headers.origin) return true; // not a browser
    if (allowedOrigins.includes(headers.origin)) return true;
    return URL.canParse(headers.origin) && new URL(headers.origin).host === headers.host;
  };

  http.on("upgrade", (request, socket, head) => {
    // Without a listener, one connection that is reset at this moment would bring the whole server down.
    socket.on("error", () => socket.destroy());
    // An edit link holds the key. A view link holds the room id, from which nobody can get back to the key.
    const [, view, given] = /^\/ws\/(view\/)?([^/?]+)$/.exec(request.url ?? "") ?? [];
    const isValid = view ? isRoomId : isKey;
    if (!given || !isValid(given) || !originAllowed(request)) {
      return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
    const id = view ? given : roomIdOf(given);
    sockets.handleUpgrade(request, socket, head, async (ws) => {
      ws.on("error", () => {}); // "close" always follows and does the cleanup
      const lease = rooms.acquire(id);
      ws.once("close", lease.release);
      ws.pause(); // the client talks as soon as the socket opens, possibly before the room has been read from disk
      try {
        const room = await lease.room;
        if (ws.readyState === ws.OPEN) serveConnection(ws, room, !view);
      } catch (error) {
        console.error(`Could not open room ${id}`, error);
        ws.close(1011, "Could not open the board");
      }
      ws.resume();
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
