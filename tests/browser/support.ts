import { randomUUID } from "node:crypto";
import { test as base, expect, type Page } from "@playwright/test";
import { musicXml } from "./fixtures";

export { expect };

/** Fails a test when the page throws, even if it still looks right. */
export const test = base.extend<{ pageErrors: void }>({
  pageErrors: [
    async ({ context }, use) => {
      const errors: Error[] = [];
      context.on("weberror", (event) => errors.push(event.error()));
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export type Singer = "Local Alice (editor)" | "Local Bob (singer)";
export const alice: Singer = "Local Alice (editor)";
export const bob: Singer = "Local Bob (singer)";

export async function signIn(page: Page, singer: Singer) {
  await page.goto("/library");
  await page.getByText("Dev login").click();
  await page.getByRole("button", { name: singer }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

/** The tests share one library, so every song needs a title of its own. */
export const uniqueTitle = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;

export const scoreFile = (title: string) => ({
  name: "score.musicxml",
  mimeType: "application/vnd.recordare.musicxml+xml",
  buffer: Buffer.from(musicXml(title)),
});

/** Imports a song through the page, as an editor, and ends in the editor. */
export async function importSong(page: Page, title: string) {
  await page.goto("/library/import");
  await page.getByLabel("Choose score").setInputFiles(scoreFile(title));
  await expect(page.getByText("2 lines · C major · 4/4 · 4 measures · 160 BPM")).toBeVisible();
  await page.getByRole("button", { name: "Add to library" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText("Saved · v1")).toBeVisible();
}
