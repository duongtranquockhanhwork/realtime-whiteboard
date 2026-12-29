import { describe, expect, it } from "vitest";
import { TokenBucket } from "../../src/server/tokenBucket";
import { decodeMessage, encodeMessage, Kind } from "../../src/shared/protocol";
import { createRoomId, isRoomId } from "../../src/shared/roomId";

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

describe("room ids", () => {
  it("are valid, long and different", () => {
    const ids = Array.from({ length: 1000 }, createRoomId);
    expect(ids.every((id) => isRoomId(id) && id.length === 16)).toBe(true);
    expect(new Set(ids).size).toBe(1000);
  });

  it("cannot be used to escape the data folder", () => {
    for (const id of ["../secret", "a/b/c/d", "short", "..........", "a".repeat(65), "room id"]) expect(isRoomId(id)).toBe(false);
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
});
