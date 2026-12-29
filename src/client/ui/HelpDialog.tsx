import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { IconButton } from "./IconButton";
import { TOOLS } from "./Tray";

const ACTIONS: [string, string][] = [
  ["Undo your own last change", "Ctrl Z"],
  ["Redo", "Ctrl Shift Z"],
  ["Copy, paste, duplicate", "Ctrl C, V, D"],
  ["Select everything", "Ctrl A"],
  ["Delete", "Del"],
  ["To front, to back", "] , ["],
  ["Pick a colour", "1 to 6"],
  ["Edit text", "Enter"],
  ["Straight lines, squares, keep ratio", "Shift"],
  ["Move around", "Space, or wheel"],
  ["Zoom", "Ctrl wheel, + , -"],
  ["Show everything", "F"],
];

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  return (
    <dialog ref={dialog} className="help" aria-label="Shortcuts" onClose={onClose} onClick={(event) => event.target === dialog.current && onClose()}>
      <div className="help-body">
        <div className="help-head">
          <h2>Shortcuts</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        <div className="help-columns">
          <dl>
            {TOOLS.map(({ label, key }) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{key}</dd>
              </div>
            ))}
          </dl>
          <dl>
            {ACTIONS.map(([label, keys]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{keys}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </dialog>
  );
}
