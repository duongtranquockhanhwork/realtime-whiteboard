import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import type { BoardElement } from "../../src/board/types";
import type { Session } from "../../src/client/session";
import { createRoomId } from "../../src/shared/roomId";

/** Set only in builds made with `--mode e2e`. A canvas has no DOM to look at, so tests read the board itself. */
declare global {
  interface Window {
    phan: Session;
  }
}

/** One person: an own browser profile, so storage and network are separate from everybody else's. */
class Person {
  private constructor(
    readonly page: Page,
    readonly context: BrowserContext,
  ) {}

  static async join(browser: Browser, room: string, name = "Tester", existing?: BrowserContext) {
    const context = existing ?? (await browser.newContext());
    await context.addInitScript((value) => localStorage.setItem("phan.profile", JSON.stringify({ name: value, color: 0 })), name);
    const page = await context.newPage();
    page.on("pageerror", (error) => expect(error, "uncaught error in the page").toBeUndefined());
    await page.goto(`/b/${room}`);
    const person = new Person(page, context);
    await person.isSaved();
    return person;
  }

  isSaved = () => expect(this.status).toHaveText("Saved");
  get status() {
    return this.page.getByRole("status");
  }
  elements = (): Promise<BoardElement[]> => this.page.evaluate(() => window.phan.board.all() as BoardElement[]);
  count = async () => (await this.elements()).length;
  texts = async () => (await this.elements()).map((el) => el.text).sort();
  tool = (name: string) => this.page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("button", { name, exact: true }).click();

  async drag(...points: [number, number][]) {
    const [first, ...rest] = points;
    await this.page.mouse.move(...first!);
    await this.page.mouse.down();
    for (const point of rest) await this.page.mouse.move(...point, { steps: 6 });
    await this.page.mouse.up();
  }

  async note(x: number, y: number, text: string) {
    await this.tool("Sticky note");
    await this.page.mouse.click(x, y);
    await expect(this.page.getByRole("textbox", { name: "Text", exact: true })).toBeFocused();
    await this.page.keyboard.type(text);
    await this.page.keyboard.press("Escape");
  }

  /** Colour of one canvas pixel, to check that something was really painted. */
  pixel = (x: number, y: number) =>
    this.page.evaluate(([px, py]) => {
      const canvas = document.querySelector<HTMLCanvasElement>("canvas.stage")!;
      return [...canvas.getContext("2d")!.getImageData(px! * devicePixelRatio, py! * devicePixelRatio, 1, 1).data].join();
    }, [x, y]);
}

test("two people see each other draw, write and move", async ({ browser }) => {
  const room = createRoomId();
  const [an, binh] = [await Person.join(browser, room, "An"), await Person.join(browser, room, "Binh")];
  const blank = await binh.pixel(400, 300);

  await an.tool("Pen");
  await an.page.mouse.move(300, 300);
  await an.page.mouse.down();
  await an.page.mouse.move(400, 300, { steps: 10 });
  // The stroke is not finished yet, and Binh can already see it.
  await expect.poll(async () => (await binh.elements())[0]?.points.length ?? 0).toBeGreaterThan(8);
  await an.page.mouse.move(500, 300, { steps: 10 });
  await an.page.mouse.up();
  await expect.poll(() => binh.pixel(400, 300)).not.toBe(blank);

  await binh.note(700, 500, "Xin chào từ Bình");
  await expect.poll(an.texts).toEqual(["", "Xin chào từ Bình"]);

  const cursor = binh.page.locator(".cursor", { hasText: "An" });
  await an.page.mouse.move(640, 200);
  await expect.poll(async () => Math.round((await cursor.boundingBox())!.x)).toBe(640);
  await an.page.close();
  await expect(cursor).toHaveCount(0);
});

test("work done offline on both sides is merged when the network returns", async ({ browser }) => {
  const room = createRoomId();
  const [an, binh] = [await Person.join(browser, room), await Person.join(browser, room)];
  await an.note(300, 300, "before");
  await expect.poll(binh.count).toBe(1);

  await an.context.setOffline(true);
  await binh.context.setOffline(true);
  await expect(an.status).toHaveText("Offline");
  await expect(binh.status).toHaveText("Offline");
  await an.note(600, 300, "from An");
  await binh.note(900, 300, "from Binh");
  await binh.drag([300, 300], [300, 560]); // the shared note, moved while offline
  expect(await an.texts()).toEqual(["before", "from An"]);
  expect(await binh.texts()).toEqual(["before", "from Binh"]);

  await an.context.setOffline(false);
  await binh.context.setOffline(false);
  await an.isSaved();
  await binh.isSaved();
  await expect.poll(an.count).toBe(3);
  await expect.poll(binh.count).toBe(3);
  expect(await an.elements()).toEqual(await binh.elements());
  const moved = (await an.elements()).find((el) => el.text === "before")!;
  const still = (await an.elements()).find((el) => el.text === "from An")!;
  expect(moved.y).toBeGreaterThan(still.y + 200);
});

