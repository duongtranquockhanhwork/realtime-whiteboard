import { useSyncExternalStore } from "react";
import { paletteFor } from "./stage/palette";

type Theme = "light" | "dark";
const KEY = "phan.theme";
const system = matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();
let animation: ReturnType<typeof setTimeout> | undefined;

export const isDark = () => document.documentElement.dataset.theme === "dark";

function apply() {
  const stored = localStorage.getItem(KEY);
  const dark = stored ? stored === "dark" : system.matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  // Phones paint the bar around the page in this colour.
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = paletteFor(dark).board;
  listeners.forEach((listener) => listener());
}
apply(); // on import, before the first render, so the page never flashes in the wrong colours
system.addEventListener("change", apply);

export function setTheme(theme: Theme) {
  localStorage.setItem(KEY, theme);
  const root = document.documentElement;
  root.classList.add("theme-anim");
  clearTimeout(animation);
  animation = setTimeout(() => root.classList.remove("theme-anim"), 700);
  apply();
}

export function onThemeChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useDark = () => useSyncExternalStore(onThemeChange, isDark);
