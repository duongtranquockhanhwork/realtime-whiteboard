import { boundsOf, grow, unionOf } from "../board/geometry";
import { crumpleToTrash } from "./effects/crumple";
import type { Session } from "./session";
import { renderToCanvas } from "./stage/draw";
import { paletteFor } from "./stage/palette";
import type { Stage } from "./stage/stage";
import { isDark } from "./theme";

export function duplicateSelection({ board, ui }: Session) {
  const selected = board.getMany(ui.get().selection);
  if (selected.length === 0) return;
  board.checkpoint();
  ui.set({ selection: board.duplicate(selected, 24, 24) });
}

/** The change is made at once. The paper ball is only a picture of what was there. */
export function deleteSelection({ board, ui }: Session, stage: Stage) {
  const { selection } = ui.get();
  const selected = board.getMany(selection);
  const area = unionOf(selected.map(boundsOf));
  if (!area) return;
  const [only] = selected;
  const isNote = selected.length === 1 && only?.type === "sticky";
  crumple(selected, isNote ? area : grow(area, 8), stage, isNote ? paletteFor(isDark()).paper[only.color] : undefined);
  board.checkpoint();
  board.remove(selection);
  ui.set({ selection: [], editing: null });
}

function crumple(selected: Parameters<typeof renderToCanvas>[0], area: Parameters<typeof renderToCanvas>[1], stage: Stage, paper?: string) {
  const { zoom } = stage.view;
  const { x, y } = stage.toScreen(area);
  const [w, h] = [area.w * zoom, area.h * zoom];
  const onScreen = x < innerWidth && y < innerHeight && x + w > 0 && y + h > 0;
  if (!onScreen || Math.min(w, h) < 20 || Math.max(w, h) > 3000) return;

  const palette = paletteFor(isDark());
  const sheet = document.createElement("div");
  Object.assign(sheet.style, {
    position: "fixed", left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, background: paper ?? palette.board,
  });
  document.body.append(sheet);
  const picture = renderToCanvas(selected, area, palette, 0, false);
  Object.assign(picture.style, { width: `${w}px`, height: `${h}px`, display: "block" });
  void crumpleToTrash(sheet, picture).finally(() => sheet.remove());
}

export function exportPng({ board, ui, roomId }: Session) {
  const chosen = board.getMany(ui.get().selection);
  const elements = chosen.length > 0 ? [...chosen].sort((a, b) => (a.z < b.z ? -1 : 1)) : board.all();
  const area = unionOf(elements.map(boundsOf));
  if (!area) return;
  renderToCanvas(elements, area, paletteFor(isDark()), 32, true).toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${board.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || `board-${roomId.slice(0, 6)}`}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }, "image/png");
}
