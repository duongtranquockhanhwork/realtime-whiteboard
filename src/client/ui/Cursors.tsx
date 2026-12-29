import { useEffect, useRef } from "react";
import type { Awareness } from "y-protocols/awareness";
import type { Point } from "../../board/types";
import { readPeers } from "../profile";
import type { Stage } from "../stage/stage";
import { usePeople } from "./hooks";

/** React only adds and removes cursors. Positions arrive 25 times a second and are eased to the screen's rate here. */
export function Cursors({ stage, awareness }: { stage: Stage; awareness: Awareness }) {
  const people = usePeople(awareness);
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (people.length === 0) return;
    const shown = new Map<number, Point>();
    const easing = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0.35;
    let targets = readPeers(awareness);
    let frame = 0;

    const tick = () => {
      frame = 0;
      let moving = false;
      for (const { clientId, cursor } of targets) {
        const node = layer.current?.querySelector<HTMLElement>(`[data-client="${clientId}"]`);
        if (!node) continue;
        node.hidden = !cursor;
        if (!cursor) {
          shown.delete(clientId);
          continue;
        }
        const from = shown.get(clientId) ?? cursor;
        const at = { x: from.x + (cursor.x - from.x) * easing, y: from.y + (cursor.y - from.y) * easing };
        const arrived = Math.hypot(cursor.x - at.x, cursor.y - at.y) * stage.view.zoom < 0.3;
        shown.set(clientId, arrived ? cursor : at);
        moving ||= !arrived;
        const { x, y } = stage.toScreen(at);
        node.style.transform = `translate(${x}px, ${y}px)`;
      }
      if (moving) schedule();
    };
    const schedule = () => void (frame ||= requestAnimationFrame(tick));
    const onChange = () => {
      targets = readPeers(awareness);
      schedule();
    };

    schedule();
    awareness.on("change", onChange);
    const stopPaint = stage.onPaint(schedule);
    return () => {
      cancelAnimationFrame(frame);
      awareness.off("change", onChange);
      stopPaint();
    };
  }, [people, stage, awareness]);

  return (
    <div ref={layer} className="cursors" aria-hidden>
      {people.map(({ clientId, name, color }) => (
        <div key={clientId} data-client={clientId} className="cursor" style={{ color }} hidden>
          <svg width="18" height="20" viewBox="0 0 18 20">
            <path d="M1.5 1.5 16 8.6 9.4 10.6 6.6 17.4Z" fill="currentColor" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
          <span style={{ background: color }}>{name}</span>
        </div>
      ))}
    </div>
  );
}
