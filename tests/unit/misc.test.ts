import { describe, expect, it } from "vitest";
import { TokenBucket } from "../../src/server/tokenBucket";
import { PartReader, split } from "../../src/shared/parts";
import { decodeMessage, encodeMessage, Kind } from "../../src/shared/protocol";
import { createKey, isKey, isRoomId, roomIdOf } from "../../src/shared/roomId";

describe("protocol", () => {
  it("round-trips every kind of message", () => {
    const body = Uint8Array.from([1, 2, 3]);
    for (const kind of [Kind.SyncRequest, Kind.SyncReply, Kind.Update, Kind.Awareness]) {
      expect(decodeMessage(encodeMessage({ kind, body }))).toEqual({ kind, body });
    }
    for (const kind of [Kind.Checkpoint, Kind.Ack]) expect(decodeMessage(encodeMessage({ kind, seq: 70_000 }))).toEqual({ kind, seq: 70_000 });
  });

  it("rejects unknown, truncated and overlong messages", () => {
    const good = encodeMessage({ kind: Kind.Update, body: Uint8Array.from([1, 2, 3]) });
    expect(() => decodeMessage(Uint8Array.from([99]))).toThrow();
    expect(() => decodeMessage(good.slice(0, -1))).toThrow();
    expect(() => decodeMessage(Uint8Array.from([...good, 0]))).toThrow();
    expect(() => decodeMessage(new Uint8Array())).toThrow();
  });
});

describe("parts", () => {
  const message = (length: number) => Uint8Array.from({ length }, (_, i) => (i === 0 ? Kind.Update : i % 251));

  it("sends small messages as they are and puts big ones together again", () => {
    expect(split(message(1000))).toEqual([message(1000)]);
    const reader = new PartReader();
    for (const length of [64 * 1024 + 1, 128 * 1024, 300_000]) {
      const frames = split(message(length));
      expect(frames.length).toBeGreaterThan(1);
      const results = frames.map((frame) => reader.add(frame));
      expect(results.slice(0, -1).every((result) => result === null)).toBe(true);
      expect(results.at(-1)).toEqual(message(length));
    }
  });

  it("stops at a limit instead of collecting parts for ever", () => {
    const reader = new PartReader(100_000);
    const [part] = split(message(300_000));
    expect(reader.add(part!)).toBeNull();
    expect(() => reader.add(part!)).toThrow("too big");
  });
});

describe("links", () => {
  it("have keys that are valid, long and different", () => {
    const keys = Array.from({ length: 1000 }, () => createKey());
    expect(keys.every(isKey)).toBe(true);
    expect(new Set(keys).size).toBe(1000);
  });

  it("have a room id that is always the same for a key, valid, and says nothing about the key", () => {
    // Boards are stored under this name: if it ever changed, every existing board would seem to be gone.
    expect(roomIdOf("AAAABBBBCCCCDDDD")).toBe("88f134fe51024829a6e07dec1ac2d1be");
    expect(isRoomId(roomIdOf(createKey()))).toBe(true);
    expect(roomIdOf("AAAABBBBCCCCDDDE")).not.toBe(roomIdOf("AAAABBBBCCCCDDDD"));
  });

  it("are refused when they are cut off, too long or something else", () => {
    const [key, id] = [createKey(), roomIdOf(createKey())];
    for (const wrong of [key.slice(1), `${key}x`, id, "../../../secrets", "a key with space"]) expect(isKey(wrong)).toBe(false);
    for (const wrong of [id.slice(1), `${id}0`, key, id.toUpperCase(), "../".repeat(10) + "ab"]) expect(isRoomId(wrong)).toBe(false);
  });
});

describe("TokenBucket", () => {
  it("allows a burst and then the steady rate", () => {
    let now = 0;
    const bucket = new TokenBucket(3, 10, () => now);
    expect([1, 2, 3, 4].map(() => bucket.take())).toEqual([true, true, true, false]);
    now = 100;
    expect([bucket.take(), bucket.take()]).toEqual([true, false]);
  });

  it("charges more for something bigger", () => {
    const bucket = new TokenBucket(10, 10, () => 0);
    expect([bucket.take(8), bucket.take(3), bucket.take(2)]).toEqual([true, false, true]);
  });
});
