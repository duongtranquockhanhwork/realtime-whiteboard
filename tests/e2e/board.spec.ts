import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, newBoard, test } from "./person";

test("two people see each other draw, write and move", async ({ join }) => {
  const board = newBoard();
  const [an, binh] = [await join(board, { name: "An" }), await join(board, { name: "Binh" })];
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

test("undo takes back my change and leaves theirs", async ({ join }) => {
  const board = newBoard();
  const [an, binh] = [await join(board), await join(board)];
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

test("two people type in the same note at once", async ({ join }) => {
  const board = newBoard();
  const [an, binh] = [await join(board), await join(board)];
  await an.note(400, 300, "middle");
  await expect.poll(binh.texts).toEqual(["middle"]);
  for (const { page } of [an, binh]) await page.mouse.dblclick(400, 300);
  await an.page.keyboard.press("Home");
  await Promise.all([an.page.keyboard.type("start ", { delay: 15 }), binh.page.keyboard.type(" end", { delay: 20 })]);
  for (const { textField } of [an, binh]) await expect(textField).toHaveValue("start middle end");
});

test("arrows stay attached to boxes, whoever moves them, and can carry a word", async ({ join }) => {
  const board = newBoard();
  const [an, binh] = [await join(board), await join(board)];
  for (const x of [200, 600]) {
    await an.tool("Rectangle");
    await an.drag([x, 200], [x + 120, 300]);
  }
  await an.tool("Arrow");
  await an.drag([260, 250], [660, 250]);
  const arrow = async (person = an) => (await person.elements()).find((el) => el.type === "arrow")!;
  const [left, right] = await an.elements();
  expect(await arrow()).toMatchObject({ from: { id: left!.id }, to: { id: right!.id }, h: 0 });
  expect((await arrow()).w).toBeCloseTo(600 - 320 - 2 * 8, 0); // from edge to edge, with a small gap at both ends

  await expect.poll(() => arrow(binh)).toBeDefined();
  await binh.drag([680, 200], [680, 500]);
  await expect.poll(async () => (await arrow()).h).toBeGreaterThan(150);
  await expect.poll(binh.elements).toEqual(await an.elements());

  const { x, y, w, h } = await arrow();
  const [offsetX, offsetY] = [200 - left!.x, 200 - left!.y]; // from the board to the screen
  await an.page.mouse.dblclick(x + w / 2 + offsetX, y + h / 2 + offsetY);
  await expect(an.textField).toBeFocused();
  await an.page.keyboard.type("yes");
  await an.page.keyboard.press("Escape");
  await expect.poll(binh.texts).toEqual(["", "", "yes"]);

  await an.page.mouse.click(680, 500); // the moved box, by its upper edge
  await an.page.keyboard.press("Delete");
  await expect.poll(binh.count).toBe(2);
  expect(await arrow()).toMatchObject({ from: { id: left!.id }, to: null, text: "yes" });
});

test("shapes can be selected, moved, resized, restyled, copied and deleted", async ({ join }) => {
  const { page, tool, drag, elements, count, click } = await join();
  await tool("Rectangle");
  await drag([200, 200], [400, 300]);
  const [start] = await elements();
  expect(start).toMatchObject({ type: "rect", w: 200, h: 100 });

  await drag([300, 250], [350, 300]); // selected after drawing, so its empty middle can be dragged
  expect((await elements())[0]).toMatchObject({ x: start!.x + 50, y: start!.y + 50 });
  await drag([456, 356], [556, 406]); // bottom right handle
  expect((await elements())[0]).toMatchObject({ w: 300, h: 150 });
  await click("Colour: red");
  await click("Solid fill");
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

test("things line up with their neighbours while they are dragged, unless Ctrl is held", async ({ join }) => {
  const { page, tool, drag, elements } = await join();
  for (const y of [200, 400]) {
    await tool("Rectangle");
    await drag([200, y], [300, y + 100]);
    await page.keyboard.press("Escape");
  }
  const place = async () => {
    const [above, below] = await elements();
    return { x: below!.x - above!.x, y: below!.y - above!.y };
  };
  await drag([250, 400], [254, 440]);
  expect(await place()).toEqual({ x: 0, y: 240 });
  await page.keyboard.down("Control");
  await drag([250, 440], [254, 480]);
  await page.keyboard.up("Control");
  expect(await place()).toEqual({ x: 4, y: 280 });
});

test("Escape cancels a gesture, and an empty text leaves nothing behind", async ({ join }) => {
  const { page, tool, count, elements, drag, textField } = await join();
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
  await expect(textField).toBeFocused();
  await page.mouse.click(900, 200);
  expect(await count()).toBe(0);

  await page.mouse.dblclick(500, 500);
  await page.keyboard.type("v is a letter here");
  await page.mouse.click(900, 200);
  expect((await elements()).map((el) => el.text)).toEqual(["v is a letter here"]);

  await tool("Eraser");
  await page.mouse.move(400, 500);
  await page.mouse.down();
  await page.mouse.move(800, 500, { steps: 10 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await count()).toBe(1);
  await tool("Eraser");
  await drag([400, 500], [800, 500]);
  expect(await count()).toBe(0);
});

test("the board can be saved as a PNG, and both themes paint", async ({ join }) => {
  const { page, note, pixel, click } = await join();
  await note(500, 400, "Tiếng Việt");
  const light = await pixel(5, 400);
  await page.getByRole("switch", { name: "Dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => pixel(5, 400)).not.toBe(light);

  await click("More");
  const [download] = await Promise.all([page.waitForEvent("download"), click("Save as PNG")]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  const file = await readFile(await download.path());
  expect(file.subarray(1, 4).toString()).toBe("PNG");
  expect(file.readUInt32BE(16)).toBe((164 + 2 * 32) * 2); // width: note and padding at 2x
});

/** What the operating system hands over when an image file is dropped on the page or pasted into it. */
const giveFile = (event: "drop" | "paste", type: string) =>
  async (page: Page) =>
    page.evaluate(async ([event, type]) => {
      const canvas = new OffscreenCanvas(2000, 1000);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "rgb(200, 30, 60)";
      ctx.fillRect(0, 0, 2000, 1000);
      const content = type === "image/png" ? await canvas.convertToBlob({ type }) : "just words";
      const data = new DataTransfer();
      data.items.add(new File([content], "file", { type }));
      const shared = { bubbles: true, cancelable: true };
      if (event === "drop") dispatchEvent(new DragEvent("drop", { ...shared, dataTransfer: data, clientX: 640, clientY: 400 }));
      else document.dispatchEvent(new ClipboardEvent("paste", { ...shared, clipboardData: data }));
    }, [event, type] as const);

test("pictures can be dropped, pasted and chosen, and everybody sees them", async ({ join }) => {
  const board = newBoard();
  const [an, binh] = [await join(board), await join(board)];
  const pictures = () => binh.page.evaluate(() =>
    window.phan.board.all().map(({ type, w, h, image }) => ({ type, w, h, format: String.fromCharCode(...image!.slice(0, 4)) })));
  const packed = { type: "image", w: 480, h: 240, format: "RIFF" }; // made smaller, and turned into WebP

  await giveFile("drop", "image/png")(an.page);
  await expect.poll(pictures).toEqual([packed]);
  await expect.poll(async () => (await binh.pixel(640, 400)).split(",").map(Number)[0]).toBeGreaterThan(180);

  await an.page.mouse.move(400, 600);
  await giveFile("paste", "image/png")(an.page);
  await expect.poll(pictures).toEqual([packed, packed]);

  await giveFile("drop", "text/plain")(an.page);
  await expect(an.page.getByText("That file is not a picture")).toBeVisible();
  expect(await an.count()).toBe(2);

  const [chooser] = await Promise.all([an.page.waitForEvent("filechooser"), an.tool("Picture")]);
  await chooser.setFiles({ name: "photo.png", mimeType: "image/png", buffer: await an.page.screenshot() });
  await expect.poll(binh.count).toBe(3);
});
