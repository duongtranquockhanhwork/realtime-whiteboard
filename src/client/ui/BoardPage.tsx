import { useEffect, useRef, useState } from "react";
import { fillWithSample } from "../../board/sample";
import { rememberBoard } from "../recentBoards";
import { openSession, type Session } from "../session";
import { attachShortcuts } from "../shortcuts";
import { Stage } from "../stage/stage";
import { Cursors } from "./Cursors";
import { HelpDialog } from "./HelpDialog";
import { SelectionBar } from "./SelectionBar";
import { TextEditor } from "./TextEditor";
import { TopBar } from "./TopBar";
import { Tray } from "./Tray";
import { ViewControls } from "./ViewControls";
import { useBoard } from "./hooks";

export function BoardPage({ roomId, sample }: { roomId: string; sample: boolean }) {
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    const opened = openSession(roomId);
    if (sample) {
      fillWithSample(opened.board);
      opened.board.undoManager.clear(); // the first Ctrl+Z should not wipe the board
      history.replaceState(null, "", `/b/${roomId}`); // a reload must not add the sample again
    }
    if (import.meta.env.MODE === "e2e" || import.meta.env.DEV) Object.assign(window, { phan: opened });
    setSession(opened);
    return () => {
      opened.destroy();
      setSession(null);
    };
    // `sample` describes how the page was opened and is dropped from the URL above
  }, [roomId]);

  return session && <Workspace key={roomId} session={session} />;
}

function Workspace({ session }: { session: Session }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const title = useBoard(session.board, (board) => board.title);
  const empty = useBoard(session.board, (board) => board.all().length === 0);

  useEffect(() => {
    const created = new Stage(canvas.current!, session);
    const detach = attachShortcuts(session, created, () => setHelpOpen(true));
    setStage(created);
    return () => {
      detach();
      created.destroy();
    };
  }, [session]);

  useEffect(() => {
    document.title = `${title || "Untitled board"} · Phấn`;
    rememberBoard(session.roomId, title);
  }, [session, title]);

  return (
    <main className="workspace">
      <canvas ref={canvas} className="stage" aria-label="Whiteboard" />
      {stage && (
        <>
          {empty && <p className="empty-hint">Pick a chalk and draw. Double-click anywhere to write.</p>}
          <Cursors stage={stage} awareness={session.awareness} />
          <TextEditor stage={stage} session={session} />
          <SelectionBar session={session} stage={stage} />
          <TopBar session={session} stage={stage} onHelp={() => setHelpOpen(true)} />
          <ViewControls session={session} stage={stage} />
          <Tray session={session} />
        </>
      )}
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}
