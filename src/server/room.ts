import { join } from "node:path";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as Y from "yjs";
import { awarenessClients, encodeMessage, Kind } from "../shared/protocol";
import { UpdateLog } from "./updateLog";

export interface Peer {
  send(data: Uint8Array): void;
}

const COMPACT_AFTER_RECORDS = 2_000;
const COMPACT_SLACK_BYTES = 1024 * 1024;

/** One board: the merged document, who is connected, and the log that makes it durable. */
export class Room {
  readonly doc = new Y.Doc();
  private readonly awareness = new Awareness(this.doc);
  /** Which awareness client id each connection speaks for. */
  private readonly peers = new Map<Peer, number | null>();
  private compacting = false;

  private constructor(
    private readonly log: UpdateLog,
    private readonly maxBytes: number,
  ) {}

  static async load(directory: string, id: string, maxBytes: number): Promise<Room> {
    // Two ids can differ only by case, and Windows and macOS file names ignore case: encode the case.
    const fileName = id.replace(/[A-Z]/g, (letter) => `~${letter.toLowerCase()}`);
    const { log, updates } = await UpdateLog.open(join(directory, `${fileName}.ylog`));
    const room = new Room(log, maxBytes);
    room.awareness.setLocalState(null); // the server is not a participant
    room.doc.transact(() => updates.forEach((update) => Y.applyUpdate(room.doc, update)));
    room.doc.on("update", room.onUpdate);
    room.awareness.on("update", room.onAwareness);
    return room;
  }

  get peerCount() {
    return this.peers.size;
  }

  get isFull() {
    return this.log.byteLength > this.maxBytes;
  }

  join(peer: Peer) {
    this.peers.set(peer, null);
    peer.send(encodeMessage({ kind: Kind.SyncRequest, body: Y.encodeStateVector(this.doc) }));
    const present = [...this.awareness.getStates().keys()];
    if (present.length > 0) {
      peer.send(encodeMessage({ kind: Kind.Awareness, body: encodeAwarenessUpdate(this.awareness, present) }));
    }
  }

  leave(peer: Peer) {
    const clientId = this.peers.get(peer);
    this.peers.delete(peer);
    // After a network drop the same tab may already be back on a new socket; then its presence must stay.
    if (clientId != null && ![...this.peers.values()].includes(clientId)) {
      removeAwarenessStates(this.awareness, [clientId], peer);
    }
  }

  /** What `stateVector` is missing. */
  diff(stateVector: Uint8Array) {
    return Y.encodeStateAsUpdate(this.doc, stateVector);
  }

  applyUpdate(update: Uint8Array, from: Peer) {
    Y.applyUpdate(this.doc, update, from);
  }

  applyAwareness(body: Uint8Array, from: Peer) {
    const claimed = awarenessClients(body);
    const bound = this.peers.get(from) ?? claimed[0];
    if (bound === undefined) return;
    // One connection, one participant. Otherwise anybody could move or remove somebody else's cursor.
    if (claimed.some((id) => id !== bound)) throw new Error("Awareness update for another client");
    this.peers.set(from, bound);
    applyAwarenessUpdate(this.awareness, body, from);
  }

  flush() {
    return this.log.flush();
  }

  async close() {
    this.doc.off("update", this.onUpdate);
    if (this.log.recordCount > 1) await this.compact();
    await this.log.close();
    this.awareness.destroy();
    this.doc.destroy();
  }

  private onUpdate = (update: Uint8Array, origin: unknown) => {
    this.log.append(update);
    this.broadcast(encodeMessage({ kind: Kind.Update, body: update }), origin);
    // Rewriting only after the log has doubled keeps the total cost of compaction linear in what was written.
    const { recordCount, byteLength, snapshotBytes } = this.log;
    const worthIt = recordCount > COMPACT_AFTER_RECORDS || byteLength > 2 * snapshotBytes + COMPACT_SLACK_BYTES;
    if (worthIt && !this.compacting) void this.compact();
  };

  private onAwareness = ({ added, updated, removed }: Record<"added" | "updated" | "removed", number[]>, origin: unknown) => {
    const changed = [...added, ...updated, ...removed];
    this.broadcast(encodeMessage({ kind: Kind.Awareness, body: encodeAwarenessUpdate(this.awareness, changed) }), origin);
  };

  private broadcast(data: Uint8Array, except: unknown) {
    for (const peer of this.peers.keys()) if (peer !== except) peer.send(data);
  }

  private async compact() {
    this.compacting = true;
    try {
      await this.log.compact(() => Y.encodeStateAsUpdate(this.doc));
    } catch (error) {
      console.error("Compaction failed; the full log is still in place", error); // nothing is lost
    } finally {
      this.compacting = false;
    }
  }
}
