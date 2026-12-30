import { isLinear, type BoardElement } from "../../board/types";

export const BOARD_FONT = '"Patrick Hand", "Segoe Print", cursive';
export const LINE_HEIGHT = 1.25;
export const LABEL_PADDING = 12;
const LABEL_SIZES = [32, 28, 24, 20, 17, 14, 12, 10];

const context = document.createElement("canvas").getContext("2d")!;
let widths = new Map<string, number>();

/** Widths are measured once at 100px and scaled, so resizing a text does not measure it again. */
function widthOf(text: string, fontSize: number): number {
  let width = widths.get(text);
  if (width === undefined) {
    context.font = `100px ${BOARD_FONT}`;
    width = context.measureText(text).width;
    if (widths.size > 20_000) widths = new Map();
    widths.set(text, width);
  }
  return (width * fontSize) / 100;
}

/** Loads the board font (Latin and Vietnamese), then forgets everything measured with the fallback font. */
export async function loadBoardFont() {
  await document.fonts.load(`100px ${BOARD_FONT}`, "aạăơưđ");
  widths = new Map();
  layouts = new WeakMap();
}

export function measureText(text: string, fontSize: number) {
  const lines = text.split("\n");
  return {
    w: Math.max(fontSize * 0.5, ...lines.map((line) => widthOf(line, fontSize))) + 2,
    h: lines.length * fontSize * LINE_HEIGHT,
  };
}

/** Same rules as `white-space: pre-wrap; overflow-wrap: anywhere`, so the editor and the canvas break alike. */
export function wrapText(text: string, maxWidth: number, width: (text: string) => number): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.match(/\S+\s*|\s+/g) ?? []) {
      if (line && width(line + word.trimEnd()) > maxWidth) {
        lines.push(line.trimEnd());
        line = "";
      }
      line += word;
      while (width(line.trimEnd()) > maxWidth && line.trimEnd().length > 1) {
        const letters = [...line];
        let fits = letters.length - 1;
        while (fits > 1 && width(letters.slice(0, fits).join("")) > maxWidth) fits--;
        lines.push(letters.slice(0, fits).join(""));
        line = letters.slice(fits).join("");
      }
    }
    return [...lines, line.trimEnd()];
  });
}

export interface LabelLayout {
  lines: string[];
  fontSize: number;
  /** Area the text may use, relative to the element. */
  box: { x: number; y: number; w: number; h: number };
}

let layouts = new WeakMap<BoardElement, LabelLayout>();

export function layoutLabel(el: BoardElement): LabelLayout {
  const known = layouts.get(el);
  if (known) return known;
  const layout = isLinear(el.type) ? layoutOverLine(el) : layoutInside(el);
  layouts.set(el, layout);
  return layout;
}

/** Over the middle of a line, always in the same size. */
function layoutOverLine(el: BoardElement): LabelLayout {
  const { w, h } = el.label ?? measureText("", el.fontSize);
  return { lines: el.text.split("\n"), fontSize: el.fontSize, box: { x: (el.w - w) / 2, y: (el.h - h) / 2, w, h } };
}

/** Inside a sticky note or shape, in the largest size at which all of it fits. */
function layoutInside(el: BoardElement): LabelLayout {
  // The largest upright rectangle inside an ellipse is 71% as wide, inside a diamond 50%, plus a little slack.
  const share = el.type === "ellipse" ? 0.75 : el.type === "diamond" ? 0.64 : 1;
  const w = Math.max(10, el.w * share - (share === 1 ? 2 * LABEL_PADDING : 0));
  const h = Math.max(10, el.h * share - (share === 1 ? 2 * LABEL_PADDING : 0));
  const box = { x: (el.w - w) / 2, y: (el.h - h) / 2, w, h };
  let layout: LabelLayout | undefined;
  for (const fontSize of LABEL_SIZES) {
    const lines = wrapText(el.text, w, (text) => widthOf(text, fontSize));
    layout = { lines, fontSize, box };
    const longestWord = Math.max(0, ...el.text.split(/\s+/).map((word) => widthOf(word, fontSize)));
    if (lines.length * fontSize * LINE_HEIGHT <= h && longestWord <= w) break;
  }
  return layout!;
}
