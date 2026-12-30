import { expect, newBoard, test } from "./person";

test("work done offline on both sides is merged when the network returns", async ({ join }) => {
  const board = newBoard();
  const [an, binh] = [await join(board), await join(board)];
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

test("work done offline survives closing the tab", async ({ join }) => {
  const board = newBoard();
  const [an, binh] = [await join(board), await join(board)];
  await an.context.setOffline(true);
  await expect(an.status).toHaveText("Offline");
  await an.note(400, 300, "written on the train");
  await an.isStored();
  await an.page.close();
  expect(await binh.count()).toBe(0);

  await an.context.setOffline(false);
  await join(board, { context: an.context });
  await expect.poll(binh.texts).toEqual(["written on the train"]);
});

test("the app opens without a network, and what was drawn is sent from the home page later", async ({ join }) => {
  const board = newBoard();
  const [an, binh] = [await join(board), await join(board)];
  await an.note(300, 300, "before");
  await expect.poll(binh.count).toBe(1);
  await an.page.evaluate(() => navigator.serviceWorker.ready);
  await an.isStored();

  await an.context.setOffline(true);
  await an.page.reload();
  await expect(an.status).toHaveText("Offline");
  await expect.poll(an.texts).toEqual(["before"]);
  await an.note(600, 300, "in the tunnel");
  await an.isStored();

  await an.page.getByRole("link", { name: "All boards" }).click();
  await expect(an.page.getByRole("heading", { name: /One board/ })).toBeVisible();
  await expect(an.page.getByText("not sent yet")).toBeVisible();
  expect(await binh.count()).toBe(1);

  await an.context.setOffline(false);
  await expect.poll(binh.texts).toEqual(["before", "in the tunnel"]);
  await expect(an.page.getByText("not sent yet")).toBeHidden();
});
