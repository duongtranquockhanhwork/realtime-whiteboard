import type { CSSProperties } from "react";
import { COLORS, FILLS, hasFill, SIZES, type ElementType, type Fill, type Size } from "../../board/types";
import { hasColor, hasSize, pickColor, pickFill, pickSize } from "../actions";
import type { Session } from "../session";
import { TEXT_SIZES } from "../stage/gestures";
import { paletteFor } from "../stage/palette";
import { useUi } from "../store";
import { useDark } from "../theme";
import { IconButton } from "./IconButton";
import { useBoard } from "./hooks";

const SIZE_NAMES: Record<Size, string> = { 2: "Thin line", 4: "Medium line", 8: "Thick line" };
const TEXT_NAMES: Record<Size, string> = { 2: "Small text", 4: "Medium text", 8: "Big text" };
const FILL_NAMES: Record<Fill, string> = { none: "No fill", tint: "Light fill", solid: "Solid fill" };

/** The style of what is selected, or else of what is drawn next. */
export function useStyle({ board, ui }: Session) {
  const { tool, color, noteColor, fill, size, selection } = useUi(ui, (state) => state);
  useBoard(board, (each) => each.all());
  const palette = paletteFor(useDark());
  const selected = board.getMany(selection);
  const drawing = tool === "select" || tool === "hand" || tool === "eraser" ? [] : [tool];
  const types: ElementType[] = selected.length > 0 ? selected.map((el) => el.type) : drawing;
  /** Whether a control would do anything. With nothing in particular chosen, all of them set up the next element. */
  const matters = (test: (type: ElementType) => boolean) => types.length === 0 || types.some(test);
  const forNote = types[0] === "sticky";
  const sized = selected.find((el) => hasSize(el.type));
  const shownSize = sized?.type === "text" ? SIZES.find((each) => TEXT_SIZES[each] === sized.fontSize) : (sized?.size ?? size);
  const shownColor = selected.find((el) => hasColor(el.type))?.color ?? (forNote ? noteColor : color);
  return {
    color: shownColor,
    size: shownSize,
    fill: selected.find((el) => hasFill(el.type))?.fill ?? fill,
    chalk: forNote ? palette.paper : palette.ink,
    forText: types.length > 0 && types.every((type) => type === "text"),
    canColor: matters(hasColor),
    canSize: matters(hasSize),
    canFill: matters(hasFill),
  };
}

export function StyleControls({ session }: { session: Session }) {
  const style = useStyle(session);
  return (
    <>
      <div className="tray-group chalks" role="group" aria-label="Colour">
        {COLORS.map((color, i) => (
          <button
            key={color}
            type="button"
            className="chalk"
            aria-label={`Colour: ${color}`}
            aria-pressed={style.color === color}
            title={`${color[0]!.toUpperCase()}${color.slice(1)} (${i + 1})`}
            disabled={!style.canColor}
            style={{ "--chalk": style.chalk[color] } as CSSProperties}
            onClick={() => pickColor(session, color)}
          />
        ))}
      </div>
      <div className="tray-group" role="group" aria-label={style.forText ? "Text size" : "Line width"}>
        {SIZES.map((size) => (
          <IconButton
            key={size}
            label={(style.forText ? TEXT_NAMES : SIZE_NAMES)[size]}
            pressed={style.canSize && style.size === size}
            disabled={!style.canSize}
            onClick={() => pickSize(session, size)}
          >
            {style.forText ? (
              <span style={{ fontSize: 11 + size * 1.4, fontWeight: 600, lineHeight: 1 }}>A</span>
            ) : (
              <span className="size-dot" style={{ width: 4 + size * 1.5, height: 4 + size * 1.5 }} />
            )}
          </IconButton>
        ))}
      </div>
      <div className="tray-group" role="group" aria-label="Fill">
        {FILLS.map((fill) => (
          <IconButton
            key={fill}
            label={FILL_NAMES[fill]}
            pressed={style.canFill && style.fill === fill}
            disabled={!style.canFill}
            onClick={() => pickFill(session, fill)}
          >
            <span className={`fill-swatch is-${fill}`} />
          </IconButton>
        ))}
      </div>
    </>
  );
}
