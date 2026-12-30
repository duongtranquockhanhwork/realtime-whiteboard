import { Eye, Maximize, Redo2, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useState } from "react";
import { copyBoard } from "../actions";
import { editPath } from "../links";
import type { Session } from "../session";
import type { Stage } from "../stage/stage";
import { useUi } from "../store";
import type { Navigate } from "./BoardMenu";
import { IconButton } from "./IconButton";
import { Tray } from "./Tray";

/** Everything along the bottom edge. A grid, so that nothing can end up on top of anything else. */
export function Dock({ session, stage, navigate }: { session: Session; stage: Stage; navigate: Navigate }) {
  const zoom = useUi(session.ui, (state) => state.zoom);
  return (
    <div className="dock">
      {session.canEdit ? (
        <>
          <History session={session} />
          <Tray session={session} stage={stage} />
        </>
      ) : (
        <div className="panel view-only">
          <Eye size={18} />
          <span>View only</span>
          <button
            type="button"
            className="plain-button is-small"
            onClick={async () => navigate(editPath(await copyBoard(session)), "This is your own copy. Draw on it as you like.")}
          >
            Make your own copy
          </button>
        </div>
      )}
      <div className="panel dock-zoom">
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
    </div>
  );
}

function History({ session: { board } }: { session: Session }) {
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
    <div className="panel dock-history">
      <IconButton label="Undo my last change" shortcut="Ctrl+Z" disabled={!can.undo} onClick={() => undoManager.undo()}>
        <Undo2 size={18} />
      </IconButton>
      <IconButton label="Redo" shortcut="Ctrl+Shift+Z" disabled={!can.redo} onClick={() => undoManager.redo()}>
        <Redo2 size={18} />
      </IconButton>
    </div>
  );
}
