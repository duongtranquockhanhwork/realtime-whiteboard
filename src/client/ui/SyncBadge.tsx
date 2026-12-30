import { Cloud, CloudOff, LoaderCircle, TriangleAlert } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import type { Session } from "../session";

const BLIP_MS = 1500;

export function SyncBadge({ session: { sync, ui, canEdit } }: { session: Session }) {
  const { status, saved } = useSyncExternalStore(sync.subscribe, sync.getState);
  const [Icon, text, detail] =
    status === "rejected"
      ? ([TriangleAlert, "Not syncing", "The server refused this board, probably because it is full. Your changes stay on this device."] as const)
      : status === "connecting"
        ? ([LoaderCircle, "Connecting", "Looking for the server."] as const)
        : status === "offline"
          ? ([CloudOff, "Offline", canEdit ? "You are offline. Keep drawing: your changes are kept here and sent later." : "You are offline. New changes will appear when you are back."] as const)
          : !canEdit
            ? ([Cloud, "Live", "You see every change as it happens."] as const)
            : saved
              ? ([Cloud, "Saved", "Everything is stored on the server."] as const)
              : ([LoaderCircle, "Saving", "Waiting for the server to confirm."] as const);

  // Say it once when the connection is really gone, and once when it is back. Short interruptions pass without a word.
  useEffect(() => {
    let away = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = sync.subscribe(() => {
      const now = sync.getState();
      if (now.status === "rejected") return ui.notify("The server refused this board. Your changes stay on this device.");
      if (now.status !== "online") {
        timer ??= setTimeout(() => {
          away = true;
          ui.notify(canEdit ? "You are offline. Keep drawing, nothing gets lost." : "You are offline.");
        }, BLIP_MS);
      } else if (now.saved) {
        clearTimeout(timer);
        timer = undefined;
        if (away) ui.notify(canEdit ? "Back online. Your changes are with the others." : "Back online.");
        away = false;
      }
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [sync, ui, canEdit]);

  return (
    <span role="status" className={`sync-badge is-${status}`}>
      <button type="button" title={detail} onClick={() => ui.notify(detail)}>
        <Icon size={16} />
        <span>{text}</span>
      </button>
    </span>
  );
}
