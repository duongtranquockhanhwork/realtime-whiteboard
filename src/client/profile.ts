import type { Awareness } from "y-protocols/awareness";
import type { Point, Rect } from "../board/types";

export const PEER_COLORS = ["#c8452f", "#a85f00", "#2b7d4f", "#17748f", "#3f63cf", "#7f4bc4", "#b23a7b", "#6d6330"] as const;

export interface Profile {
  name: string;
  color: number;
}

export interface Peer {
  clientId: number;
  name: string;
  color: string;
  cursor: Point | null;
  selection: string[];
  /** The part of the board on their screen. */
  view: Rect | null;
  /** They opened a view link. */
  watching: boolean;
}

const KEY = "phan.profile";
const FIRST = ["Quiet", "Brave", "Sunny", "Swift", "Gentle", "Clever", "Merry", "Calm"];
const SECOND = ["Heron", "Otter", "Gecko", "Buffalo", "Sparrow", "Carp", "Civet", "Turtle"];
const pick = <T>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)]!;

export function loadProfile(): Profile {
  try {
    const { name, color } = JSON.parse(localStorage.getItem(KEY) ?? "") as Profile;
    if (typeof name === "string" && name && color in PEER_COLORS) return { name, color };
  } catch {
    // first visit
  }
  const profile = { name: `${pick(FIRST)} ${pick(SECOND)}`, color: Math.floor(Math.random() * PEER_COLORS.length) };
  saveProfile(profile);
  return profile;
}

export const saveProfile = (profile: Profile) => localStorage.setItem(KEY, JSON.stringify(profile));

/** Everybody else on the board. Their state comes from the network, so every field is checked. */
export function readPeers(awareness: Awareness): Peer[] {
  const peers: Peer[] = [];
  for (const [clientId, state] of awareness.getStates()) {
    if (clientId === awareness.clientID) continue;
    const { profile, cursor, selection, view, watching } = state as {
      profile?: Partial<Profile>;
      cursor?: Partial<Point>;
      selection?: unknown;
      view?: Partial<Rect>;
      watching?: unknown;
    };
    peers.push({
      clientId,
      name: typeof profile?.name === "string" ? profile.name.slice(0, 24) : "Guest",
      color: PEER_COLORS[Number(profile?.color)] ?? PEER_COLORS[0],
      cursor: Number.isFinite(cursor?.x) && Number.isFinite(cursor?.y) ? { x: cursor!.x!, y: cursor!.y! } : null,
      selection: Array.isArray(selection) ? selection.filter((id) => typeof id === "string").slice(0, 500) : [],
      view: readView(view),
      watching: watching === true,
    });
  }
  return peers;
}

function readView({ x, y, w, h }: Partial<Rect> = {}): Rect | null {
  const valid = [x, y, w, h].every((value) => Number.isFinite(value)) && w! > 0 && h! > 0;
  return valid ? { x: x!, y: y!, w: w!, h: h! } : null;
}
