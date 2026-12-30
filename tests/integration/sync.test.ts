import { randomBytes } from "node:crypto";
import { connect } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import * as Y from "yjs";
import type { NewElement } from "../../src/board/types";
import { split } from "../../src/shared/parts";
import { CloseCode, encodeMessage, Kind } from "../../src/shared/protocol";
import { roomIdOf } from "../../src/shared/roomId";
import { contentOf, Harness, KEY, saved, until, type Client } from "./harness";

const KB = 1024;
const rect = (x = 0): NewElement => ({ type: "rect", x, y: 0, w: 100, h: 60 });
/** Looks like a JPEG to everything here, and does not compress. */
const photo = (bytes: number): NewElement => ({
  type: "image", x: 0, y: 0, w: 100, h: 60, image: Uint8Array.from([0xff, 0xd8, 0xff, ...randomBytes(bytes)]),
});
const VIEW_LINK = `view/${roomIdOf(KEY)}`;
let net: Harness;

/** Sends frames as somebody who does not use our app. Resolves with the reason for being thrown out. */
const closeCode = (data: Uint8Array[], options?: WebSocket.ClientOptions, link = KEY) =>
  new Promise<number>((resolve, reject) => {
    const socket = new WebSocket(net.url(link), options);
    socket.on("open", () => data.forEach((each) => socket.send(each)));
    socket.on("close", resolve);
    socket.on("error", reject);
  });

beforeEach(async () => {
  net = new Harness();
  await net.start();
});
afterEach(() => net.stop());

