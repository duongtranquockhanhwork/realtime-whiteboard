import { useEffect, useState, useSyncExternalStore } from "react";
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
      const key = JSON.stringify(peers.map(({ clientId, name, color }) => [clientId, name, color]));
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
