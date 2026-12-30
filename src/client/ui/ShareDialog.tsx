import { Eye, PenLine } from "lucide-react";
import { useMemo, useState } from "react";
import { encode } from "uqr";
import { copyText } from "../actions";
import { editPath, viewPath, type BoardLink } from "../links";
import { Dialog } from "./Dialog";

export function ShareDialog({ link, open, onClose }: { link: BoardLink; open: boolean; onClose: () => void }) {
  return (
    <Dialog title="Share this board" className="share" open={open} onClose={onClose}>
      <ShareLinks link={link} />
    </Dialog>
  );
}

const ONLY_HERE = /^(localhost|127\.|\[::1\])/;

function ShareLinks({ link: { key, roomId } }: { link: BoardLink }) {
  const [canDraw, setCanDraw] = useState(key !== null);
  const [copied, setCopied] = useState("");
  const url = location.origin + (canDraw && key ? editPath(key) : viewPath(roomId));

  return (
    <>
      {key && (
        <fieldset className="access">
          <legend>People with the link</legend>
          <div className="segments">
            <label>
              <input type="radio" name="access" checked={canDraw} onChange={() => setCanDraw(true)} />
              <PenLine size={16} /> can draw
            </label>
            <label>
              <input type="radio" name="access" checked={!canDraw} onChange={() => setCanDraw(false)} />
              <Eye size={16} /> can only watch
            </label>
          </div>
        </fieldset>
      )}
      <div className="share-link">
        <input readOnly aria-label="Link" value={url} onFocus={(event) => event.target.select()} />
        <button type="button" className="primary-button" onClick={async () => setCopied((await copyText(url)) ? url : "")}>
          {copied === url ? "Copied" : "Copy link"}
        </button>
      </div>
      <QrCode text={url} />
      <p className="share-note">
        {ONLY_HERE.test(location.host)
          ? "This address works only on this computer. For others in your network, open the board at the address that the server printed when it started, and share that one."
          : canDraw
            ? "Anyone with this link can draw, write and delete. Treat it like a key."
            : "Anyone with this link sees every change as it happens, and cannot get from it to the link for drawing."}
      </p>
    </>
  );
}

/** Dark on white in both themes, because many cameras cannot read it the other way round. */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const code = encode(text, { ecc: "M", border: 3 });
    const cells = code.data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : [])));
    return { size: code.size, path: cells.join("") };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code with this link" shapeRendering="crispEdges">
      <path d={path} />
    </svg>
  );
}
