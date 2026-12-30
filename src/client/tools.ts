import {
  ArrowUpRight, Circle, Diamond, Eraser, Hand, Minus, MousePointer2, PenLine, Square, StickyNote, Type,
} from "lucide-react";
import type { Tool } from "./store";

export interface ToolInfo {
  tool: Tool;
  label: string;
  key: string;
  Icon: typeof Hand;
}

const BASIC: ToolInfo[] = [
  { tool: "select", label: "Select", key: "V", Icon: MousePointer2 },
  { tool: "hand", label: "Move around", key: "H", Icon: Hand },
  { tool: "pen", label: "Pen", key: "P", Icon: PenLine },
  { tool: "eraser", label: "Eraser", key: "E", Icon: Eraser },
  { tool: "sticky", label: "Sticky note", key: "N", Icon: StickyNote },
  { tool: "text", label: "Text", key: "T", Icon: Type },
];

/** Share one button on small screens. */
const SHAPES: ToolInfo[] = [
  { tool: "rect", label: "Rectangle", key: "R", Icon: Square },
  { tool: "ellipse", label: "Ellipse", key: "O", Icon: Circle },
  { tool: "diamond", label: "Diamond", key: "D", Icon: Diamond },
  { tool: "arrow", label: "Arrow", key: "A", Icon: ArrowUpRight },
  { tool: "line", label: "Line", key: "L", Icon: Minus },
];

export { BASIC as BASIC_TOOLS, SHAPES as SHAPE_TOOLS };
export const TOOLS = [...BASIC, ...SHAPES];
