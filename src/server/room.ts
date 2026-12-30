import { join } from "node:path";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as Y from "yjs";
import { split } from "../shared/parts";
import { awarenessClients, encodeMessage, Kind, type Message } from "../shared/protocol";
import { UpdateLog } from "./updateLog";

export interface Peer {
  /** All frames of one message. */
  send(frames: readonly Uint8Array[]): void;
}

export const framesOf = (message: Message) => split(encodeMessage(message));

const COMPACT_AFTER_RECORDS = 2_000;
const COMPACT_SLACK_BYTES = 1024 * 1024;
const MAX_AWARENESS_BYTES = 64 * 1024;

/** One board: the merged document, who is connected, and the log that makes it durable. */
export class Room {
  readonly doc = new Y.Doc();
  private readonly awareness = new Awareness(this.doc);
  /** Which awareness client id each connection speaks for. */
  private readonly peers = new Map<Peer, number | null>();
  private compacting = false;

  private constructor(
    private readonly log: UpdateLog,
    readonly maxBytes: number,
  ) {}

  static async load(directory: string, id: string, maxBytes: number): Promise<Room> {
    const { log, updates } = await UpdateLog.open(join(directory, `${id}.ylog`));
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

  join(peer: Peer, canEdit: boolean) {
    this.peers.set(peer, null);
    if (canEdit) peer.send(framesOf({ kind: Kind.SyncRequest, body: Y.encodeStateVector(this.doc) }));
    const present = [...this.awareness.getStates().keys()];
    if (present.length > 0) {
      peer.send(framesOf({ kind: Kind.Awareness, body: encodeAwarenessUpdate(this.awareness, present) }));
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

  /**
   * Returns false if the update builds on something this room has never seen. Yjs would keep such a change in memory
   * in case the rest arrives later. After the handshake nothing can be missing, so it is dropped instead: otherwise
   * anybody could fill the server's memory with changes that the size limit never sees.
   */
  applyUpdate(update: Uint8Array, from: Peer): boolean {
    Y.applyUpdate(this.doc, update, from);
    const { store } = this.doc;
    if (!store.pendingStructs && !store.pendingDs) return true;
    store.pendingStructs = store.pendingDs = null;
    return false;
  }

  applyAwareness(body: Uint8Array, from: Peer) {
    if (body.length > MAX_AWARENESS_BYTES) throw new Error("Awareness update too big");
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
    this.broadcast({ kind: Kind.Update, body: update }, origin);
    // Rewriting only after the log has doubled keeps the total cost of compaction linear in what was written.
    // Close to the limit it happens sooner: a board must not count as full because of what was deleted from it.
    const { recordCount, byteLength, snapshotBytes } = this.log;
    const allowed = COMPACT_SLACK_BYTES + (byteLength > 0.75 * this.maxBytes ? 0 : snapshotBytes);
    const worthIt = recordCount > COMPACT_AFTER_RECORDS || byteLength - snapshotBytes > allowed;
    if (worthIt && !this.compacting) void this.compact();
  };

  private onAwareness = ({ added, updated, removed }: Record<"added" | "updated" | "removed", number[]>, origin: unknown) => {
    const changed = [...added, ...updated, ...removed];
    this.broadcast({ kind: Kind.Awareness, body: encodeAwarenessUpdate(this.awareness, changed) }, origin);
  };

  private broadcast(message: Message, except: unknown) {
    const frames = framesOf(message);
    for (const peer of this.peers.keys()) if (peer !== except) peer.send(frames);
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
