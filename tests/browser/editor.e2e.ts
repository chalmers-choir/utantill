import { alice, expect, importSong, signIn, test, uniqueTitle } from "./support";

test("an unsaved edit survives a reload, and can be saved from the draft", async ({ page }) => {
  const title = uniqueTitle("Draft");
  await signIn(page, alice);
  await importSong(page, title);

  // Select the first note's syllable and replace it.
  const syllable = page.getByLabel("Syllable, verse 1");
  await expect(syllable).toHaveValue("Vi");
  await syllable.fill("Ni");
  await expect(page.getByText("Draft saved on this device")).toBeVisible();

  await page.goto("/library");
  const draft = page.getByRole("region", { name: "Local drafts" }).locator(".catalogRow").filter({ hasText: title });
  await draft.getByRole("link", { name: "Resume" }).click();
  await expect(syllable).toHaveValue("Ni");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved · v2")).toBeVisible();

  await page.reload();
  await expect(syllable).toHaveValue("Ni");
  await page.goto("/library");
  await expect(page.getByRole("link", { name: "Edit " + title })).toBeVisible();
  await expect(draft).toBeHidden();
});

test("a second editor can't overwrite a newer version", async ({ page, context }) => {
  const title = uniqueTitle("Conflict");
  await signIn(page, alice);
  await importSong(page, title);
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel("Syllable, verse 1").fill("Du");
  await page.getByLabel("Syllable, verse 1").fill("Ni");

  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved · v2")).toBeVisible();
  await other.getByRole("button", { name: "Save changes" }).click();
  await expect(other.getByRole("alert")).toContainText("A newer version exists. Your changes to v1 are still here.");
  await expect(other.getByLabel("Syllable, verse 1")).toHaveValue("Du");

  await page.reload();
  await expect(page.getByLabel("Syllable, verse 1")).toHaveValue("Ni");
});
