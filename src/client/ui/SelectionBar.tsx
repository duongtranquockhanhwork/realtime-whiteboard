import { BringToFront, Copy, Pencil, SendToBack, Trash2 } from "lucide-react";
import { hasLabel } from "../../board/types";
import { deleteSelection, duplicateSelection } from "../actions";
import type { Session } from "../session";
import type { Stage } from "../stage/stage";
import { useUi } from "../store";
import { IconButton } from "./IconButton";

export function SelectionBar({ session, stage }: { session: Session; stage: Stage }) {
  const { board, ui } = session;
  const box = useUi(ui, (state) => state.selectionBox);
  const selection = useUi(ui, (state) => state.selection);
  if (!box) return null;

  const [first] = board.getMany(selection);
  const above = box.y - 58;
  const top = above > 68 ? above : Math.min(box.y + box.h + 18, innerHeight - 170);
  const left = Math.max(120, Math.min(innerWidth - 120, box.x + box.w / 2));
  const restack = (end: "top" | "bottom") => {
    board.checkpoint();
    board.restack(selection, end);
  };
  return (
    <div className="selection-bar" role="toolbar" aria-label="Selection" style={{ left, top }}>
      {selection.length === 1 && first && hasLabel(first.type) && (
        <IconButton label="Edit text" shortcut="Enter" onClick={() => ui.set({ editing: first.id })}>
          <Pencil size={17} />
        </IconButton>
      )}
      <IconButton label="Duplicate" shortcut="Ctrl+D" onClick={() => duplicateSelection(session)}>
        <Copy size={17} />
      </IconButton>
      <IconButton label="Bring to front" shortcut="]" onClick={() => restack("top")}>
        <BringToFront size={17} />
      </IconButton>
      <IconButton label="Send to back" shortcut="[" onClick={() => restack("bottom")}>
        <SendToBack size={17} />
      </IconButton>
      <IconButton label="Delete" shortcut="Del" onClick={() => deleteSelection(session, stage)}>
        <Trash2 size={17} />
      </IconButton>
    </div>
  );
}
