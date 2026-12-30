import { expect, test as base, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
import type { BoardElement } from "../../src/board/types";
import type { Session } from "../../src/client/session";
import { createKey } from "../../src/shared/roomId";

/** Set only in builds made with `--mode e2e`. A canvas has no DOM to look at, so tests read the board itself. */
declare global {
  interface Window {
    phan: Session;
  }
}

type Place = readonly [number, number];

/** One person: an own browser profile, so storage and network are separate from everybody else's. */
export class Person {
  constructor(
    readonly page: Page,
    readonly context: BrowserContext,
  ) {}

  get status() {
    return this.page.getByRole("status");
  }
  get textField() {
    return this.page.getByRole("textbox", { name: "Text", exact: true });
  }
  isSaved = () => expect(this.status).toHaveText("Saved");
  /** The browser writes to its own storage a moment after each change. */
  isStored = () => this.page.waitForTimeout(300);

  elements = (): Promise<BoardElement[]> => this.page.evaluate(() => window.phan.board.all() as BoardElement[]);
  count = async () => (await this.elements()).length;
  texts = async () => (await this.elements()).map((el) => el.text).sort();
  zoom = () => this.page.evaluate(() => window.phan.ui.get().zoom);

  click = (name: string) => this.page.getByRole("button", { name, exact: true }).click();
  tool = (name: string) => this.page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("button", { name, exact: true }).click();

  drag = async (...points: Place[]) => {
    const [first, ...rest] = points;
    await this.page.mouse.move(...first!);
    await this.page.mouse.down();
    for (const point of rest) await this.page.mouse.move(...point, { steps: 6 });
    await this.page.mouse.up();
  };

  note = async (x: number, y: number, text: string) => {
    await this.tool("Sticky note");
    await this.page.mouse.click(x, y);
    await expect(this.textField).toBeFocused();
    await this.page.keyboard.type(text);
    await this.page.keyboard.press("Escape");
  };

  /** Colour of one canvas pixel, to check that something was really painted. */
  pixel = (x: number, y: number) =>
    this.page.evaluate(([px, py]) => {
      const canvas = document.querySelector<HTMLCanvasElement>("canvas.stage")!;
      return [...canvas.getContext("2d")!.getImageData(px! * devicePixelRatio, py! * devicePixelRatio, 1, 1).data].join();
    }, [x, y]);
}

/**
 * What the page tried to load against its own rules. Not counted: with tracing on, Playwright reads every picture once
 * more by its blob: address, which the rules allow for pictures only.
 */
const isViolation = (text: string) => /Content Security Policy/.test(text) && !text.startsWith("Connecting to 'blob:");

interface JoinOptions extends BrowserContextOptions {
  name?: string;
  /** Comes back in the browser of somebody who was here before. */
  context?: BrowserContext;
}

interface Fixtures {
  /** Opens a board, or a page at any other path, as one more person. */
  join: (path?: string, options?: JoinOptions) => Promise<Person>;
}

export const newBoard = () => `/b/${createKey()}`;

export const test = base.extend<Fixtures>({
  join: async ({ browser }, use) => {
    const problems: string[] = [];
    await use(async (path = newBoard(), { name = "Tester", context: known, ...options } = {}) => {
      const context = known ?? (await browser.newContext(options));
      await context.addInitScript((value) => localStorage.setItem("phan.profile", JSON.stringify({ name: value, color: 0 })), name);
      const page = await context.newPage();
      page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
      page.on("console", (message) => isViolation(message.text()) && problems.push(message.text()));
      await page.goto(path);
      const person = new Person(page, context);
      if (path.includes("/b/")) await person.isSaved();
      if (path.includes("/v/")) await expect(person.status).toHaveText("Live");
      return person;
    });
    expect(problems, "errors in the pages of this test").toEqual([]);
  },
});

export { expect };
