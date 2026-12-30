import { ArrowRight, Eye, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { Board } from "../../board/board";
import { readBoardFile } from "../../board/boardFile";
import { fillWithSample } from "../../board/sample";
import { createKey } from "../../shared/roomId";
import { createBoard, forgetBoard, recentBoards, sendUnsentBoards } from "../boards";
import { ThemeSwitch } from "../effects/ThemeSwitch";
import { chooseFiles } from "../files";
import { editPath } from "../links";
import { renderToCanvas } from "../stage/draw";
import { paletteFor } from "../stage/palette";
import { loadBoardFont, measureText } from "../stage/text";
import { useDark } from "../theme";
import type { Navigate } from "./BoardMenu";
import { Logo } from "./Logo";

const formatDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function HomePage({ navigate, brokenLink }: { navigate: Navigate; brokenLink: boolean }) {
  const [recent, setRecent] = useState(recentBoards);
  const [problem, setProblem] = useState(brokenLink ? "That link is not complete. Ask for it again, or start a new board." : "");

  useEffect(() => {
    document.title = "Phấn";
    const leaving = new AbortController();
    sendUnsentBoards(() => setRecent(recentBoards()), leaving.signal);
    return () => leaving.abort();
  }, []);

  const openFile = () =>
    chooseFiles(".json,application/json", false, async ([file]) => {
      const saved = file && readBoardFile(await file.text(), measureText);
      if (saved) navigate(editPath(await createBoard(saved)));
      else setProblem("That file is not a saved board.");
    });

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
          {problem && (
            <p className="home-problem" role="alert">
              {problem}
            </p>
          )}
          <div className="home-actions">
            <button type="button" className="primary-button is-large" onClick={() => navigate(editPath(createKey()))}>
              <Plus size={19} /> New board
            </button>
            <button type="button" className="plain-button is-large" onClick={() => navigate(`${editPath(createKey())}?sample`)}>
              Open the sample <ArrowRight size={18} />
            </button>
          </div>
          <button type="button" className="text-button" onClick={openFile}>
            Open a board saved to a file
          </button>
          {recent.length > 0 && (
            <div className="recent">
              <h2>Boards opened on this device</h2>
              <ul>
                {recent.map(({ path, title, openedAt, unsent }) => (
                  <li key={path}>
                    <a href={path}>
                      <span className="recent-title">{title || "Untitled board"}</span>
                      {path.startsWith("/v/") && <Eye size={15} aria-label="view only" />}
                      {unsent ? (
                        <span className="recent-unsent">not sent yet</span>
                      ) : (
                        <time dateTime={new Date(openedAt).toISOString()}>{formatDate.format(openedAt)}</time>
                      )}
                    </a>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Remove ${title || "Untitled board"} from this list`}
                      title="Remove from this list"
                      onClick={() => {
                        forgetBoard(path);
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
    const frame = holder.current!;
    const board = new Board(new Y.Doc(), { measureText });
    fillWithSample(board);
    const area = board.boundsOf()!;
    // Painted in the size it is shown in: browsers make a mess of thin lines when they shrink a picture.
    const paint = () =>
      frame.replaceChildren(renderToCanvas(board.all(), area, paletteFor(dark), 40, true, frame.clientWidth * devicePixelRatio));
    const resize = new ResizeObserver(paint);
    resize.observe(frame);
    return () => {
      resize.disconnect();
      board.doc.destroy();
    };
  }, [dark, fontReady]);

  return <div ref={holder} className="home-picture" role="img" aria-label="A board with sticky notes and a flow chart" />;
}
