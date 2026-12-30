import type { WebSocket } from "ws";
import { PartReader } from "../shared/parts";
import { CloseCode, decodeMessage, Kind } from "../shared/protocol";
import { framesOf, type Peer, type Room } from "./room";
import { TokenBucket } from "./tokenBucket";

const HEARTBEAT_MS = 30_000;
const MB = 1024 * 1024;
/** Tokens for a burst: 600 cursor moves, or once a whole board. */
const BURST = 600;
const PER_SECOND = 300;

/** Connects one socket to one room until the socket closes. */
export function serveConnection(socket: WebSocket, room: Room, canEdit: boolean) {
  // Somebody who comes back may have to send everything they have, if the server lost its copy.
  const biggestMessage = room.maxBytes + 2 * MB;
  const bytesPerToken = biggestMessage / (BURST - 100);
  const bucket = new TokenBucket(BURST, PER_SECOND);
  const reader = new PartReader(canEdit ? biggestMessage : 0);
  let alive = true;

  const peer: Peer = {
    send(frames) {
      if (socket.readyState !== socket.OPEN) return;
      // A reader this far behind would hold server memory for ever. It can reconnect and ask for one diff.
      if (socket.bufferedAmount > biggestMessage + 8 * MB) return socket.close(CloseCode.TooSlow, "Too slow");
      for (const frame of frames) socket.send(frame);
    },
  };

  const heartbeat = setInterval(() => {
    if (!alive) return socket.terminate();
    alive = false;
    socket.ping();
  }, HEARTBEAT_MS);

  const receive = (frame: Uint8Array) => {
    alive = true;
    if (socket.readyState !== socket.OPEN) return;
    if (!bucket.take(Math.max(1, frame.length / bytesPerToken))) return socket.close(CloseCode.RateLimited, "Too many messages");
    try {
      const data = reader.add(frame);
      if (!data) return peer.send(framesOf({ kind: Kind.Progress, seq: reader.length }));
      const message = decodeMessage(data);
      switch (message.kind) {
        case Kind.SyncRequest:
          return peer.send(framesOf({ kind: Kind.SyncReply, body: room.diff(message.body) }));
        case Kind.SyncReply:
        case Kind.Update:
          if (!canEdit) return socket.close(CloseCode.ViewOnly, "This link is for viewing");
          if (room.isFull) return socket.close(CloseCode.RoomFull, "Board is full");
          if (!room.applyUpdate(message.body, peer)) socket.close(CloseCode.Gap, "Update with a gap");
          return;
        case Kind.Awareness:
          return room.applyAwareness(message.body, peer);
        case Kind.Checkpoint:
          // No ack on failure: the client keeps showing "saving" and asks again.
          return void room.flush().then(
            () => peer.send(framesOf({ kind: Kind.Ack, seq: message.seq })),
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

  room.join(peer, canEdit);
}
