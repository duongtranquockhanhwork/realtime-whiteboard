import type { Color } from "../../board/types";

export interface Palette {
  board: string;
  dot: string;
  accent: string;
  ink: Record<Color, string>;
  paper: Record<Color, string>;
  paperInk: string;
}

/** Marker colours on a whiteboard. */
export const LIGHT: Palette = {
  board: "#fbfcfb",
  dot: "#d3dbd7",
  accent: "#1f6f54",
  ink: { ink: "#22302b", red: "#cf3b36", amber: "#b96f00", green: "#2a8554", blue: "#2468c4", violet: "#7a4cc2" },
  paper: { ink: "#e6ebe8", red: "#ffd0cb", amber: "#ffe588", green: "#c8efcf", blue: "#cbe2ff", violet: "#e3d5ff" },
  paperInk: "#22302b",
};

/** Chalk colours on a blackboard. */
export const DARK: Palette = {
  board: "#1c2723",
  dot: "#364640",
  accent: "#f2cf63",
  ink: { ink: "#f0f2ea", red: "#ff8f85", amber: "#f5cd62", green: "#8ed6a5", blue: "#8fc0ff", violet: "#cdadff" },
  paper: { ink: "#c9d1cc", red: "#efb0aa", amber: "#ecd07a", green: "#a9d8b3", blue: "#a9c9ee", violet: "#cab6ec" },
  paperInk: "#1c2723",
};

export const paletteFor = (dark: boolean) => (dark ? DARK : LIGHT);
