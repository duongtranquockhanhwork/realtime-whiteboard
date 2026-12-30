import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Awareness } from "y-protocols/awareness";
import type { Board } from "../../board/board";
import { readPeers, type Peer } from "../profile";

/** `select` must return a primitive, or an object the board itself keeps stable. */
export const useBoard = <T>(board: Board, select: (board: Board) => T): T =>
  useSyncExternalStore(board.subscribe, () => select(board));

/** Who is here. Ignores cursor moves, which arrive many times a second and are painted outside React. */
export function usePeople(awareness: Awareness): Peer[] {
  const [people, setPeople] = useState<Peer[]>([]);
  useEffect(() => {
    let last = "";
    const update = () => {
      const peers = readPeers(awareness);
      const key = JSON.stringify(peers.map(({ clientId, name, color, watching }) => [clientId, name, color, watching]));
      if (key === last) return;
      last = key;
      setPeople(peers);
    };
    update();
    awareness.on("change", update);
    return () => awareness.off("change", update);
  }, [awareness]);
  return people;
}

/** A phone or tablet without a mouse, so most likely without a keyboard as well. */
export const useTouchOnly = () => !useMedia("(any-hover: hover)");

export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}
