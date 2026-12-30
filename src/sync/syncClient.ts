/**
 * Keeps a Y.Doc in step with the server over an unreliable connection.
 *
 * On every (re)connect both sides send a state vector and answer with exactly what the other one is missing.
 * There is no queue of offline edits to replay: the document itself is the queue, so a day offline and a
 * 200 ms network blip take the same path.
 */
import { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates, type Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { PartReader, split } from "../shared/parts";
import { decodeMessage, encodeMessage, isFatalClose, Kind, type Message } from "../shared/protocol";

export type SyncStatus = "connecting" | "online" | "offline" | "rejected";

export interface SyncState {
  status: SyncStatus;
  /** True once the server has confirmed that every local change is on its disk. */
  saved: boolean;
}

export interface SyncOptions {
  /** For view links: receives everything and sends only presence. The server would refuse changes anyway. */
  readOnly?: boolean;
  checkpointDelayMs?: number;
  heartbeatMs?: number;
  ackTimeoutMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}

const DEFAULTS: Required<SyncOptions> = {
  readOnly: false,
  checkpointDelayMs: 250,
  heartbeatMs: 15_000,
  ackTimeoutMs: 10_000,
  baseBackoffMs: 500,
  maxBackoffMs: 15_000,
};

export class SyncClient {
  private readonly options: Required<SyncOptions>;
  private readonly listeners = new Set<() => void>();
  private state: SyncState = { status: "offline", saved: true };
  private socket: WebSocket | undefined;
  private reader = new PartReader();
  private wanted = false;
  private attempts = 0;
  /** Set once we have answered the server's SyncRequest. Before that, local changes are covered by that answer. */
  private live = false;
  private localSeq = 0;
  private ackedSeq = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private checkpointTimer: ReturnType<typeof setTimeout> | undefined;
  private ackTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly url: string,
    readonly doc: Y.Doc,
    readonly awareness: Awareness,
    options: SyncOptions = {},
  ) {
    this.options = { ...DEFAULTS, ...options };
    doc.on("update", this.onLocalUpdate);
    awareness.on("update", this.onLocalAwareness);
  }

  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Connects now, skipping any backoff that is still running. */
  connect() {
    this.wanted = true;
    if (this.socket) return;
    clearTimeout(this.retryTimer);
    this.setState({ status: "connecting" });

    const socket = new WebSocket(this.url);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    this.reader = new PartReader();
    socket.onopen = () => {
      this.send({ kind: Kind.SyncRequest, body: Y.encodeStateVector(this.doc) });
      // Peers dropped our presence when we disconnected and ignore a clock they have already seen: setting the
      // state again raises the clock, and the listener below sends it.
      this.awareness.setLocalState(this.awareness.getLocalState());
    };
    socket.onmessage = (event) => this.receive(new Uint8Array(event.data as ArrayBuffer));
    socket.onclose = (event) => this.onClose(socket, event.code);
  }

  /** Drops the connection and stays offline until connect() is called. */
  disconnect() {
    this.wanted = false;
    clearTimeout(this.retryTimer);
    const socket = this.socket;
    if (socket) {
      socket.close();
      this.onClose(socket, 1000); // the close event of a dead network can take a minute to arrive
    } else if (this.state.status !== "rejected") this.setState({ status: "offline" });
  }

  destroy() {
    this.doc.off("update", this.onLocalUpdate);
    this.awareness.off("update", this.onLocalAwareness);
    this.disconnect();
    this.listeners.clear();
  }

  private receive(frame: Uint8Array) {
    if (this.ackTimer) this.awaitAck(); // whatever arrives shows that the connection is alive
    const data = this.reader.add(frame);
    if (!data) return;
    const message = decodeMessage(data);
    switch (message.kind) {
      case Kind.SyncRequest:
        this.send({ kind: Kind.SyncReply, body: Y.encodeStateAsUpdate(this.doc, message.body) });
        this.live = true;
        this.checkpoint();
        break;
      case Kind.SyncReply:
        Y.applyUpdate(this.doc, message.body, this);
        this.attempts = 0; // reset only after a full handshake, so a server that accepts and drops us is not hammered
        this.setState({ status: "online" });
        if (this.options.readOnly) this.checkpoint(); // the server asks viewers nothing, so start the heartbeat here
        break;
      case Kind.Update:
        Y.applyUpdate(this.doc, message.body, this);
        break;
      case Kind.Awareness:
        applyAwarenessUpdate(this.awareness, message.body, this);
        break;
      case Kind.Ack:
        clearTimeout(this.ackTimer);
        this.ackTimer = undefined;
        this.ackedSeq = Math.max(this.ackedSeq, message.seq);
        this.setState({ saved: this.ackedSeq === this.localSeq });
        this.scheduleCheckpoint(this.state.saved ? this.options.heartbeatMs : this.options.checkpointDelayMs);
        break;
      case Kind.Progress:
        break; // that it has arrived is all there is to know
    }
  }

  private onLocalUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this || this.options.readOnly) return;
    this.localSeq++;
    this.setState({ saved: false });
    if (!this.live) return;
    this.send({ kind: Kind.Update, body: update });
    // While an ack is outstanding its arrival schedules the next checkpoint, so there is at most one in flight.
    if (!this.ackTimer) this.scheduleCheckpoint(this.options.checkpointDelayMs);
  };

  private onLocalAwareness = (_changes: unknown, origin: unknown) => {
    if (origin !== "local") return;
    this.send({ kind: Kind.Awareness, body: encodeAwarenessUpdate(this.awareness, [this.awareness.clientID]) });
  };

  private pendingCheckpoint = Infinity;

  /** An earlier checkpoint always wins; continuous drawing must not push it back for ever. */
  private scheduleCheckpoint(delay: number) {
    const at = Date.now() + delay;
    if (at >= this.pendingCheckpoint) return;
    clearTimeout(this.checkpointTimer);
    this.pendingCheckpoint = at;
    this.checkpointTimer = setTimeout(() => this.checkpoint(), delay);
  }

  /** Doubles as the heartbeat: a half-open connection looks fine to the browser but never answers this. */
  private checkpoint() {
    clearTimeout(this.checkpointTimer);
    this.pendingCheckpoint = Infinity;
    if (this.ackTimer) return;
    this.send({ kind: Kind.Checkpoint, seq: this.localSeq });
    this.awaitAck();
  }

  /** Gives the connection up if nothing at all arrives for a while. */
  private awaitAck() {
    const { socket } = this;
    clearTimeout(this.ackTimer);
    this.ackTimer = setTimeout(() => {
      if (!socket) return;
      socket.close();
      this.onClose(socket, 1006);
    }, this.options.ackTimeoutMs);
  }

  private onClose(socket: WebSocket, code: number) {
    if (socket !== this.socket) return; // already handled
    socket.onopen = socket.onmessage = socket.onclose = null;
    this.socket = undefined;
    this.live = false;
    clearTimeout(this.checkpointTimer);
    clearTimeout(this.ackTimer);
    this.ackTimer = undefined;
    this.pendingCheckpoint = Infinity;
    const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.awareness.clientID);
    removeAwarenessStates(this.awareness, others, this);

    if (isFatalClose(code)) {
      this.wanted = false;
      return this.setState({ status: "rejected" });
    }
    this.setState({ status: "offline" });
    if (!this.wanted) return;
    // Random delay, so that a server restart does not bring every client back in the same instant.
    const ceiling = Math.min(this.options.maxBackoffMs, this.options.baseBackoffMs * 2 ** this.attempts++);
    this.retryTimer = setTimeout(() => this.connect(), ceiling * (0.5 + Math.random() / 2));
  }

  private send(message: Message) {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    for (const frame of split(encodeMessage(message))) this.socket.send(frame);
  }

  private setState(change: Partial<SyncState>) {
    const next = { ...this.state, ...change };
    if (next.status === this.state.status && next.saved === this.state.saved) return;
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }
}
