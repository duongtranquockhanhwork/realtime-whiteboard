import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import * as Y from "yjs";
import type { NewElement } from "../../src/board/types";
import { CloseCode, encodeMessage, Kind } from "../../src/shared/protocol";
import { contentOf, Harness, saved, until, type Client } from "./harness";

const rect = (x = 0): NewElement => ({ type: "rect", x, y: 0, w: 100, h: 60 });
let net: Harness;

beforeEach(async () => {
  net = new Harness();
  await net.start();
});
afterEach(() => net.stop());

describe("sync", () => {
  it("shows a change to everybody in the room and to nobody else", async () => {
    const [a, b, stranger] = [net.client(), net.client(), net.client("other-room")];
    const id = a.board.add(rect());
    await until(() => !!b.board.get(id), "b has the element");
    await until(() => saved(stranger), "the stranger is connected");
    expect(stranger.board.all()).toEqual([]);
  });

  it("merges what two people did while both were offline", async () => {
    const [a, b] = [net.client(), net.client()];
    const shared = a.board.add({ type: "sticky", x: 0, y: 0, w: 160, h: 160, text: "plan" });
    await until(() => !!b.board.get(shared), "b has the note");

    a.sync.disconnect();
    b.sync.disconnect();
    const fromA = a.board.add(rect(1));
    a.board.update(shared, { x: 300 });
    a.board.transact(() => a.board.textOf(shared)!.insert(0, "our "));
    const fromB = b.board.add(rect(2));
    b.board.update(shared, { color: "green" });
    b.board.transact(() => b.board.textOf(shared)!.insert(4, " B"));
    expect(a.sync.getState()).toEqual({ status: "offline", saved: false });

    a.sync.connect();
    b.sync.connect();
    await until(() => saved(a) && saved(b) && contentOf(a) === contentOf(b), "both agree");
    expect(a.board.get(shared)).toMatchObject({ x: 300, color: "green", text: "our plan B" });
    expect(a.board.all()).toHaveLength(3);
    expect([fromA, fromB].every((id) => a.board.get(id) && b.board.get(id))).toBe(true);
  });

  it("can undo an offline change after reconnecting, without touching the others' work", async () => {
    const [a, b] = [net.client(), net.client()];
    await until(() => saved(a) && saved(b), "both are online");
    a.sync.disconnect();
    a.board.checkpoint();
    const mine = a.board.add(rect(1));
    const theirs = b.board.add(rect(2));
    a.sync.connect();
    await until(() => !!a.board.get(theirs) && !!b.board.get(mine), "both elements are everywhere");
    a.board.undoManager.undo();
    await until(() => !b.board.get(mine), "the undo reached b");
    expect(b.board.get(theirs)).toBeDefined();
  });

  it("converges after hundreds of random edits by four people with unstable connections", async () => {
    const seed = Math.floor(Math.random() * 2 ** 31);
    let state = seed;
    const random = () => ((state = (state * 48271) % 2147483647) - 1) / 2147483646;
    const pick = <T>(items: readonly T[]): T | undefined => items[Math.floor(random() * items.length)];
    const clients = Array.from({ length: 4 }, () => net.client());

    const act = ({ board, sync }: Client) => {
      const target = pick(board.all())?.id ?? "";
      const roll = random();
      if (random() < 0.2) board.checkpoint();
      if (roll < 0.3) board.add({ type: pick(["rect", "sticky", "pen"] as const)!, x: random() * 1000, y: 0, w: 50, h: 50, points: [0, 0] });
      else if (roll < 0.5) board.update(target, { x: random() * 1000 });
      else if (roll < 0.6) board.transact(() => board.textOf(target)?.insert(0, pick(["a", "ư", "😀"])!));
      else if (roll < 0.7) board.appendPoints(target, [Math.floor(random() * 99), 1]);
      else if (roll < 0.76) board.remove([target]);
      else if (roll < 0.82) board.restack([target], random() < 0.5 ? "top" : "bottom");
      else if (roll < 0.9) board.undoManager.undo();
      else if (roll < 0.93) board.undoManager.redo();
      else if (roll < 0.97) sync.disconnect();
      else sync.connect();
    };
    for (let i = 0; i < 800; i++) {
      act(pick(clients)!);
      if (i % 20 === 0) await new Promise((resolve) => setTimeout(resolve, 3));
    }
    clients.forEach(({ sync }) => sync.connect());
    await until(
      () => clients.every((client) => saved(client) && contentOf(client) === contentOf(clients[0]!)),
      `all four agree (seed ${seed})`,
      10_000,
    );
    expect(clients[0]!.board.all().length).toBeGreaterThan(0);
  });
});

