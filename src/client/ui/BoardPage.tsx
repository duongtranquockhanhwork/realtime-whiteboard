import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fillWithSample } from "../../board/sample";
import { rememberBoard } from "../boards";
import { linkPath, type BoardLink } from "../links";
import { openSession, type Session } from "../session";
import { attachShortcuts } from "../shortcuts";
import { Stage } from "../stage/stage";
import { useUi } from "../store";
import { showTabIcon } from "../tabIcon";
import type { Navigate } from "./BoardMenu";
import { Cursors } from "./Cursors";
import { Dock } from "./Dock";
import { HelpDialog } from "./HelpDialog";
import { FollowFrame } from "./People";
import { SelectionBar } from "./SelectionBar";
import { ShareDialog } from "./ShareDialog";
import { TextEditor } from "./TextEditor";
import { TopBar } from "./TopBar";
import { useBoard, useTouchOnly } from "./hooks";

interface Props {
  link: BoardLink;
  sample: boolean;
  /** Something to say once the board is open. */
  notice: string;
  navigate: Navigate;
}

/** Give it a `key`: one instance stays with one board. */
export function BoardPage({ link, sample, notice, navigate }: Props) {
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    const opened = openSession(link);
    if (sample && opened.canEdit) {
      fillWithSample(opened.board);
      opened.board.undoManager.clear(); // the first Ctrl+Z should not wipe the board
      history.replaceState(null, "", linkPath(link)); // a reload must not add the sample again
    }
    if (notice) opened.ui.notify(notice);
    if (import.meta.env.MODE === "e2e" || import.meta.env.DEV) Object.assign(window, { phan: opened });
    setSession(opened);
    return () => opened.destroy();
  }, []);

  return session && <Workspace session={session} navigate={navigate} />;
}

function Workspace({ session, navigate }: { session: Session; navigate: Navigate }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [dialog, setDialog] = useState<"help" | "share" | null>(null);
  const empty = useBoard(session.board, (board) => board.all().length === 0);
  const notice = useUi(session.ui, (state) => state.notice);
  const twice = useTouchOnly() ? "Double-tap" : "Double-click";
  useRemembering(session);

  useEffect(() => {
    const created = new Stage(canvas.current!, session);
    const detach = attachShortcuts(session, created, () => setDialog("help"));
    setStage(created);
    return () => {
      detach();
      created.destroy();
    };
  }, [session]);

  return (
    <main className="workspace">
      <canvas ref={canvas} className="stage" aria-label="Whiteboard" />
      {stage && (
        <>
          {empty && (
            <p className="empty-hint">
              {session.canEdit ? `Pick a chalk and draw. ${twice} anywhere to write.` : "Nothing has been drawn here yet."}
            </p>
          )}
          <Cursors stage={stage} awareness={session.awareness} />
          <TextEditor stage={stage} session={session} />
          <FollowFrame session={session} stage={stage} />
          <SelectionBar session={session} stage={stage} />
          <TopBar
            session={session}
            stage={stage}
            navigate={navigate}
            onShare={() => setDialog("share")}
            onHelp={() => setDialog("help")}
          />
          <Dock session={session} stage={stage} navigate={navigate} />
        </>
      )}
      <div className="toast-area" aria-live="polite">
        {notice && <div className="toast">{notice}</div>}
      </div>
      <ShareDialog link={session.link} open={dialog === "share"} onClose={() => setDialog(null)} />
      <HelpDialog open={dialog === "help"} onClose={() => setDialog(null)} />
    </main>
  );
}

/** Keeps the browser tab and the list on the home page up to date. */
function useRemembering({ board, sync, link, canEdit }: Session) {
  const title = useBoard(board, (each) => each.title);
  const { status, saved } = useSyncExternalStore(sync.subscribe, sync.getState);

  useEffect(() => {
    document.title = `${title || "Untitled board"} · Phấn`;
    const remember = () => rememberBoard(linkPath(link), title, canEdit && !sync.getState().saved);
    remember();
    document.addEventListener("visibilitychange", remember);
    addEventListener("pagehide", remember);
    return () => {
      remember();
      document.removeEventListener("visibilitychange", remember);
      removeEventListener("pagehide", remember);
    };
  }, [title, link, sync, canEdit]);

  const unsent = canEdit && !saved && status !== "online"; // while online it takes a moment, not worth a blinking icon
  useEffect(() => {
    showTabIcon(unsent);
    return () => showTabIcon(false);
  }, [unsent]);
}
