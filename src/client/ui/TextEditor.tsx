import { useEffect, useLayoutEffect, useRef } from "react";
import { TextBinding } from "../../board/textBinding";
import { hasFill, isLinear } from "../../board/types";
import type { Session } from "../session";
import { paletteFor } from "../stage/palette";
import type { Stage } from "../stage/stage";
import { layoutLabel, LINE_HEIGHT } from "../stage/text";
import { useUi } from "../store";
import { isDark } from "../theme";

/** A new undo step starts when typing resumes after a pause this long. */
const TYPING_PAUSE_MS = 900;

export function TextEditor({ stage, session }: { stage: Stage; session: Session }) {
  const editing = useUi(session.ui, (state) => state.editing);
  return editing && <Editor key={editing} id={editing} stage={stage} session={session} />;
}

function Editor({ id, stage, session: { board, ui } }: { id: string; stage: Stage; session: Session }) {
  const field = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const node = field.current;
      const el = board.get(id);
      if (!node || !el) return;
      const palette = paletteFor(isDark());
      const free = el.type === "text";
      const wraps = !free && !isLinear(el.type);
      const layout = free ? null : layoutLabel(el);
      const fontSize = layout?.fontSize ?? el.fontSize;
      const height = layout ? layout.lines.length * fontSize * LINE_HEIGHT : el.h;
      const spare = wraps ? 0 : fontSize; // room for the next letter, which is typed before the text is measured again
      const x = el.x + (layout ? layout.box.x - spare / 2 : 0);
      const y = el.y + (layout ? layout.box.y + Math.max(0, (layout.box.h - height) / 2) : 0);
      const at = stage.toScreen({ x, y });
      Object.assign(node.style, {
        transform: `translate(${at.x}px, ${at.y}px) scale(${stage.view.zoom})`,
        width: `${(layout?.box.w ?? el.w) + spare}px`,
        height: `${height}px`,
        fontSize: `${fontSize}px`,
        textAlign: free ? "left" : "center",
        whiteSpace: wraps ? "pre-wrap" : "pre",
        color:
          el.type === "sticky" ? palette.paperInk : hasFill(el.type) && el.fill === "solid" ? palette.board : palette.ink[el.color],
      });
    };
    place();
    return stage.onPaint(place);
  }, [id, stage, board]);

  useEffect(() => {
    const node = field.current!;
    const text = board.textOf(id);
    if (!text) return ui.set({ editing: null });
    const binding = new TextBinding(text, node, (change) => board.transact(change));
    let lastInput = performance.now();
    const beforeInput = () => {
      const now = performance.now();
      if (now - lastInput > TYPING_PAUSE_MS) board.checkpoint();
      lastInput = now;
    };
    node.addEventListener("beforeinput", beforeInput);
    node.addEventListener("input", binding.onInput);
    node.addEventListener("compositionstart", binding.onCompositionStart);
    node.addEventListener("compositionend", binding.onCompositionEnd);
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
    return () => {
      binding.destroy();
      node.removeEventListener("beforeinput", beforeInput);
      node.removeEventListener("input", binding.onInput);
      node.removeEventListener("compositionstart", binding.onCompositionStart);
      node.removeEventListener("compositionend", binding.onCompositionEnd);
      // A free text with nothing in it would be invisible and impossible to click.
      const el = board.get(id);
      if (el?.type === "text" && el.text.trim() === "") board.remove([id]);
      board.checkpoint();
    };
  }, [id, board, ui]);

  return (
    <textarea
      ref={field}
      className="text-editor"
      aria-label="Text"
      spellCheck={false}
      onBlur={() => ui.set({ editing: null })}
      onKeyDown={(event) => {
        event.stopPropagation(); // letters are text here, not tool shortcuts
        if (event.key === "Escape" && !event.nativeEvent.isComposing) ui.set({ editing: null });
        const modifier = event.ctrlKey || event.metaKey;
        if (modifier && event.key.toLowerCase() === "z") {
          // The browser's own undo knows nothing about other people's edits.
          event.preventDefault();
          if (event.shiftKey) board.undoManager.redo();
          else board.undoManager.undo();
        }
      }}
    />
  );
}
