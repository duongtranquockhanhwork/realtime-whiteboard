import { ImagePlus } from "lucide-react";
import { useState } from "react";
import { choosePictures } from "../actions";
import type { Session } from "../session";
import type { Stage } from "../stage/stage";
import { useUi, type Tool } from "../store";
import { BASIC_TOOLS, SHAPE_TOOLS, type ToolInfo } from "../tools";
import { IconButton } from "./IconButton";
import { useMedia } from "./hooks";
import { Popover } from "./Popover";
import { StyleControls, useStyle } from "./StyleControls";

const COMPACT = "(max-width: 980px)";

/** The ledge under the board. On small screens the shapes and the style move into two panels. */
export function Tray({ session, stage }: { session: Session; stage: Stage }) {
  const { ui } = session;
  const tool = useUi(ui, (state) => state.tool);
  const compact = useMedia(COMPACT);
  const choose = (next: Tool) => ui.set({ tool: next, selection: next === "select" ? ui.get().selection : [], editing: null });
  const button = ({ tool: each, label, key, Icon }: ToolInfo) => (
    <IconButton key={each} label={label} shortcut={key} pressed={tool === each} onClick={() => choose(each)}>
      <Icon size={19} strokeWidth={1.9} />
    </IconButton>
  );
  return (
    <div className={`tray ${compact ? "is-compact" : ""}`} role="toolbar" aria-label="Drawing tools">
      <div className="tray-group">
        {BASIC_TOOLS.map(button)}
        {compact ? <ShapesButton tool={tool} choose={choose} /> : SHAPE_TOOLS.map(button)}
        <IconButton label="Picture" shortcut="I" onClick={() => choosePictures(session, stage)}>
          <ImagePlus size={19} strokeWidth={1.9} />
        </IconButton>
        {compact && <StyleButton session={session} />}
      </div>
      {!compact && <StyleControls session={session} />}
    </div>
  );
}

function ShapesButton({ tool, choose }: { tool: Tool; choose: (tool: Tool) => void }) {
  const [last, setLast] = useState(SHAPE_TOOLS[0]!);
  const active = SHAPE_TOOLS.find((each) => each.tool === tool);
  const { Icon } = active ?? last;
  return (
    <Popover
      label="Shapes"
      className="tray-card"
      button={(props) => (
        <IconButton label="Shapes" pressed={active !== undefined} {...props}>
          <Icon size={19} strokeWidth={1.9} />
        </IconButton>
      )}
    >
      {(close) =>
        SHAPE_TOOLS.map((each) => (
          <button
            key={each.tool}
            type="button"
            className="menu-item"
            aria-pressed={tool === each.tool}
            onClick={() => {
              setLast(each);
              choose(each.tool);
              close();
            }}
          >
            <each.Icon size={19} strokeWidth={1.9} /> {each.label}
          </button>
        ))
      }
    </Popover>
  );
}

function StyleButton({ session }: { session: Session }) {
  const { chalk, color } = useStyle(session);
  return (
    <Popover
      label="Style"
      className="tray-card style-card"
      button={(props) => (
        <IconButton label="Style" {...props}>
          <span className="style-dot" style={{ background: chalk[color] }} />
        </IconButton>
      )}
    >
      {() => <StyleControls session={session} />}
    </Popover>
  );
}
