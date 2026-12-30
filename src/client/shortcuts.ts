import { readBoardFile, writeBoardFile } from "../board/boardFile";
import { unionOf, boundsOf } from "../board/geometry";
import { COLORS, hasLabel, type Point } from "../board/types";
import { addPictures, choosePictures, deleteSelection, duplicateSelection, pickColor } from "./actions";
import type { Session } from "./session";
import { NOTE_SIZE } from "./stage/gestures";
import type { Stage } from "./stage/stage";
import { measureText } from "./stage/text";
import { TOOLS } from "./tools";

const CLIPBOARD_TYPE = "application/x-phan-elements";
const NUDGES: Record<string, readonly [number, number]> = {
  arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1],
};

/** Global keys, the clipboard, and files dropped on the board. Returns a function that removes them. */
export function attachShortcuts(session: Session, stage: Stage, showHelp: () => void): () => void {
  const { board, ui, canEdit } = session;
  const events = new AbortController();
  const { signal } = events;
  const typing = () => document.activeElement instanceof HTMLElement && document.activeElement.matches("input, textarea");
  const blocked = () => typing() || document.querySelector("dialog[open]") !== null;
  /** A focused button takes the space bar and Enter as a click. */
  const onButton = () => document.activeElement instanceof HTMLButtonElement;

  const onKey = (event: KeyboardEvent) => {
    if (blocked()) return;
    const key = event.key.toLowerCase();
    const run = (action: () => unknown) => {
      event.preventDefault();
      action();
    };
    const modifier = event.ctrlKey || event.metaKey;
    if (!modifier && !event.altKey) {
      const { zoom } = ui.get();
      if (key === " " && !onButton()) return run(() => stage.setSpace(true));
      if (key === "escape") return run(cancel);
      if (key === "f") return run(() => stage.fit());
      if (key === "0") return run(() => stage.zoomTo(1));
      if (key === "+" || key === "=") return run(() => stage.zoomTo(zoom * 1.25));
      if (key === "-") return run(() => stage.zoomTo(zoom / 1.25));
      if (key === "?") return run(showHelp);
    }
    // Undoing half a stroke would leave the gesture writing into nothing.
    if (!canEdit || stage.isBusy) return;
    if (modifier) onCommand(key, event.shiftKey, run);
    else if (!event.altKey) onEditKey(key, event, run);
  };

  /** One thing at a time: the gesture, following somebody, then the tool and the selection. */
  const cancel = () => {
    if (stage.cancelGesture()) return;
    if (ui.get().following !== null) return stage.follow(null);
    if (canEdit) ui.set({ tool: "select", selection: [] });
  };

  const onCommand = (key: string, shift: boolean, run: (action: () => unknown) => void) => {
    if (key === "z") run(() => (shift ? board.undoManager.redo() : board.undoManager.undo()));
    else if (key === "y") run(() => board.undoManager.redo());
    else if (key === "d") run(() => duplicateSelection(session));
    else if (key === "a") run(() => ui.set({ tool: "select", selection: board.all().map((el) => el.id) }));
  };

  const onEditKey = (key: string, { shiftKey, repeat }: KeyboardEvent, run: (action: () => unknown) => void) => {
    const { selection } = ui.get();
    const tool = TOOLS.find((each) => each.key.toLowerCase() === key)?.tool;
    const color = COLORS[Number(key) - 1];
    const nudge = NUDGES[key];
    if (tool) run(() => ui.set({ tool, selection: tool === "select" ? selection : [] }));
    else if (color) run(() => pickColor(session, color));
    else if (key === "i") run(() => choosePictures(session, stage));
    else if (nudge && selection.length > 0) {
      run(() => {
        const step = shiftKey ? 24 : 2;
        if (!repeat) board.checkpoint(); // holding the key is one step
        board.move(board.getMany(selection), nudge[0] * step, nudge[1] * step);
      });
    } else if (key === "delete" || key === "backspace") run(() => deleteSelection(session, stage));
    else if (key === "]" || key === "[") {
      run(() => {
        board.checkpoint();
        board.restack(selection, key === "]" ? "top" : "bottom");
      });
    } else if (key === "enter" && !onButton()) {
      const [first] = board.getMany(selection);
      if (first && hasLabel(first.type)) run(() => ui.set({ selection: [first.id], editing: first.id }));
    }
  };

  const onCopy = (event: ClipboardEvent) => {
    const selected = board.getMany(ui.get().selection);
    if (blocked() || selected.length === 0 || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData(CLIPBOARD_TYPE, writeBoardFile({ title: "", elements: selected }));
    event.clipboardData.setData("text/plain", selected.map((el) => el.text).filter(Boolean).join("\n"));
    if (event.type === "cut") deleteSelection(session, stage);
  };

  let lastPaste = { at: { x: NaN, y: NaN }, count: 0 };
  /** Where to paste. Pasting twice without moving the mouse must not hide one copy behind the other. */
  const nextPlace = (): Point => {
    const at = stage.dropPoint;
    const again = at.x === lastPaste.at.x && at.y === lastPaste.at.y;
    lastPaste = { at, count: again ? lastPaste.count + 1 : 0 };
    return { x: at.x + 24 * lastPaste.count, y: at.y + 24 * lastPaste.count };
  };

  const onPaste = (event: ClipboardEvent) => {
    const { clipboardData } = event;
    if (blocked() || !canEdit || !clipboardData) return;
    event.preventDefault();
    const copied = readBoardFile(clipboardData.getData(CLIPBOARD_TYPE), measureText);
    const area = copied && unionOf(copied.elements.map(boundsOf));
    const files = [...clipboardData.files];
    const text = clipboardData.getData("text/plain").trim().slice(0, 2000);
    if (copied && area) {
      const { x, y } = nextPlace();
      board.checkpoint();
      const pasted = board.duplicate(copied.elements, x - area.x - area.w / 2, y - area.y - area.h / 2);
      ui.set({ tool: "select", selection: pasted });
    } else if (files.length > 0) void addPictures(session, files, nextPlace());
    else if (text) {
      const { x, y } = nextPlace();
      const { w, h } = NOTE_SIZE;
      board.checkpoint();
      const note = board.add({ type: "sticky", x: x - w / 2, y: y - h / 2, w, h, color: ui.get().noteColor, text });
      ui.set({ tool: "select", selection: [note] });
    }
  };

  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault(); // otherwise the browser leaves the board to show the file
    event.dataTransfer.dropEffect = canEdit ? "copy" : "none";
  };
  const onDrop = (event: DragEvent) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    if (canEdit && !blocked()) void addPictures(session, [...event.dataTransfer.files], stage.pointAt(event));
  };

  addEventListener("keydown", onKey, { signal });
  addEventListener("keyup", (event) => event.key === " " && stage.setSpace(false), { signal });
  addEventListener("blur", () => stage.setSpace(false), { signal });
  addEventListener("dragover", onDragOver, { signal });
  addEventListener("drop", onDrop, { signal });
  document.addEventListener("copy", onCopy, { signal });
  document.addEventListener("cut", onCopy, { signal });
  document.addEventListener("paste", onPaste, { signal });
  return () => events.abort();
}
