import type { Board } from "./board";
import type { Anchor, Color, NewElement } from "./types";

/** A filled-in board, so that a first visitor has something to move around. */
export function fillWithSample(board: Board) {
  const add = (element: NewElement) => board.add(element);
  const text = (x: number, y: number, value: string, fontSize = 24, color: Color = "ink") =>
    add({ type: "text", x, y, text: value, fontSize, color });
  const note = (x: number, y: number, color: Color, value: string) =>
    add({ type: "sticky", x, y, w: 164, h: 148, color, text: value });
  const box = (type: "rect" | "diamond" | "ellipse", x: number, y: number, w: number, h: number, color: Color, value: string) =>
    add({ type, x, y, w, h, color, fill: "tint", size: 4, text: value });
  const middle = (id: string): Anchor => ({ id, x: 0.5, y: 0.5 });
  /** The coordinates only matter if one of the two is deleted by somebody whose copy does not have the arrow yet. */
  const arrow = (from: string, to: string, x: number, y: number, w: number, h: number, value = "") =>
    add({ type: "arrow", x, y, w, h, from: middle(from), to: middle(to), size: 4, text: value });

  board.checkpoint();
  board.transact(() => {
    board.setTitle("Reading app, first sketch");
    text(0, 0, "Reading app, first sketch", 48);
    stroke(board, 4, 66, 470, "amber");

    text(0, 112, "What readers asked for", 28, "green");
    note(0, 160, "amber", "Pick up where I left off");
    note(180, 160, "amber", "Read on the bus without signal");
    note(0, 324, "green", "Share one quote, not the whole page");
    note(180, 324, "blue", "Bigger text at night");
    note(90, 488, "red", "Too many taps to open a book");

    text(460, 112, "How opening a book works", 28, "blue");
    const tap = box("ellipse", 460, 170, 170, 84, "green", "Tap a cover");
    const check = box("diamond", 706, 142, 190, 140, "amber", "On the device?");
    const open = box("rect", 996, 170, 180, 84, "blue", "Open last page");
    const download = box("rect", 711, 386, 180, 84, "violet", "Download chapter");
    arrow(tap, check, 636, 212, 64, 0);
    arrow(check, open, 902, 212, 88, 0, "yes");
    arrow(check, download, 801, 288, 0, 92, "no");
    arrow(download, open, 860, 380, 160, -120);

    text(460, 520, "Try this:", 28, "red");
    text(460, 562, "1. Drag a box: its arrows follow\n2. Open the link in a second window and draw in both\n3. Turn the network off, keep drawing, turn it on", 24);
  });
}

/** A slightly wavy underline, drawn with the pen tool's own data format. */
function stroke(board: Board, x: number, y: number, length: number, color: Color) {
  const points: number[] = [];
  for (let at = 0; at <= length; at += 10) points.push(at * 10, Math.round(Math.sin(at / 38) * 35 - at / 12));
  board.add({ type: "pen", x, y, points, color, size: 8 });
}
