import { useEffect, useState } from "react";
import { isRoomId } from "../shared/roomId";
import { BoardPage } from "./ui/BoardPage";
import { HomePage } from "./ui/HomePage";

export function App() {
  const [url, setUrl] = useState(location.pathname + location.search);
  useEffect(() => {
    const sync = () => setUrl(location.pathname + location.search);
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, []);

  const { pathname, searchParams } = new URL(url, location.origin);
  const roomId = /^\/b\/([^/]+)$/.exec(pathname)?.[1];
  if (roomId && isRoomId(roomId)) return <BoardPage roomId={roomId} sample={searchParams.has("sample")} />;
  return (
    <HomePage
      navigate={(path) => {
        history.pushState(null, "", path);
        setUrl(path);
      }}
    />
  );
}