describe("durability", () => {
  it("says 'saved' only for changes that survive a server crash", async () => {
    const a = net.client();
    const id = a.board.add(rect(7));
    expect(a.sync.getState().saved).toBe(false);
    await until(() => saved(a), "a is saved");
    a.destroy();

    // A second server on the same files, started while the first has not shut down cleanly.
    const port = net.port;
    const first = net.server;
    net.port = 0;
    await net.start();
    const late = net.client();
    await until(() => late.board.get(id)?.x === 7, "the element was read from disk");
    await first.close();
    expect(net.port).not.toBe(port);
  });

  it("reconnects on its own after a server restart and sends what was drawn meanwhile", async () => {
    const [a, b] = [net.client(), net.client()];
    const before = a.board.add(rect(1));
    await until(() => !!b.board.get(before) && saved(a), "both are in step");
    await net.server.close();
    await until(() => a.sync.getState().status !== "online", "a noticed");
    const during = a.board.add(rect(2));
    await net.start();
    await until(() => !!b.board.get(during) && saved(a) && saved(b), "both are in step again");
    expect(b.board.all()).toHaveLength(2);
  });

  it("notices a connection that is dead but still looks open", async () => {
    const a = net.client("test-room", { heartbeatMs: 30, ackTimeoutMs: 60 });
    await until(() => saved(a), "a is online");
    // From now on the server's answers are lost, as with a dropped Wi-Fi link.
    const socket = (a.sync as unknown as { socket: globalThis.WebSocket }).socket;
    socket.onmessage = null;
    await until(() => a.sync.getState().status !== "online", "a gives the connection up");
    await until(() => saved(a), "a is back on a new connection");
  });

  it("frees idle rooms and loads them again with their content", async () => {
    const a = net.client();
    const id = a.board.add(rect());
    await until(() => saved(a), "a is saved");
    a.destroy();
    await until(() => net.server.rooms.loadedCount === 0, "the room is unloaded");
    const b = net.client();
    await until(() => !!b.board.get(id), "the element is back");
  });

  it("treats rooms whose ids differ only in case as different rooms", async () => {
    const [a, b] = [net.client("Case-Room"), net.client("case-room")];
    a.board.add(rect());
    await until(() => saved(a) && saved(b), "both are saved");
    a.destroy();
    b.destroy();
    await until(() => net.server.rooms.loadedCount === 0, "both are unloaded");
    const again = net.client("case-room");
    await until(() => saved(again), "it is loaded");
    expect(again.board.all()).toEqual([]);
  });
});

describe("presence", () => {
  const sees = (client: Client, other: Client) => client.awareness.getStates().get(other.awareness.clientID);

  it("shows cursors, removes them on disconnect, and shows them again on reconnect", async () => {
    const [a, b] = [net.client(), net.client()];
    a.awareness.setLocalStateField("cursor", { x: 1, y: 2 });
    await until(() => sees(b, a)?.cursor?.x === 1, "b sees the cursor");
    a.sync.disconnect();
    await until(() => !sees(b, a), "the cursor is gone");
    a.sync.connect();
    await until(() => sees(b, a)?.cursor?.x === 1, "the cursor is back, although it has not moved");
  });

  it("does not let one client speak for another", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const [a, b] = [net.client(), net.client()];
    a.awareness.setLocalStateField("name", "An");
    b.awareness.setLocalStateField("name", "Binh");
    await until(() => !!sees(b, a), "they see each other");
    const { encodeAwarenessUpdate } = await import("y-protocols/awareness");
    const forged = encodeAwarenessUpdate(b.awareness, [a.awareness.clientID], new Map([[a.awareness.clientID, null as never]]));
    (b.sync as unknown as { send(m: unknown): void }).send({ kind: Kind.Awareness, body: forged });
    await until(() => b.sync.getState().status === "rejected", "the forger is disconnected");
    expect(a.awareness.getLocalState()).toMatchObject({ name: "An" });
  });
});

describe("hostile clients", () => {
  const closeCode = (data: Uint8Array[], options?: WebSocket.ClientOptions) =>
    new Promise<number>((resolve, reject) => {
      const socket = new WebSocket(net.url("test-room"), options);
      socket.on("open", () => data.forEach((each) => socket.send(each)));
      socket.on("close", resolve);
      socket.on("error", reject);
    });

  it("disconnects a client that sends garbage and keeps serving the others", async () => {
    const a = net.client();
    expect(await closeCode([Uint8Array.from([250, 1, 2])])).toBe(CloseCode.BadMessage);
    expect(await closeCode([encodeMessage({ kind: Kind.Update, body: Uint8Array.from([255, 255, 255]) })])).toBe(CloseCode.BadMessage);
    a.board.add(rect());
    await until(() => saved(a), "a still works");
  });

  it("slows down a client that floods the server", async () => {
    const message = encodeMessage({ kind: Kind.Checkpoint, seq: 1 });
    expect(await closeCode(Array.from({ length: 2000 }, () => message))).toBe(CloseCode.RateLimited);
  });

  it("refuses other websites and bad room ids", async () => {
    await expect(closeCode([], { origin: "https://evil.example" })).rejects.toThrow("403");
    await expect(new Promise((_, reject) => new WebSocket(net.url("..%2Fsecret")).on("error", reject))).rejects.toThrow("403");
  });

  it("stops accepting changes to a board that is too big, and says so", async () => {
    await net.server.close();
    await net.start({ maxRoomBytes: 20_000 });
    const a = net.client();
    await until(() => saved(a), "a is online");
    const text = Array.from({ length: 30_000 }, () => String.fromCharCode(97 + Math.random() * 26)).join("");
    a.board.add({ type: "text", x: 0, y: 0, text });
    await until(() => saved(a), "the big text is stored");
    a.board.add(rect());
    await until(() => a.sync.getState().status === "rejected", "a is told");
    expect(Y.encodeStateAsUpdate(a.doc).length).toBeGreaterThan(20_000);
  });
});
