/** Light and dark switch. The icon is made of pixels that burst apart and gather again as the other icon. */
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { setTheme, useDark } from "../theme";
import "./theme-switch.css";

const MOON = [
  "....XXX....",
  "..XXX....X.",
  ".XXX....XXX",
  ".XX......X.",
  "XXX........",
  "XXX........",
  "XXX.......X",
  ".XXX....XX.",
  ".XXXXXXXXX.",
  "..XXXXXXX..",
  "....XXX....",
];
const SUN = [
  ".....X.....",
  ".X...X...X.",
  "..X.....X..",
  "....XXX....",
  "...XXXXX...",
  "XX.XXXXX.XX",
  "...XXXXX...",
  "....XXX....",
  "..X.....X..",
  ".X...X...X.",
  ".....X.....",
];
const cells = (rows: string[]) => rows.flatMap((row, y) => [...row].flatMap((cell, x) => (cell === "X" ? [{ x, y }] : [])));
const MOON_CELLS = cells(MOON);
const SUN_CELLS = cells(SUN);
const COUNT = Math.max(MOON_CELLS.length, SUN_CELLS.length);
const spread = (range: number) => (Math.random() * 2 - 1) * range;

export function ThemeSwitch() {
  const dark = useDark();
  const [phase, setPhase] = useState<"idle" | "burst" | "gather">("idle");
  const [seed, setSeed] = useState(0);
  const busy = useRef(false);
  const scatter = useMemo(() => Array.from({ length: COUNT }, () => ({ dx: spread(16), dy: spread(14), delay: Math.random() })), [seed]);

  function toggle() {
    if (busy.current) return;
    const next = dark ? "light" : "dark";
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setTheme(next);
    busy.current = true;
    setSeed((value) => value + 1);
    setPhase("burst");
    setTimeout(() => {
      setTheme(next);
      setPhase("gather");
    }, 260);
    setTimeout(() => {
      setPhase("idle");
      busy.current = false;
    }, 760);
  }

  const target = dark ? MOON_CELLS : SUN_CELLS;
  return (
    <button
      type="button"
      className={`tswitch ${dark ? "is-dark" : "is-light"} ph-${phase}`}
      onClick={toggle}
      title={dark ? "Switch to the whiteboard" : "Switch to the blackboard"}
      aria-label="Dark theme"
      role="switch"
      aria-checked={dark}
    >
      <span className="tswitch-knob">
        <span className="pix" aria-hidden>
          {scatter.map(({ dx, dy, delay }, i) => {
            const cell = target[i];
            const style = {
              "--x": `${(cell?.x ?? 5) * 2}px`,
              "--y": `${(cell?.y ?? 5) * 2}px`,
              "--dx": `${dx}px`,
              "--dy": `${dy}px`,
              "--d": `${Math.round(delay * 120)}ms`,
              opacity: cell ? undefined : 0,
            } as CSSProperties;
            return <i key={i} style={style} />;
          })}
        </span>
      </span>
    </button>
  );
}
