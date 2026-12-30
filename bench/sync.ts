/**
 * Measures the real server over real sockets on one machine: `npm run bench`.
 *
 * The server runs in its own process. All clients share this one, so that sending and receiving are timed by the
 * same clock. The numbers therefore contain no network delay and do contain the cost of simulating every client.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { Board } from "../src/board/board";
import { createKey, roomIdOf } from "../src/shared/roomId";
import { SyncClient } from "../src/sync/syncClient";

const PORT = 8798;
const SECONDS = 5;
const RATE = 60;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;

const dataDir = await mkdtemp(`${tmpdir()}/bench-`);
const server = spawn(process.execPath, ["--import", "tsx", "src/server/index.ts"], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, STATIC_DIR: "none" },
  stdio: ["ignore", "ignore", "inherit"],
});

async function join(key: string) {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  const sync = new SyncClient(`ws://localhost:${PORT}/ws/${key}`, doc, awareness, { baseBackoffMs: 100 });
  const board = new Board(doc);
  const started = performance.now();
  sync.connect();
  while (sync.getState().status !== "online") await wait(1);
  return { board, sync, joinMs: performance.now() - started, leave: () => (sync.destroy(), awareness.destroy()) };
}

/** One person drags a shape at 60 changes a second. How long until each of the others has the new position? */
async function latency(people: number) {
  const key = createKey();
  const clients = await Promise.all(Array.from({ length: people }, () => join(key)));
  const [writer, ...readers] = clients;
  const id = writer!.board.add({ type: "rect", x: 0, y: 0, w: 100, h: 100 });
  await wait(300);
  const sentAt: number[] = [];
  const delays: number[] = [];
  for (const { board } of readers) {
    let last = 0;
    board.subscribe(() => {
      const step = board.get(id)?.x ?? 0;
      if (step > last) delays.push(performance.now() - sentAt[step]!);
      last = step;
    });
  }
  const steps = SECONDS * RATE;
  for (let step = 1; step <= steps; step++) {
    sentAt[step] = performance.now();
    writer!.board.update(id, { x: step });
    await wait(1000 / RATE);
  }
  await wait(300);
  clients.forEach(({ leave }) => leave());
  delays.sort((a, b) => a - b);
  return {
    people,
    "delivered / expected": `${delays.length} / ${steps * readers.length}`,
    "median ms": percentile(delays, 0.5).toFixed(2),
    "p95 ms": percentile(delays, 0.95).toFixed(2),
    "p99 ms": percentile(delays, 0.99).toFixed(2),
  };
}

async function bigBoard(elements: number) {
  const key = createKey();
  const author = await join(key);
  for (let i = 0; i < elements; i += 100) {
    author.board.transact(() => {
      for (let j = 0; j < 100; j++) author.board.add({ type: "sticky", x: (i + j) * 10, y: j * 10, w: 160, h: 140, text: `Note number ${i + j}` });
    });
    await wait(5);
  }
  while (!author.sync.getState().saved) await wait(5);
  const { size } = await stat(`${dataDir}/${roomIdOf(key)}.ylog`);
  const visitor = await join(key);
  const complete = visitor.board.all().length === elements;
  author.leave();
  visitor.leave();
  return { elements, "file on disk": `${(size / 1024).toFixed(0)} KB`, "join until fully synced": `${visitor.joinMs.toFixed(0)} ms`, complete };
}

/** A stroke sent as it is drawn, 4 points per frame, compared with resending the stroke as JSON every frame. */
function strokeSize(points: number) {
  const board = new Board(new Y.Doc());
  let sent = 0;
  let resent = 0;
  board.doc.on("update", (update: Uint8Array) => (sent += update.length));
  const id = board.add({ type: "pen", x: 0, y: 0, points: [0, 0] });
  for (let i = 0; i < points; i += 4) {
    const batch = Array.from({ length: 4 }, (_, j) => [Math.round((i + j) * 23), Math.round(Math.sin((i + j) / 20) * 900)]).flat();
    board.appendPoints(id, batch);
    resent += JSON.stringify(board.get(id)).length;
  }
  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
  return { points, "sent as appends": kb(sent), "resent as JSON each frame": kb(resent), "stored afterwards": kb(Y.encodeStateAsUpdate(board.doc).length) };
}

try {
  console.log(`Node ${process.version}, ${cpus().length} x ${cpus()[0]?.model.trim()}\n`);
  const rows = [];
  for (const people of [2, 10, 50]) rows.push(await latency(people));
  console.table(rows);
  console.table([await bigBoard(1000)]);
  console.table([strokeSize(1000)]);
} finally {
  server.kill("SIGTERM");
  await wait(500);
  await rm(dataDir, { recursive: true, force: true });
}
process.exit(0);
