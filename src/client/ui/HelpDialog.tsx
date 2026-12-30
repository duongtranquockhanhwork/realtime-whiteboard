import { TOOLS } from "../tools";
import { Dialog } from "./Dialog";
import { useMedia, useTouchOnly } from "./hooks";

type Rows = [string, string][];

const TOOL_KEYS: Rows = [...TOOLS.map(({ label, key }): [string, string] => [label, key]), ["Picture", "I"]];

const KEYS: Rows = [
  ["Undo your own last change", "Ctrl Z"],
  ["Redo", "Ctrl Shift Z"],
  ["Copy, paste, duplicate", "Ctrl C, V, D"],
  ["Select everything", "Ctrl A"],
  ["Delete", "Del"],
  ["To front, to back", "] , ["],
  ["Pick a colour", "1 to 6"],
  ["Edit text", "Enter"],
  ["Straight lines, squares, keep ratio", "Shift"],
  ["Do not snap or attach", "Ctrl"],
  ["Move around", "Space, or wheel"],
  ["Zoom", "Ctrl wheel, + , -"],
  ["Show everything", "F"],
];

const FINGERS: Rows = [
  ["Move around and zoom", "Two fingers"],
  ["Write anywhere", "Double tap"],
  ["Select several things", "Drag from an empty place"],
];

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const hasTouch = useMedia("(any-pointer: coarse)");
  const touchOnly = useTouchOnly();
  return (
    <Dialog title="Help and shortcuts" className="help" open={open} onClose={onClose}>
      <ul className="help-tips">
        <li>An arrow that starts or ends on something stays attached to it.</li>
        <li>{touchOnly ? "Double-tap" : "Double-click"} an arrow, a shape or a note to write on it.</li>
        <li>{touchOnly ? "The picture button adds photos, or takes one." : "Pictures can be pasted or dropped on the board."}</li>
      </ul>
      {hasTouch && <List rows={FINGERS} />}
      {!touchOnly && (
        <div className="help-columns">
          <List rows={TOOL_KEYS} />
          <List rows={KEYS} />
        </div>
      )}
    </Dialog>
  );
}

function List({ rows }: { rows: Rows }) {
  return (
    <dl>
      {rows.map(([label, how]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{how}</dd>
        </div>
      ))}
    </dl>
  );
}
