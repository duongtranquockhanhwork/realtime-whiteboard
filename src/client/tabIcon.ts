import { LIGHT } from "./stage/palette";

/** A piece of chalk on a blackboard, with a dot while something here has not reached the server. */
export function showTabIcon(unsent: boolean) {
  const dot = `<circle cx="25" cy="25" r="6" fill="${LIGHT.ink.red}" stroke="#fff" stroke-width="2"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="7" fill="${LIGHT.accent}"/>
    <path d="M6 24c3.5-3 6 1 9.5-1S21 20 26 22.5" fill="none" stroke="#f2cf63" stroke-width="2.5" stroke-linecap="round"/>
    <rect x="13.5" y="4" width="6" height="15" rx="2" transform="rotate(32 16.5 11.5)" fill="#fff"/>
    ${unsent ? dot : ""}
  </svg>`;
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link) link.href = `data:image/svg+xml,${encodeURIComponent(svg.replace(/\n\s*/g, ""))}`;
}
