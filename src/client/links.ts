import { isKey, isRoomId, roomIdOf } from "../shared/roomId";

export interface BoardLink {
  /** What allows editing. Null if the board was opened from a view link. */
  key: string | null;
  roomId: string;
}

export function readLink(pathname: string): BoardLink | null {
  const [, kind, id = ""] = /^\/([bv])\/([^/]+)$/.exec(pathname) ?? [];
  if (kind === "b" && isKey(id)) return { key: id, roomId: roomIdOf(id) };
  if (kind === "v" && isRoomId(id)) return { key: null, roomId: id };
  return null;
}

export const linkPath = ({ key, roomId }: BoardLink) => (key ? `/b/${key}` : `/v/${roomId}`);
export const editPath = (key: string) => `/b/${key}`;
export const viewPath = (roomId: string) => `/v/${roomId}`;

export function socketUrl({ key, roomId }: BoardLink) {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/ws/${key ?? `view/${roomId}`}`;
}
