/** What buttons, menus and keys do. */
import { writeBoardFile } from "../board/boardFile";
import { byOrder } from "../board/board";
import { boundsOf, grow, unionOf } from "../board/geometry";
import {
  hasFill, type BoardElement, type Color, type ElementPatch, type ElementType, type Fill, type Point, type Rect, type Size,
} from "../board/types";
import { MAX_BOARD_BYTES } from "../shared/protocol";
import { createBoard } from "./boards";
import { crumpleToTrash } from "./effects/crumple";
import { chooseFiles, download } from "./files";
import { packPicture, type Picture } from "./images";
import type { Session } from "./session";
import { decodeAll } from "./stage/bitmaps";
import { renderToCanvas } from "./stage/draw";
import { TEXT_SIZES } from "./stage/gestures";
import { paletteFor } from "./stage/palette";
import type { Stage } from "./stage/stage";
import { isDark } from "./theme";

// --- style -----------------------------------------------------------------------------------------------------------
// Each of these changes the selection where it means something, and sets up what is drawn next.

export const hasColor = (type: ElementType) => type !== "image";
/** For text, the three line widths are three font sizes. */
export const hasSize = (type: ElementType) => type !== "image" && type !== "sticky";

function restyle({ board, ui }: Session, matters: (type: ElementType) => boolean, patch: (el: BoardElement) => ElementPatch) {
  const ids = board.getMany(ui.get().selection).filter((el) => matters(el.type)).map((el) => el.id);
  if (ids.length === 0) return;
  board.checkpoint();
  board.updateMany(ids, patch);
}

export function pickColor(session: Session, color: Color) {
  const { board, ui } = session;
  const { tool, selection } = ui.get();
  const [first] = board.getMany(selection);
  ui.set((first?.type ?? tool) === "sticky" ? { noteColor: color } : { color });
  restyle(session, hasColor, () => ({ color }));
  // Somebody who picks up a piece of chalk wants to draw.
  if (!first && (tool === "select" || tool === "hand" || tool === "eraser")) ui.set({ tool: "pen" });
}

export function pickSize(session: Session, size: Size) {
  session.ui.set({ size });
  restyle(session, hasSize, (el) => (el.type === "text" ? { fontSize: TEXT_SIZES[size] } : { size }));
}

export function pickFill(session: Session, fill: Fill) {
  session.ui.set({ fill });
  restyle(session, hasFill, () => ({ fill }));
}

// --- elements --------------------------------------------------------------------------------------------------------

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

function crumple(selected: BoardElement[], area: Rect, stage: Stage, paper?: string) {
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

/** Puts image files on the board, side by side, with the middle of the first one at `at`. */
export async function addPictures({ board, ui }: Session, files: readonly File[], at: Point) {
  const pictures: Picture[] = [];
  for (const file of files) {
    const picture = await packPicture(file);
    if (picture) pictures.push(picture);
  }
  if (pictures.length < files.length) ui.notify(files.length === 1 ? "That file is not a picture" : "Some files are not pictures");
  if (pictures.length === 0) return;

  const bytesOf = (images: { image: Uint8Array | null }[]) => images.reduce((sum, { image }) => sum + (image?.length ?? 0), 0);
  if (bytesOf([...board.all(), ...pictures]) > 0.8 * MAX_BOARD_BYTES) return ui.notify("This board has no room for more pictures");

  let left: number | undefined;
  board.checkpoint();
  const added = board.addAll(pictures.map(({ image, w, h }) => {
    const scale = Math.min(1, 480 / Math.max(w, h));
    const size = { w: w * scale, h: h * scale };
    left ??= at.x - size.w / 2;
    const x = left;
    left += size.w + 24;
    return { type: "image", x, y: at.y - size.h / 2, ...size, image };
  }));
  ui.set({ tool: "select", selection: added });
}

export const choosePictures = (session: Session, stage: Stage) =>
  chooseFiles("image/*", true, (files) => void addPictures(session, files, stage.dropPoint));

// --- the whole board -------------------------------------------------------------------------------------------------

/** The selection if there is one, otherwise everything, painted as it looks now. */
async function paintPng({ board, ui }: Session): Promise<Blob | null> {
  const chosen = board.getMany(ui.get().selection);
  const elements = chosen.length > 0 ? chosen.sort(byOrder) : board.all();
  const area = unionOf(elements.map(boundsOf));
  if (!area) return null;
  await decodeAll(elements);
  const canvas = renderToCanvas(elements, area, paletteFor(isDark()), 32, true);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

const fileName = ({ board, link }: Session) =>
  board.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || `board-${link.roomId.slice(0, 6)}`;

const NOTHING = "There is nothing on the board yet";

export async function savePng(session: Session) {
  const picture = await paintPng(session);
  if (picture) download(picture, `${fileName(session)}.png`);
  else session.ui.notify(NOTHING);
}

/** Browsers offer this only on https and localhost. */
export const canCopyPictures = () => typeof ClipboardItem !== "undefined" && navigator.clipboard !== undefined;

export async function copyPng(session: Session) {
  const { board, ui } = session;
  if (board.all().length === 0) return ui.notify(NOTHING);
  try {
    // The unfinished picture is passed on as a promise: Safari allows no waiting between the click and this call.
    const picture = paintPng(session).then((blob) => blob ?? Promise.reject(new Error("Could not paint the board")));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": picture })]);
    ui.notify("Picture copied");
  } catch {
    ui.notify("The browser did not allow copying");
  }
}

export function saveFile(session: Session) {
  const { board, ui } = session;
  if (board.all().length === 0) return ui.notify(NOTHING);
  const file = writeBoardFile({ title: board.title, elements: [...board.all()] });
  download(new Blob([file], { type: "application/json" }), `${fileName(session)}.phan.json`);
}

/** A new board with the same content and its own links. Returns its key. */
export const copyBoard = ({ board }: Session) =>
  createBoard({ title: board.title && `${board.title.slice(0, 73)} (copy)`, elements: [...board.all()] });

/** Returns false where even the old way of copying does not work. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Pages opened over plain http, for example at an address in the local network, have no clipboard API.
    const field = document.createElement("textarea");
    field.value = text;
    (document.querySelector("dialog[open]") ?? document.body).append(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    return copied;
  }
}
