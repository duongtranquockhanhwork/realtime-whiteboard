import { readFile } from "node:fs/promises";
import { expect, newBoard, test } from "./person";

test("a view link shows everything live and lets nobody draw", async ({ join }) => {
  const board = newBoard();
  const an = await join(board, { name: "An" });
  await an.note(400, 300, "look at this");
  await an.click("Share");
  const link = an.page.getByRole("textbox", { name: "Link" });
  await expect(link).toHaveValue(new RegExp(`${board}$`));
  await an.page.getByText("can only watch").click();
  await expect(link).toHaveValue(/\/v\//);
  const viewLink = await link.inputValue();
  expect(viewLink).not.toContain(board.slice(3));
  await an.page.keyboard.press("Escape");

  const lan = await join(viewLink, { name: "Lan" });
  await expect.poll(lan.texts).toEqual(["look at this"]);
  await an.note(700, 300, "and this");
  await expect.poll(lan.count).toBe(2);
  await an.click("You and the others");
  await expect(an.page.getByRole("listitem")).toHaveText(/Lan\s*watching/);

  await expect(lan.page.getByRole("toolbar")).toHaveCount(0);
  await expect(lan.page.getByRole("textbox", { name: "Board title" })).not.toBeEditable();
  for (const key of ["Control+a", "Delete", "n"]) await lan.page.keyboard.press(key);
  await lan.page.mouse.click(400, 300);
  await lan.page.mouse.dblclick(900, 500);
  expect(await lan.count()).toBe(2);
  await expect(lan.status).toHaveText("Live");

  await lan.click("Make your own copy");
  await expect(lan.page).toHaveURL(/\/b\/[A-Za-z0-9]{16}$/);
  await expect(lan.page.getByText("This is your own copy")).toBeVisible();
  await lan.isSaved();
  await lan.note(900, 500, "mine");
  expect(await lan.texts()).toEqual(["and this", "look at this", "mine"]);
  expect(await an.count()).toBe(2);
});

test("following somebody shows the board as they see it, until you move yourself", async ({ join }) => {
  const board = newBoard();
  const [an, binh] = [await join(board, { name: "An" }), await join(board, { name: "Binh" })];
  await binh.click("Follow An");
  await expect(binh.page.getByText("Following An")).toBeVisible();
  await an.click("Zoom in");
  await an.click("Zoom in");
  await expect.poll(async () => (await binh.zoom()) / (await an.zoom())).toBeCloseTo(1, 2);
  expect(await an.zoom()).toBeGreaterThan(1.5);

  await binh.page.mouse.move(600, 400);
  await binh.page.mouse.wheel(0, 100);
  await expect(binh.page.getByText("Following An")).toBeHidden();
});

test("a board can be copied, saved to a file, and opened from it", async ({ join }) => {
  const { page, click, elements, isSaved } = await join("/");
  await page.getByRole("button", { name: "Open the sample" }).click();
  await isSaved();
  const original = await elements();
  const title = page.getByRole("textbox", { name: "Board title" });
  const looks = async () => (await elements()).map(({ type, x, y, w, h, text, color }) => ({ type, x, y, w, h, text, color }));
  const before = { url: page.url(), looks: await looks() };

  await click("More");
  await click("Make a copy");
  await expect(title).toHaveValue("Reading app, first sketch (copy)");
  await isSaved();
  expect(page.url()).not.toBe(before.url);
  expect(await looks()).toEqual(before.looks);
  expect((await elements()).map((el) => el.id)).not.toContain(original[0]!.id);

  await click("More");
  const [download] = await Promise.all([page.waitForEvent("download"), click("Save to a file")]);
  expect(download.suggestedFilename()).toBe("Reading app first sketch copy.phan.json");
  await page.getByRole("link", { name: "All boards" }).click();
  const open = async (content: Buffer) => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click("Open a board saved to a file")]);
    await chooser.setFiles({ name: "board.json", mimeType: "application/json", buffer: content });
  };
  await open(Buffer.from('{"hello": "world"}'));
  await expect(page.getByRole("alert")).toHaveText("That file is not a saved board.");
  await open(await readFile(await download.path()));
  await expect(title).toHaveValue("Reading app, first sketch (copy)");
  await isSaved();
  expect(await looks()).toEqual(before.looks);
});

test("the home page opens a new board, the sample, and remembers both", async ({ join }) => {
  const { page, count, isSaved, click } = await join("/");
  await page.getByRole("button", { name: "Open the sample" }).click();
  await expect(page).toHaveURL(/\/b\/[A-Za-z0-9]{16}$/);
  await isSaved();
  const size = await count();
  expect(size).toBeGreaterThan(10);
  await page.reload();
  await isSaved();
  await expect.poll(count).toBe(size);
  await page.getByRole("link", { name: "All boards" }).click();
  await click("New board");
  await expect(page.getByText("Pick a chalk and draw")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("link", { name: "Reading app, first sketch" })).toBeVisible();
  await page.goto(newBoard().slice(0, -3));
  await expect(page.getByRole("alert")).toContainText("That link is not complete");
});

test("everything works at a plain http address, where browsers switch many features off", async ({ join, baseURL }) => {
  const board = newBoard();
  const an = await join(board);
  // The browser is told that this name is this computer. Unlike localhost, it gets no special treatment.
  const guest = await join(baseURL!.replace("localhost", "phan.test") + board);
  expect(await guest.page.evaluate(() => isSecureContext)).toBe(false);
  await guest.tool("Rectangle");
  await guest.drag([200, 200], [400, 300]);
  await guest.note(700, 400, "from the next room");
  await expect.poll(an.texts).toEqual(["", "from the next room"]);

  await guest.click("Share");
  await guest.click("Copy link");
  await expect(guest.page.getByRole("button", { name: "Copied" })).toBeVisible();
  await guest.page.keyboard.press("Escape");
  await guest.page.getByRole("textbox", { name: "Board title" }).fill("");
  await guest.page.keyboard.press("Control+v");
  await expect(guest.page.getByRole("textbox", { name: "Board title" })).toHaveValue(/^http:\/\/phan\.test:\d+\/b\//);
});
