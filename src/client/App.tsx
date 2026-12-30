import { useEffect, useState } from "react";
import { linkPath, readLink } from "./links";
import { BoardPage } from "./ui/BoardPage";
import { HomePage } from "./ui/HomePage";

const here = () => ({ url: location.pathname + location.search, notice: "" });

export function App() {
  const [{ url, notice }, setPage] = useState(here);
  useEffect(() => {
    const sync = () => setPage(here());
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, []);

  /** Goes to another page of the app and, if there is something to say, says it there. */
  const navigate = (path: string, message = "") => {
    history.pushState(null, "", path);
    setPage({ url: path, notice: message });
  };

  const { pathname, searchParams } = new URL(url, location.origin);
  const link = readLink(pathname);
  if (!link) return <HomePage navigate={navigate} brokenLink={pathname !== "/"} />;
  return <BoardPage key={linkPath(link)} link={link} sample={searchParams.has("sample")} notice={notice} navigate={navigate} />;
}
