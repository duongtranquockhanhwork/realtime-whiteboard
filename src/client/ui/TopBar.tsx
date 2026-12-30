import { Link2 } from "lucide-react";
import { ThemeSwitch } from "../effects/ThemeSwitch";
import type { Session } from "../session";
import type { Stage } from "../stage/stage";
import { BoardMenu, type Navigate } from "./BoardMenu";
import { useBoard } from "./hooks";
import { Logo } from "./Logo";
import { People } from "./People";
import { SyncBadge } from "./SyncBadge";

interface Props {
  session: Session;
  stage: Stage;
  navigate: Navigate;
  onShare: () => void;
  onHelp: () => void;
}

export function TopBar({ session, stage, navigate, onShare, onHelp }: Props) {
  const { board, canEdit } = session;
  const title = useBoard(board, (each) => each.title);
  return (
    <header className="topbar">
      <div className="panel">
        <a href="/" className="home-link" aria-label="All boards" title="All boards">
          <Logo />
        </a>
        <input
          className="title-input"
          aria-label="Board title"
          placeholder="Untitled board"
          maxLength={80}
          readOnly={!canEdit}
          value={title}
          onChange={(event) => board.setTitle(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
        <SyncBadge session={session} />
      </div>
      <div className="panel">
        <People session={session} stage={stage} />
        <button type="button" className="primary-button share-button" aria-label="Share" onClick={onShare}>
          <Link2 size={17} />
          <span>Share</span>
        </button>
        <BoardMenu session={session} navigate={navigate} onHelp={onHelp} />
        <ThemeSwitch />
      </div>
    </header>
  );
}
