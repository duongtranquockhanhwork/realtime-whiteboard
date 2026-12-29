import { CircleHelp, Cloud, CloudOff, ImageDown, Link2, LoaderCircle, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { exportPng } from "../actions";
import { ThemeSwitch } from "../effects/ThemeSwitch";
import { loadProfile, PEER_COLORS, readPeers, saveProfile, type Profile } from "../profile";
import type { Session } from "../session";
import type { Stage } from "../stage/stage";
import { IconButton } from "./IconButton";
import { useBoard, usePeople } from "./hooks";
import { Logo } from "./Logo";

export function TopBar({ session, stage, onHelp }: { session: Session; stage: Stage; onHelp: () => void }) {
  const { board } = session;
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
          value={title}
          onChange={(event) => board.setTitle(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
        <SyncBadge session={session} />
      </div>
      <div className="panel">
        <People session={session} stage={stage} />
        <ShareButton />
        <IconButton label="Save as PNG" onClick={() => exportPng(session)}>
          <ImageDown size={19} />
        </IconButton>
        <IconButton label="Shortcuts" shortcut="?" onClick={onHelp}>
          <CircleHelp size={19} />
        </IconButton>
        <ThemeSwitch />
      </div>
    </header>
  );
}

function SyncBadge({ session: { sync } }: { session: Session }) {
  const { status, saved } = useSyncExternalStore(sync.subscribe, sync.getState);
  const [Icon, text, detail] =
    status === "rejected"
      ? ([TriangleAlert, "Not syncing", "The server refused this board, probably because it is full. Changes stay on this device."] as const)
      : status === "connecting"
        ? ([LoaderCircle, "Connecting", "Changes are kept on this device meanwhile."] as const)
        : status === "offline"
          ? ([CloudOff, "Offline", "Keep drawing. Changes are kept on this device and merged when you are back."] as const)
          : saved
            ? ([Cloud, "Saved", "Everything is stored on the server."] as const)
            : ([LoaderCircle, "Saving", "Waiting for the server to confirm."] as const);
  return (
    <span className={`sync-badge is-${status}`} role="status" title={detail}>
      <Icon size={16} />
      <span>{text}</span>
    </span>
  );
}

function ShareButton() {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      prompt("Copy this link to share the board:", location.href); // no clipboard access without https
    }
  };
  return (
    <button type="button" className="primary-button" onClick={share} title="Anyone with the link can draw here">
      <Link2 size={17} />
      <span>{copied ? "Link copied" : "Share"}</span>
    </button>
  );
}

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((word) => [...word][0]?.toUpperCase() ?? "").join("");

function People({ session: { awareness }, stage }: { session: Session; stage: Stage }) {
  const people = usePeople(awareness);
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const [open, setOpen] = useState(false);
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => !area.current?.contains(event.target as Node) && setOpen(false);
    addEventListener("pointerdown", close);
    return () => removeEventListener("pointerdown", close);
  }, [open]);

  const change = (next: Profile) => {
    setProfile(next);
    const named = { ...next, name: next.name.trim() || "Guest" };
    saveProfile(named);
    awareness.setLocalStateField("profile", named);
  };
  const goTo = (clientId: number) => {
    const cursor = readPeers(awareness).find((peer) => peer.clientId === clientId)?.cursor;
    if (cursor) stage.lookAt(cursor);
  };

  return (
    <div className="people" ref={area}>
      {people.slice(0, 4).map(({ clientId, name, color }) => (
        <button key={clientId} type="button" className="avatar" style={{ background: color }} title={`Go to ${name}`} aria-label={`Go to ${name}`} onClick={() => goTo(clientId)}>
          {initials(name)}
        </button>
      ))}
      {people.length > 4 && <span className="avatar more">+{people.length - 4}</span>}
      <button
        type="button"
        className="avatar is-me"
        style={{ background: PEER_COLORS[profile.color] }}
        aria-label="Your name and colour"
        title="Your name and colour"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {initials(profile.name)}
      </button>
      {open && (
        <div className="panel profile-card">
          <label>
            Your name
            <input autoFocus value={profile.name} maxLength={24} onChange={(event) => change({ ...profile, name: event.target.value })} />
          </label>
          <div className="profile-colors" role="group" aria-label="Your colour">
            {PEER_COLORS.map((color, i) => (
              <button key={color} type="button" aria-label={`Colour ${i + 1}`} aria-pressed={profile.color === i} style={{ background: color }} onClick={() => change({ ...profile, color: i })} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