describe("sync", () => {
  it("shows a change to everybody in the room and to nobody else", async () => {
    const [a, b, stranger] = [net.client(), net.client(), net.client("anotherBoardHere")];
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
      const other = pick(board.all())?.id ?? "";
      const end = (id: string) => ({ id, x: 0.5, y: 0.5 });
      const roll = random();
      if (random() < 0.2) board.checkpoint();
      if (roll < 0.24) board.add({ type: pick(["rect", "sticky", "pen"] as const)!, x: random() * 1000, y: 0, w: 50, h: 50, points: [0, 0] });
      else if (roll < 0.3) board.add({ type: "arrow", x: random() * 1000, y: 0, w: 50, h: 50, from: end(target), to: end(other) });
      else if (roll < 0.46) board.move(board.getMany([target, other]), random() * 1000, 0);
      else if (roll < 0.5) board.duplicate(board.getMany([target, other]), 10, 10);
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

describe("big boards", () => {
  it("get through a slow network that takes longer than the time allowed for an answer", async () => {
    const slow = await net.slowNetwork(1024 * KB);
    const patience = { ackTimeoutMs: 600, heartbeatMs: 50 };
    const a = net.client(KEY, patience, slow);
    await until(() => saved(a), "a is online");
    const lost = vi.fn();
    a.sync.subscribe(() => a.sync.getState().status === "offline" && lost());
    for (let i = 0; i < 3; i++) a.board.add(photo(400 * KB));
    await until(() => saved(a), "everything went up");

    const b = net.client(KEY, patience, slow);
    b.sync.subscribe(() => b.sync.getState().status === "offline" && lost());
    await until(() => saved(b) && contentOf(a) === contentOf(b), "everything came down");
    expect(lost).not.toHaveBeenCalled();
  });

  it("can be sent whole by somebody who drew all of it offline", async () => {
    const a = net.client();
    a.sync.disconnect();
    for (let i = 0; i < 24; i++) a.board.add(photo(500 * KB));
    a.sync.connect();
    const b = net.client();
    await until(() => saved(a) && b.board.all().length === 24, "b has everything");
  });

  it("do not count what was deleted from them", async () => {
    await net.server.close();
    await net.start({ maxRoomBytes: 4 * 1024 * KB });
    const a = net.client();
    for (let i = 0; i < 4; i++) a.board.add(photo(500 * KB));
    for (let i = 0; i < 12; i++) {
      const id = a.board.add(photo(500 * KB));
      await until(() => saved(a), `photo ${i} is stored`);
      a.board.remove([id]);
    }
    await until(() => saved(a), "a is still welcome");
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
    const a = net.client(KEY, { heartbeatMs: 30, ackTimeoutMs: 60 });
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

  it("treats keys that differ only in case as different boards", async () => {
    const [a, b] = [net.client("SameLettersBoard"), net.client("sameLettersBoard")];
    a.board.add(rect());
    await until(() => saved(a) && saved(b), "both are saved");
    a.destroy();
    b.destroy();
    await until(() => net.server.rooms.loadedCount === 0, "both are unloaded");
    const again = net.client("sameLettersBoard");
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

describe("view links", () => {
  it("show everything as it happens, and the viewer's cursor to the others", async () => {
    const a = net.client();
    const early = a.board.add(rect(1));
    const viewer = net.client(VIEW_LINK);
    await until(() => !!viewer.board.get(early), "the viewer sees what was there");
    const late = a.board.add(rect(2));
    await until(() => !!viewer.board.get(late), "the viewer sees what is new");
    expect(viewer.sync.getState()).toEqual({ status: "online", saved: true });
    viewer.awareness.setLocalStateField("cursor", { x: 3, y: 4 });
    await until(() => a.awareness.getStates().get(viewer.awareness.clientID)?.cursor?.x === 3, "a sees the viewer's cursor");
  });

  it("stay connected while nothing happens", async () => {
    const viewer = net.client(VIEW_LINK, { heartbeatMs: 20, ackTimeoutMs: 60 });
    await until(() => viewer.sync.getState().status === "online", "the viewer is online");
    const lost = vi.fn();
    viewer.sync.subscribe(lost);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(lost).not.toHaveBeenCalled();
  });

  it("cannot be used to change anything, whatever the viewer's app does", async () => {
    const a = net.client();
    const id = a.board.add(rect(1));
    await until(() => saved(a), "a is saved");
    const forged = new Y.Doc();
    Y.applyUpdate(forged, Y.encodeStateAsUpdate(a.doc));
    forged.getMap("elements").delete(id);
    const body = Y.encodeStateAsUpdate(forged);
    for (const kind of [Kind.Update, Kind.SyncReply]) {
      expect(await closeCode([encodeMessage({ kind, body })], {}, VIEW_LINK)).toBe(CloseCode.ViewOnly);
    }
    const late = net.client();
    await until(() => saved(late), "somebody else joins");
    for (const { board } of [a, late]) expect(board.get(id)).toBeDefined();
  });

  it("do not turn into edit links", async () => {
    const opens = (link: string) => new Promise((resolve, reject) => new WebSocket(net.url(link)).on("open", resolve).on("error", reject));
    await expect(opens(VIEW_LINK)).resolves.toBeUndefined();
    await expect(opens(roomIdOf(KEY))).rejects.toThrow("403");
    await expect(opens(`view/${KEY}`)).rejects.toThrow("403");
  });
});

describe("hostile clients", () => {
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

  it("counts bytes as well as messages", async () => {
    await net.server.close();
    await net.start({ maxRoomBytes: 1024 * KB });
    const update = new Y.Doc();
    update.getMap("elements").set("big", new Uint8Array(randomBytes(400 * KB)));
    const frames = split(encodeMessage({ kind: Kind.Update, body: Y.encodeStateAsUpdate(update) }));
    // The same change again and again: it never makes the board bigger, but it does cost work.
    expect(await closeCode(Array.from({ length: 40 }, () => frames).flat())).toBe(CloseCode.RateLimited);
  });

  it("does not collect a message that is bigger than any board", async () => {
    await net.server.close();
    await net.start({ maxRoomBytes: 100 * KB });
    const [first] = split(new Uint8Array(200 * KB));
    expect(await closeCode(Array.from({ length: 60 }, () => first!))).toBe(CloseCode.BadMessage);
    expect(await closeCode([first!], {}, VIEW_LINK)).toBe(CloseCode.BadMessage);
  });

  it("drops changes that build on something nobody has seen, instead of keeping them in memory", async () => {
    const doc = new Y.Doc();
    doc.getArray("a").push([1]);
    const known = Y.encodeStateVector(doc);
    doc.getArray("a").push([2]);
    const gap = Y.encodeStateAsUpdate(doc, known);
    expect(await closeCode([encodeMessage({ kind: Kind.Update, body: gap })])).toBe(CloseCode.Gap);
    const a = net.client();
    a.board.add(rect());
    await until(() => saved(a), "a still works");
  });

  it("survives connections that are cut while they are being opened", async () => {
    const request = (room: string) => [
      `GET /ws/${room} HTTP/1.1`, `Host: localhost:${net.port}`, "Connection: Upgrade", "Upgrade: websocket",
      "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "", "",
    ].join("\r\n");
    const cut = (room: string, afterMs: number) => new Promise<void>((resolve) => {
      const socket = connect(net.port, "localhost", () => {
        socket.write(request(room));
        setTimeout(() => socket.resetAndDestroy(), afterMs);
      });
      socket.on("error", () => {});
      socket.on("close", () => resolve());
    });
    // "x" is refused, which is a different path through the server.
    for (const room of [KEY, "x"]) for (let i = 0; i < 40; i++) await cut(room, i % 4);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const a = net.client();
    a.board.add(rect());
    await until(() => saved(a), "the server is still there");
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
