import type { WebSocket } from "ws";
import { CloseCode, decodeMessage, encodeMessage, Kind } from "../shared/protocol";
import type { Peer, Room } from "./room";
import { TokenBucket } from "./tokenBucket";

const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;
const HEARTBEAT_MS = 30_000;

/** Connects one socket to one room until the socket closes. */
export function serveConnection(socket: WebSocket, room: Room, firstMessages: Uint8Array[]) {
  const bucket = new TokenBucket(600, 300);
  let alive = true;

  const peer: Peer = {
    send(data) {
      if (socket.readyState !== socket.OPEN) return;
      // A reader this far behind would hold server memory for ever. It can reconnect and ask for one diff.
      if (socket.bufferedAmount > MAX_BUFFERED_BYTES) return socket.close(CloseCode.TooSlow, "Too slow");
      socket.send(data);
    },
  };

  const heartbeat = setInterval(() => {
    if (!alive) return socket.terminate();
    alive = false;
    socket.ping();
  }, HEARTBEAT_MS);

  const receive = (data: Uint8Array) => {
    if (socket.readyState !== socket.OPEN) return;
    if (!bucket.take()) return socket.close(CloseCode.RateLimited, "Too many messages");
    try {
      const message = decodeMessage(data);
      switch (message.kind) {
        case Kind.SyncRequest:
          return peer.send(encodeMessage({ kind: Kind.SyncReply, body: room.diff(message.body) }));
        case Kind.SyncReply:
        case Kind.Update:
          if (room.isFull) return socket.close(CloseCode.RoomFull, "Board is full");
          return room.applyUpdate(message.body, peer);
        case Kind.Awareness:
          return room.applyAwareness(message.body, peer);
        case Kind.Checkpoint:
          // No ack on failure: the client keeps showing "saving" and asks again.
          return void room.flush().then(
            () => peer.send(encodeMessage({ kind: Kind.Ack, seq: message.seq })),
            (error) => console.error("Flush failed", error),
          );
        default:
          throw new Error("Unexpected message");
      }
    } catch {
      socket.close(CloseCode.BadMessage, "Bad message");
    }
  };

  socket.on("pong", () => (alive = true));
  socket.on("message", (data: Buffer) => receive(data));
  socket.on("close", () => {
    clearInterval(heartbeat);
    room.leave(peer);
  });

  room.join(peer);
  firstMessages.forEach(receive);
}
