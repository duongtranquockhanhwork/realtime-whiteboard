import { mkdtemp, readdir, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UpdateLog } from "../../src/server/updateLog";

const bytes = (...values: number[]) => Uint8Array.from(values);
let directory: string;
let path: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "ylog-"));
  path = join(directory, "nested", "room.ylog");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => rm(directory, { recursive: true }));

async function write(...updates: Uint8Array[]) {
  const { log } = await UpdateLog.open(path);
  updates.forEach((update) => log.append(update));
  await log.close();
}
const read = async () => (await UpdateLog.open(path)).updates.map((update) => [...update]);

describe("UpdateLog", () => {
  it("creates no file until there is something to store", async () => {
    await write();
    expect(await readdir(directory)).toEqual([]);
  });

  it("returns updates in order across reopens", async () => {
    await write(bytes(1), bytes(2, 2));
    await write(bytes(3));
    expect(await read()).toEqual([[1], [2, 2], [3]]);
  });

  it("drops a half-written record and can be appended to again", async () => {
    await write(bytes(1, 1, 1), bytes(2, 2, 2));
    await truncate(path, (await readFile(path)).length - 2);
    expect(await read()).toEqual([[1, 1, 1]]);
    await write(bytes(9));
    expect(await read()).toEqual([[1, 1, 1], [9]]);
  });

  it("detects a flipped bit", async () => {
    await write(bytes(1, 1, 1), bytes(2, 2, 2));
    const file = await readFile(path);
    file[file.length - 1]! ^= 1;
    await writeFile(path, file);
    expect(await read()).toEqual([[1, 1, 1]]);
  });

  it("refuses to touch a file it did not write", async () => {
    await write(bytes(1));
    await writeFile(path, "my shopping list");
    await expect(UpdateLog.open(path)).rejects.toThrow("Not an update log");
  });

  it("keeps updates that arrive during a compaction", async () => {
    const { log } = await UpdateLog.open(path);
    log.append(bytes(1));
    log.append(bytes(2));
    const snapshots: number[] = [];
    let seen = [1, 2];
    const compacting = log.compact(() => {
      snapshots.push(...seen);
      return Uint8Array.from(seen);
    });
    await Promise.resolve();
    log.append(bytes(3));
    seen = [1, 2, 3];
    await compacting;
    log.append(bytes(4));
    await log.close();
    // 3 may be written just before or just after the snapshot is taken, but it must be somewhere.
    const updates = await read();
    expect(updates.at(-1)).toEqual([4]);
    expect(snapshots.concat(updates.flat())).toEqual(expect.arrayContaining([1, 2, 3, 4]));
  });
});
