import { expect, newBoard, test } from "./person";

const SCREENS = [[320, 568], [390, 844], [844, 390], [768, 1024], [1024, 768], [1280, 800], [1920, 1080]] as const;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Names of all controls that are partly off the screen or underneath something else. */
const unreachable = () =>
  [...document.querySelectorAll<HTMLElement>("main button, main input, main a")]
    .filter((el) => el.checkVisibility())
    .filter((el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      const inside = left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
      const onTop = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      return !inside || !(onTop && (el.contains(onTop) || onTop.contains(el)));
    })
    .map((el) => el.getAttribute("aria-label") ?? el.textContent);

test("every control can be reached on every screen", async ({ join }) => {
  const board = newBoard();
  const an = await join(board);
  await an.page.getByRole("textbox", { name: "Board title" }).fill("A title that is much too long for the space it gets on a phone");
  await an.note(500, 400, "note"); // stays selected, so its own buttons are there too
  await an.click("Share");
  await an.page.getByText("can only watch").click();
  const viewer = await join(await an.page.getByRole("textbox", { name: "Link" }).inputValue());
  await an.page.keyboard.press("Escape");
  const others = [await join(board), await join(board)];

  for (const [width, height] of SCREENS) {
    for (const [who, { page }] of Object.entries({ editor: an, viewer })) {
      await page.setViewportSize({ width, height });
      await page.keyboard.press("f");
      await expect.poll(() => page.evaluate(unreachable), `${who} at ${width} x ${height}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), "page is not wider than the screen").toBe(width);
    }
  }
  expect(others).toHaveLength(2);
});

test("a phone has all the tools: draw with one finger, zoom with two", async ({ join }) => {
  const { page, context, tool, elements, count, zoom, textField } = await join(newBoard(), PHONE);
  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...points: (readonly [number, number])[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

  await tool("Pen");
  await touch("touchStart", [80, 300]);
  for (let x = 90; x <= 300; x += 10) await touch("touchMove", [x, 300]);
  await touch("touchEnd");
  await expect.poll(async () => (await elements())[0]?.points.length ?? 0).toBeGreaterThan(20);

  const before = await zoom();
  await touch("touchStart", [180, 400]);
  await touch("touchStart", [180, 400], [220, 400]);
  for (let i = 1; i <= 10; i++) await touch("touchMove", [180 - 8 * i, 400], [220 + 8 * i, 400]);
  await touch("touchEnd");
  await expect.poll(zoom).toBeGreaterThan(before * 2);
  expect(await count()).toBe(1);

  await tool("Shapes");
  await page.getByRole("button", { name: "Diamond" }).tap();
  await page.touchscreen.tap(200, 550);
  await tool("Style");
  await page.getByRole("button", { name: "Colour: red" }).tap();
  await expect.poll(async () => (await elements())[1]).toMatchObject({ type: "diamond", color: "red" });

  await page.touchscreen.tap(200, 780 - 80); // anywhere on the board closes the panel
  await tool("Sticky note");
  await page.touchscreen.tap(200, 250);
  await expect(textField).toBeFocused();
  await page.keyboard.type("từ điện thoại");
  await expect.poll(async () => (await elements()).at(-1)?.text).toBe("từ điện thoại");
});

test("menus and dialogs work from the keyboard", async ({ join }) => {
  const { page } = await join();
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Help and shortcuts" });
  await expect(help).toBeVisible();
  await page.keyboard.press("r"); // no tool changes behind an open dialog
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
  await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveAttribute("aria-pressed", "true");

  const more = page.getByRole("button", { name: "More" });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Save as PNG" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Save as PNG" })).toBeHidden();
  await expect(more).toBeFocused();
});
