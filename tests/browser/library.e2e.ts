import { alice, bob, expect, importSong, signIn, test, uniqueTitle } from "./support";

test("an editor imports a score, and singers can open its sheet music", async ({ page, browser }) => {
  const title = uniqueTitle("Imported");
  await signIn(page, alice);
  await importSong(page, title);

  const other = await browser.newContext();
  const singer = await other.newPage();
  await singer.goto("/library");
  await expect(singer.getByText("Ode to Joy")).toBeVisible();
  await expect(singer.getByText(title)).toBeHidden(); // Members only until an editor makes it public.
  await signIn(singer, bob);
  await singer.getByRole("link", { name: "Rehearse " + title }).click();
  await expect(singer.getByRole("heading", { name: title })).toBeVisible();

  await singer.goto(singer.url().replace("/rehearse/", "/songs/") + "/sheet");
  const sheet = singer.locator(".sheetPage svg").first();
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("g.note")).toHaveCount(8);
  await expect(sheet).toContainText("sjung");
  await other.close();
});
