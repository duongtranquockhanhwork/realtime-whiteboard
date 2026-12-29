import { ArrowRight, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { Board } from "../../board/board";
import { fillWithSample } from "../../board/sample";
import { createRoomId } from "../../shared/roomId";
import { ThemeSwitch } from "../effects/ThemeSwitch";
import { forgetBoard, recentBoards } from "../recentBoards";
import { renderToCanvas } from "../stage/draw";
import { paletteFor } from "../stage/palette";
import { loadBoardFont, measureText } from "../stage/text";
import { useDark } from "../theme";
import { Logo } from "./Logo";

const formatDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function HomePage({ navigate }: { navigate: (path: string) => void }) {
  const [recent, setRecent] = useState(recentBoards);
  return (
    <div className="home">
      <header className="home-head">
        <span className="wordmark">
          <Logo size={30} /> Phấn
        </span>
        <ThemeSwitch />
      </header>
      <main className="home-main">
        <section className="home-intro">
          <h1>One board, everybody’s chalk.</h1>
          <p>Draw together from different computers. If your network drops, keep going: your changes join the others when it returns.</p>
          <div className="home-actions">
            <button type="button" className="primary-button is-large" onClick={() => navigate(`/b/${createRoomId()}`)}>
              <Plus size={19} /> New board
            </button>
            <button type="button" className="plain-button is-large" onClick={() => navigate(`/b/${createRoomId()}?sample`)}>
              Open the sample <ArrowRight size={18} />
            </button>
          </div>
          {recent.length > 0 && (
            <div className="recent">
              <h2>Boards opened on this device</h2>
              <ul>
                {recent.map(({ id, title, openedAt }) => (
                  <li key={id}>
                    <a href={`/b/${id}`}>
                      <span>{title || "Untitled board"}</span>
                      <time dateTime={new Date(openedAt).toISOString()}>{formatDate.format(openedAt)}</time>
                    </a>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Remove ${title || "Untitled board"} from this list`}
                      title="Remove from this list"
                      onClick={() => {
                        forgetBoard(id);
                        setRecent(recentBoards());
                      }}
                    >
                      <X size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
        <SamplePicture />
      </main>
    </div>
  );
}

/** The sample board, painted by the same code that paints a real one. */
function SamplePicture() {
  const dark = useDark();
  const holder = useRef<HTMLDivElement>(null);
  const [fontReady, setFontReady] = useState(false);

  useEffect(() => void loadBoardFont().then(() => setFontReady(true)), []);
  useEffect(() => {
    if (!fontReady) return;
    const board = new Board(new Y.Doc(), { measureText });
    fillWithSample(board);
    holder.current?.replaceChildren(renderToCanvas(board.all(), board.boundsOf()!, paletteFor(dark), 40, true));
    board.doc.destroy();
  }, [dark, fontReady]);

  return <div ref={holder} className="home-picture" role="img" aria-label="A board with sticky notes and a flow chart" />;
}
