/**
 * Append-only file of Yjs updates, one file per room.
 *
 *   file   = magic, record*
 *   record = length (u32), crc32 of payload (u32), payload
 *
 * Appending costs the size of the change, not of the board. A crash can only damage the last batch: on
 * open, reading stops at the first record whose length or checksum is wrong and the rest is overwritten.
 */
import { mkdir, open, readFile, rename, type FileHandle } from "node:fs/promises";
import { dirname } from "node:path";
import { crc32 } from "node:zlib";

const MAGIC = Buffer.from("YLOG1\n");
const HEADER = 8;
const FLUSH_DELAY_MS = 40;

function frame(payload: Uint8Array): Buffer {
  const record = Buffer.allocUnsafe(HEADER + payload.length);
  record.writeUInt32LE(payload.length, 0);
  record.writeUInt32LE(crc32(payload), 4);
  record.set(payload, HEADER);
  return record;
}

function parse(file: Buffer): { updates: Uint8Array[]; validBytes: number } {
  const updates: Uint8Array[] = [];
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) {
    // A file shorter than the header is a crash during creation. Anything else is not ours: never overwrite it.
    if (file.length >= MAGIC.length) throw new Error("Not an update log");
    return { updates, validBytes: 0 };
  }
  let at = MAGIC.length;
  while (at + HEADER <= file.length) {
    const end = at + HEADER + file.readUInt32LE(at);
    if (end > file.length) break;
    const payload = file.subarray(at + HEADER, end);
    if (crc32(payload) !== file.readUInt32LE(at + 4)) break;
    updates.push(payload);
    at = end;
  }
  return { updates, validBytes: at };
}

export class UpdateLog {
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;
  private timer: NodeJS.Timeout | undefined;
  private chain: Promise<void> = Promise.resolve();
  private handle: FileHandle | undefined;

  private constructor(
    private readonly path: string,
    /** Bytes known to be good on disk. Writes always start here, so a retry overwrites a half-written batch. */
    private size: number,
    private records: number,
    /** Size of the record the file starts with, which after a compaction is the snapshot. */
    public snapshotBytes: number,
  ) {}

  static async open(path: string): Promise<{ log: UpdateLog; updates: Uint8Array[] }> {
    const file = await readFile(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return Buffer.alloc(0);
      throw error;
    });
    const { updates, validBytes } = parse(file);
    if (validBytes < file.length) console.warn(`${path}: dropped ${file.length - validBytes} damaged bytes at the end`);
    return { log: new UpdateLog(path, validBytes, updates.length, updates[0]?.length ?? 0), updates };
  }

  /** Includes what is still waiting to be written, so that a burst cannot slip past a size limit. */
  get byteLength() {
    return this.size + this.pendingBytes;
  }

  get recordCount() {
    return this.records;
  }

  append(update: Uint8Array) {
    this.pending.push(update);
    this.pendingBytes += update.length;
    this.timer ??= setTimeout(() => {
      this.flush().catch((error) => console.error(`${this.path}: write failed, will retry`, error));
    }, FLUSH_DELAY_MS);
  }

  /** Resolves once everything appended so far has been synced to disk. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    return this.enqueue(() => this.writePending());
  }

  /** Replaces the whole history with one snapshot. `snapshot` is called only after pending updates are on disk. */
  compact(snapshot: () => Uint8Array): Promise<void> {
    return this.enqueue(async () => {
      await this.writePending();
      const content = Buffer.concat([MAGIC, frame(snapshot())]);
      const temporary = `${this.path}.tmp`;
      const file = await open(temporary, "w");
      try {
        await file.writeFile(content);
        await file.datasync();
      } finally {
        await file.close();
      }
      await this.closeHandle(); // Windows cannot replace a file that is still open
      await rename(temporary, this.path);
      this.size = content.length;
      this.snapshotBytes = content.length;
      this.records = 1;
    });
  }

  async close() {
    try {
      await this.flush();
    } finally {
      await this.enqueue(() => this.closeHandle());
    }
  }

  /** Runs file operations one at a time; one failure must not block the operations after it. */
  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.chain.then(task);
    this.chain = run.catch(() => {});
    return run;
  }

  private async writePending() {
    if (this.pending.length === 0) return;
    const batch = this.pending;
    this.pending = [];
    try {
      if (!this.handle) {
        await mkdir(dirname(this.path), { recursive: true });
        this.handle = await open(this.path, this.size === 0 ? "w" : "r+");
      }
      const parts = batch.map(frame);
      if (this.size === 0) parts.unshift(MAGIC);
      const data = Buffer.concat(parts);
      // write() may be partial, so loop until the whole batch is out
      for (let done = 0; done < data.length; ) {
        done += (await this.handle.write(data, done, data.length - done, this.size + done)).bytesWritten;
      }
      await this.handle.truncate(this.size + data.length); // drop damaged bytes left after a crash
      await this.handle.datasync();
      this.size += data.length;
      this.records += batch.length;
      for (const { length } of batch) this.pendingBytes -= length;
    } catch (error) {
      this.pending = [...batch, ...this.pending];
      throw error;
    }
  }

  private async closeHandle() {
    const handle = this.handle;
    this.handle = undefined;
    await handle?.close();
  }
}
