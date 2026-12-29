export interface RecentBoard {
  id: string;
  title: string;
  openedAt: number;
}

const KEY = "phan.recent";

export function recentBoards(): RecentBoard[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

const save = (boards: RecentBoard[]) => localStorage.setItem(KEY, JSON.stringify(boards.slice(0, 6)));

export const forgetBoard = (id: string) => save(recentBoards().filter((board) => board.id !== id));

export function rememberBoard(id: string, title: string) {
  save([{ id, title, openedAt: Date.now() }, ...recentBoards().filter((board) => board.id !== id)]);
}
