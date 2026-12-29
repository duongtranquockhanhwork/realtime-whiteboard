import { Room } from "./room";

interface Entry {
  room: Promise<Room>;
  users: number;
  unloadTimer?: NodeJS.Timeout;
}

/** Loads rooms on first use and unloads them a while after the last person leaves. */
export class RoomManager {
  private readonly entries = new Map<string, Entry>();
  private readonly closing = new Map<string, Promise<void>>();

  constructor(
    private readonly directory: string,
    private readonly maxRoomBytes: number,
    private readonly idleMs: number,
  ) {}

  get loadedCount() {
    return this.entries.size;
  }

  /** Counting users synchronously, before anything is awaited, is what stops a room unloading under a new arrival. */
  acquire(id: string): { room: Promise<Room>; release: () => void } {
    let entry = this.entries.get(id);
    if (!entry) {
      // If the same room is still being written out, reading the file now could miss its last changes.
      const room = (this.closing.get(id) ?? Promise.resolve()).then(() => Room.load(this.directory, id, this.maxRoomBytes));
      entry = { room, users: 0 };
      this.entries.set(id, entry);
    }
    const held = entry;
    held.users++;
    clearTimeout(held.unloadTimer);
    held.room.catch(() => {
      if (this.entries.get(id) === held) this.entries.delete(id); // let the next visitor retry
    });
    return {
      room: held.room,
      release: () => {
        if (--held.users > 0 || this.entries.get(id) !== held) return;
        held.unloadTimer = setTimeout(() => void this.unload(id, held), this.idleMs);
      },
    };
  }

  async closeAll() {
    await Promise.all([...this.entries].map(([id, entry]) => this.unload(id, entry)));
    await Promise.all(this.closing.values());
  }

  private async unload(id: string, entry: Entry) {
    clearTimeout(entry.unloadTimer);
    this.entries.delete(id);
    const done = entry.room
      .then((room) => room.close())
      .catch((error) => console.error(`Room ${id} did not close cleanly`, error))
      .finally(() => this.closing.delete(id));
    this.closing.set(id, done);
    await done;
  }
}
