import type { Board } from "./board";
import type { Color, NewElement } from "./types";

/** A filled-in board, so that a first visitor has something to move around. */
export function fillWithSample(board: Board) {
  const add = (element: NewElement) => board.add(element);
  const text = (x: number, y: number, value: string, fontSize = 24, color: Color = "ink") =>
    add({ type: "text", x, y, text: value, fontSize, color });
  const note = (x: number, y: number, color: Color, value: string) =>
    add({ type: "sticky", x, y, w: 164, h: 148, color, text: value });
  const box = (type: "rect" | "diamond" | "ellipse", x: number, y: number, w: number, h: number, color: Color, value: string) =>
    add({ type, x, y, w, h, color, fill: "tint", size: 4, text: value });
  const arrow = (x: number, y: number, w: number, h: number, color: Color = "ink") =>
    add({ type: "arrow", x, y, w, h, color, size: 4 });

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
    box("ellipse", 460, 170, 170, 84, "green", "Tap a cover");
    arrow(636, 212, 64, 0);
    box("diamond", 706, 142, 190, 140, "amber", "On the device?");
    arrow(902, 212, 68, 0);
    text(914, 176, "yes", 22);
    box("rect", 976, 170, 180, 84, "blue", "Open last page");
    arrow(801, 288, 0, 72);
    text(814, 304, "no", 22);
    box("rect", 711, 366, 180, 84, "violet", "Download chapter");
    arrow(897, 402, 166, -140);

    text(460, 510, "Try this:", 28, "red");
    text(460, 552, "1. Open the link in a second window\n2. Draw in both\n3. Turn the network off, keep drawing, turn it on", 24);
  });
}

/** A slightly wavy underline, drawn with the pen tool's own data format. */
function stroke(board: Board, x: number, y: number, length: number, color: Color) {
  const points: number[] = [];
  for (let at = 0; at <= length; at += 10) points.push(at * 10, Math.round(Math.sin(at / 38) * 35 - at / 12));
  board.add({ type: "pen", x, y, points, color, size: 8 });
}
