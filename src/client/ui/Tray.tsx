import {
  ArrowUpRight, Circle, Diamond, Eraser, Hand, Minus, MousePointer2, PenLine, Square, StickyNote, Type,
} from "lucide-react";
import type { CSSProperties } from "react";
import { COLORS, FILLS, SIZES, type Color, type ElementPatch, type Fill, type Size } from "../../board/types";
import type { Session } from "../session";
import { paletteFor } from "../stage/palette";
import { useUi, type Tool } from "../store";
import { useDark } from "../theme";
import { IconButton } from "./IconButton";
import { useBoard } from "./hooks";

export const TOOLS: { tool: Tool; label: string; key: string; Icon: typeof Hand }[] = [
  { tool: "select", label: "Select", key: "V", Icon: MousePointer2 },
  { tool: "hand", label: "Move around", key: "H", Icon: Hand },
  { tool: "pen", label: "Pen", key: "P", Icon: PenLine },
  { tool: "eraser", label: "Eraser", key: "E", Icon: Eraser },
  { tool: "sticky", label: "Sticky note", key: "N", Icon: StickyNote },
  { tool: "text", label: "Text", key: "T", Icon: Type },
  { tool: "rect", label: "Rectangle", key: "R", Icon: Square },
  { tool: "ellipse", label: "Ellipse", key: "O", Icon: Circle },
  { tool: "diamond", label: "Diamond", key: "D", Icon: Diamond },
  { tool: "arrow", label: "Arrow", key: "A", Icon: ArrowUpRight },
  { tool: "line", label: "Line", key: "L", Icon: Minus },
];

const SIZE_NAMES: Record<Size, string> = { 2: "Thin", 4: "Medium", 8: "Thick" };
const FILL_NAMES: Record<Fill, string> = { none: "No fill", tint: "Light fill", solid: "Solid fill" };

/** The ledge under the board. Its colours, sizes and fills restyle the selection, or set up the next element. */
export function Tray({ session: { board, ui } }: { session: Session }) {
  const { tool, color, noteColor, fill, size, selection } = useUi(ui, (state) => state);
  useBoard(board, (each) => each.all());
  const palette = paletteFor(useDark());
  const selected = board.getMany(selection);
  const first = selected[0];
  const forNote = first ? first.type === "sticky" : tool === "sticky";
  const shownColor = first?.color ?? (forNote ? noteColor : color);

  const restyle = (patch: ElementPatch) => {
    if (selected.length === 0) return;
    board.checkpoint();
    board.updateMany(selection, () => patch);
  };
  const setColor = (next: Color) => {
    ui.set(forNote ? { noteColor: next } : { color: next });
    restyle({ color: next });
  };

  return (
    <div className="tray" role="toolbar" aria-label="Drawing tools">
      <div className="tray-group">
        {TOOLS.map(({ tool: each, label, key, Icon }) => (
          <IconButton
            key={each}
            label={label}
            shortcut={key}
            pressed={tool === each}
            onClick={() => ui.set({ tool: each, selection: each === "select" ? selection : [], editing: null })}
          >
            <Icon size={19} strokeWidth={1.9} />
          </IconButton>
        ))}
      </div>
      <div className="tray-group chalks" role="group" aria-label="Colour">
        {COLORS.map((each, i) => (
          <button
            key={each}
            type="button"
            className="chalk"
            aria-label={`Colour: ${each}`}
            aria-pressed={shownColor === each}
            title={`${each[0]!.toUpperCase()}${each.slice(1)} (${i + 1})`}
            style={{ "--chalk": forNote ? palette.paper[each] : palette.ink[each] } as CSSProperties}
            onClick={() => setColor(each)}
          />
        ))}
      </div>
      <div className="tray-group" role="group" aria-label="Line width">
        {SIZES.map((each) => (
          <IconButton
            key={each}
            label={`${SIZE_NAMES[each]} line`}
            pressed={(first?.size ?? size) === each}
            onClick={() => {
              ui.set({ size: each });
              restyle({ size: each });
            }}
          >
            <span className="size-dot" style={{ width: 4 + each * 1.5, height: 4 + each * 1.5 }} />
          </IconButton>
        ))}
      </div>
      <div className="tray-group" role="group" aria-label="Fill">
        {FILLS.map((each) => (
          <IconButton
            key={each}
            label={FILL_NAMES[each]}
            pressed={(first?.fill ?? fill) === each}
            onClick={() => {
              ui.set({ fill: each });
              restyle({ fill: each });
            }}
          >
            <span className={`fill-swatch is-${each}`} />
          </IconButton>
        ))}
      </div>
    </div>
  );
}