test("work done offline survives closing the tab", async ({ browser }) => {
  const room = createRoomId();
  const [an, binh] = [await Person.join(browser, room), await Person.join(browser, room)];
  await an.context.setOffline(true);
  await expect(an.status).toHaveText("Offline");
  await an.note(400, 300, "written on the train");
  await an.page.waitForTimeout(300); // let IndexedDB finish its write
  await an.page.close();
  expect(await binh.count()).toBe(0);

  await an.context.setOffline(false);
  await Person.join(browser, room, "An", an.context);
  await expect.poll(binh.texts).toEqual(["written on the train"]);
});

test("undo takes back my change and leaves theirs", async ({ browser }) => {
  const room = createRoomId();
  const [an, binh] = [await Person.join(browser, room), await Person.join(browser, room)];
  await an.tool("Rectangle");
  await an.drag([200, 200], [360, 320]);
  await expect.poll(binh.count).toBe(1);
  await binh.tool("Ellipse");
  await binh.drag([500, 200], [660, 320]);
  await expect.poll(an.count).toBe(2);

  await an.page.keyboard.press("Control+z");
  await expect.poll(async () => (await binh.elements()).map((el) => el.type)).toEqual(["ellipse"]);
  await an.page.keyboard.press("Control+Shift+z");
  await expect.poll(binh.count).toBe(2);
});

test("two people type in the same note at once", async ({ browser }) => {
  const room = createRoomId();
  const [an, binh] = [await Person.join(browser, room), await Person.join(browser, room)];
  await an.note(400, 300, "middle");
  await expect.poll(binh.texts).toEqual(["middle"]);
  for (const { page } of [an, binh]) await page.mouse.dblclick(400, 300);
  await an.page.keyboard.press("Home");
  await Promise.all([an.page.keyboard.type("start ", { delay: 15 }), binh.page.keyboard.type(" end", { delay: 20 })]);
  for (const person of [an, binh]) {
    await expect(person.page.getByRole("textbox", { name: "Text", exact: true })).toHaveValue("start middle end");
  }
});

test("shapes can be selected, moved, resized, restyled, copied and deleted", async ({ browser }) => {
  const { page, tool, drag, elements, count } = await joinAlone(browser);
  await tool("Rectangle");
  await drag([200, 200], [400, 300]);
  const [start] = await elements();
  expect(start).toMatchObject({ type: "rect", w: 200, h: 100 });

  await drag([300, 250], [350, 300]); // selected after drawing, so its empty middle can be dragged
  expect((await elements())[0]).toMatchObject({ x: start!.x + 50, y: start!.y + 50 });
  await drag([456, 356], [556, 406]); // bottom right handle
  expect((await elements())[0]).toMatchObject({ w: 300, h: 150 });
  await page.getByRole("button", { name: "Colour: red" }).click();
  await page.getByRole("button", { name: "Solid fill" }).click();
  expect((await elements())[0]).toMatchObject({ color: "red", fill: "solid" });

  await page.mouse.click(400, 330);
  await page.keyboard.press("Control+d");
  expect(await count()).toBe(2);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  expect(await count()).toBe(0);
  await page.keyboard.press("Control+z");
  expect(await count()).toBe(2);

  await page.keyboard.press("Escape");
  await tool("Eraser");
  await drag([150, 330], [700, 330]);
  expect(await count()).toBe(0);
});

test("Escape cancels a gesture, and an empty text leaves nothing behind", async ({ browser }) => {
  const { page, tool, count, elements } = await joinAlone(browser);
  await tool("Arrow");
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(500, 400, { steps: 5 });
  await expect.poll(count).toBe(1);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await count()).toBe(0);

  await page.keyboard.press("v");
  await page.mouse.dblclick(500, 500);
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toBeFocused();
  await page.mouse.click(900, 200);
  expect(await count()).toBe(0);

  await page.mouse.dblclick(500, 500);
  await page.keyboard.type("v is a letter here");
  await page.mouse.click(900, 200);
  expect((await elements()).map((el) => el.text)).toEqual(["v is a letter here"]);
});

test("the board can be saved as a PNG, and both themes paint", async ({ browser }) => {
  const person = await joinAlone(browser);
  const { page } = person;
  await person.note(500, 400, "Tiếng Việt");
  const light = await person.pixel(5, 400);
  await page.getByRole("switch", { name: "Dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => person.pixel(5, 400)).not.toBe(light);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save as PNG" }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  const file = await readFile(await download.path());
  expect(file.subarray(1, 4).toString()).toBe("PNG");
  expect(file.readUInt32BE(16)).toBe((164 + 2 * 32) * 2); // width: note and padding at 2x
});

test("the home page opens a new board, the sample, and remembers both", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open the sample" }).click();
  await expect(page).toHaveURL(/\/b\/[A-Za-z0-9]{16}$/);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const size = await page.evaluate(() => window.phan.board.all().length);
  expect(size).toBeGreaterThan(10);
  await page.reload();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect.poll(() => page.evaluate(() => window.phan.board.all().length)).toBe(size);
  await page.getByRole("link", { name: "All boards" }).click();
  await page.getByRole("button", { name: "New board" }).click();
  await expect(page.getByText("Pick a chalk and draw")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("link", { name: "Reading app, first sketch" })).toBeVisible();
});

async function joinAlone(browser: Browser) {
  const person = await Person.join(browser, createRoomId());
  person.drag = person.drag.bind(person);
  return person;
}
