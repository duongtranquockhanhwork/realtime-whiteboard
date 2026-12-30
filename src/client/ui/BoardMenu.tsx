import { CircleHelp, ClipboardCopy, CopyPlus, Ellipsis, FileDown, ImageDown } from "lucide-react";
import { canCopyPictures, copyBoard, copyPng, saveFile, savePng } from "../actions";
import { ThemeSwitch } from "../effects/ThemeSwitch";
import { editPath } from "../links";
import type { Session } from "../session";
import { IconButton } from "./IconButton";
import { Popover } from "./Popover";

export type Navigate = (path: string, notice?: string) => void;

export function BoardMenu({ session, navigate, onHelp }: { session: Session; navigate: Navigate; onHelp: () => void }) {
  const copy = async () => navigate(editPath(await copyBoard(session)), "This is your own copy, with its own links");
  const items = [
    { label: "Save as PNG", Icon: ImageDown, run: () => savePng(session) },
    ...(canCopyPictures() ? [{ label: "Copy as picture", Icon: ClipboardCopy, run: () => copyPng(session) }] : []),
    { label: "Save to a file", Icon: FileDown, run: () => saveFile(session) },
    { label: "Make a copy", Icon: CopyPlus, run: copy },
    { label: "Help and shortcuts", Icon: CircleHelp, run: onHelp },
  ];
  return (
    <Popover
      label="More"
      className="menu"
      button={(props) => (
        <IconButton label="More" {...props}>
          <Ellipsis size={20} />
        </IconButton>
      )}
    >
      {(close) => (
        <>
          {items.map(({ label, Icon, run }) => (
            <button
              key={label}
              type="button"
              className="menu-item"
              onClick={() => {
                close();
                void run();
              }}
            >
              <Icon size={18} /> {label}
            </button>
          ))}
          <div className="menu-item menu-theme">
            Dark theme <ThemeSwitch />
          </div>
        </>
      )}
    </Popover>
  );
}
