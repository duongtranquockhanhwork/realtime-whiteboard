import { COLORS, hasLabel, type BoardElement, type NewElement } from "../board/types";
import { deleteSelection, duplicateSelection } from "./actions";
import type { Session } from "./session";
import { NOTE_SIZE } from "./stage/gestures";
import type { Stage } from "./stage/stage";
import { TOOLS } from "./ui/Tray";

const CLIPBOARD_TYPE = "application/x-phan-elements";

/** Global keys and the clipboard. Returns a function that removes them. */
export function attachShortcuts(session: Session, stage: Stage, showHelp: () => void): () => void {
  const { board, ui } = session;
  const events = new AbortController();
  const { signal } = events;
  const typing = () => document.activeElement instanceof HTMLElement && document.activeElement.matches("input, textarea");
  const blocked = () => typing() || document.querySelector("dialog[open]") !== null;

  const onKey = (event: KeyboardEvent) => {
    if (blocked()) return;
    const key = event.key.toLowerCase();
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };
    if (event.ctrlKey || event.metaKey) {
      if (stage.isBusy) return; // undoing half a stroke would leave the gesture writing into nothing
      if (key === "z") run(() => (event.shiftKey ? board.undoManager.redo() : board.undoManager.undo()));
      else if (key === "y") run(() => board.undoManager.redo());
      else if (key === "d") run(() => duplicateSelection(session));
      else if (key === "a") run(() => ui.set({ tool: "select", selection: board.all().map((el) => el.id) }));
      return;
    }
    if (event.altKey) return;
    if (key === " ") {
      // A focused button would take the space bar as a click.
      if (!(document.activeElement instanceof HTMLButtonElement)) run(() => stage.setSpace(true));
      return;
    }
    if (key === "escape") return run(() => stage.cancelGesture() || ui.set({ tool: "select", selection: [] }));
    if (stage.isBusy) return;

    const { selection, zoom } = ui.get();
    const tool = TOOLS.find((each) => each.key.toLowerCase() === key);
    const color = COLORS[Number(key) - 1];
    const nudge = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (tool) run(() => ui.set({ tool: tool.tool, selection: tool.tool === "select" ? selection : [] }));
    else if (color) {
      run(() => {
        const [first] = board.getMany(selection);
        const forNote = first ? first.type === "sticky" : ui.get().tool === "sticky";
        ui.set(forNote ? { noteColor: color } : { color });
        board.checkpoint();
        board.updateMany(selection, () => ({ color }));
      });
    } else if (nudge && selection.length > 0) {
      run(() => {
        const step = event.shiftKey ? 24 : 2;
        if (!event.repeat) board.checkpoint(); // holding the key is one step
        board.updateMany(selection, (el) => ({ x: el.x + nudge[0]! * step, y: el.y + nudge[1]! * step }));
      });
    } else if (key === "delete" || key === "backspace") run(() => deleteSelection(session, stage));
    else if (key === "]" || key === "[") {
      run(() => {
        board.checkpoint();
        board.restack(selection, key === "]" ? "top" : "bottom");
      });
    } else if (key === "enter" && !(document.activeElement instanceof HTMLButtonElement)) {
      const [first] = board.getMany(selection);
      if (first && hasLabel(first.type)) run(() => ui.set({ selection: [first.id], editing: first.id }));
    } else if (key === "f") run(() => stage.fit());
    else if (key === "0") run(() => stage.zoomTo(1));
    else if (key === "+" || key === "=") run(() => stage.zoomTo(zoom * 1.25));
    else if (key === "-") run(() => stage.zoomTo(zoom / 1.25));
    else if (key === "?") run(showHelp);
  };

  const onCopy = (event: ClipboardEvent) => {
    const selected = board.getMany(ui.get().selection);
    if (blocked() || selected.length === 0 || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData(CLIPBOARD_TYPE, JSON.stringify(selected));
    event.clipboardData.setData("text/plain", selected.map((el) => el.text).filter(Boolean).join("\n"));
    if (event.type === "cut") deleteSelection(session, stage);
  };

  const onPaste = (event: ClipboardEvent) => {
    if (blocked() || !event.clipboardData) return;
    event.preventDefault();
    const elements = parseElements(event.clipboardData.getData(CLIPBOARD_TYPE));
    const text = event.clipboardData.getData("text/plain").trim().slice(0, 2000);
    board.checkpoint();
    if (elements.length > 0) ui.set({ tool: "select", selection: board.duplicate(elements, 32, 32) });
    else if (text) {
      const { x, y } = stage.center;
      const { w, h } = NOTE_SIZE;
      const note: NewElement = { type: "sticky", x: x - w / 2, y: y - h / 2, w, h, color: ui.get().noteColor, text };
      ui.set({ tool: "select", selection: [board.add(note)] });
    }
  };

  addEventListener("keydown", onKey, { signal });
  addEventListener("keyup", (event) => event.key === " " && stage.setSpace(false), { signal });
  addEventListener("blur", () => stage.setSpace(false), { signal });
  document.addEventListener("copy", onCopy, { signal });
  document.addEventListener("cut", onCopy, { signal });
  document.addEventListener("paste", onPaste, { signal });
  return () => events.abort();
}

/** The clipboard can hold anything. Values that are wrong but well shaped are caught when the board reads them. */
function parseElements(json: string): BoardElement[] {
  try {
    const value: unknown = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    return value.filter((el) => typeof el?.x === "number" && typeof el.y === "number" && typeof el.text === "string" && Array.isArray(el.points)).slice(0, 5000);
  } catch {
    return [];
  }
}
