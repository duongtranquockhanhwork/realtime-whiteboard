import { Maximize, Redo2, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useState } from "react";
import type { Session } from "../session";
import type { Stage } from "../stage/stage";
import { useUi } from "../store";
import { IconButton } from "./IconButton";

export function ViewControls({ session: { board, ui }, stage }: { session: Session; stage: Stage }) {
  const zoom = useUi(ui, (state) => state.zoom);
  const { undoManager } = board;
  const [can, setCan] = useState({ undo: false, redo: false });

  useEffect(() => {
    const update = () => setCan({ undo: undoManager.canUndo(), redo: undoManager.canRedo() });
    update();
    const events = ["stack-item-added", "stack-item-popped", "stack-cleared"] as const;
    events.forEach((event) => undoManager.on(event, update));
    return () => events.forEach((event) => undoManager.off(event, update));
  }, [undoManager]);

  return (
    <>
      <div className="panel corner-left">
        <IconButton label="Undo my last change" shortcut="Ctrl+Z" disabled={!can.undo} onClick={() => undoManager.undo()}>
          <Undo2 size={18} />
        </IconButton>
        <IconButton label="Redo" shortcut="Ctrl+Shift+Z" disabled={!can.redo} onClick={() => undoManager.redo()}>
          <Redo2 size={18} />
        </IconButton>
      </div>
      <div className="panel corner-right">
        <IconButton label="Zoom out" shortcut="-" onClick={() => stage.zoomTo(zoom / 1.25)}>
          <ZoomOut size={18} />
        </IconButton>
        <button type="button" className="zoom-value" title="Back to 100% (0)" onClick={() => stage.zoomTo(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <IconButton label="Zoom in" shortcut="+" onClick={() => stage.zoomTo(zoom * 1.25)}>
          <ZoomIn size={18} />
        </IconButton>
        <IconButton label="Show everything" shortcut="F" onClick={() => stage.fit()}>
          <Maximize size={17} />
        </IconButton>
      </div>
    </>
  );
}
