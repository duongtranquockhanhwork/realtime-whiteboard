import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/patrick-hand/400.css";
import "./theme";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(<App />);

// Browsers allow this only on https and localhost. Elsewhere the app works too, but cannot be opened offline.
if (import.meta.env.PROD) navigator.serviceWorker?.register("/sw.js").catch(console.warn);
