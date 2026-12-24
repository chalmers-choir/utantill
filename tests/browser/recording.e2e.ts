import { sungCents } from "./fixtures";
import { alice, bob, expect, importSong, signIn, test, uniqueTitle } from "./support";

test("a singer records a take, and it survives a lost connection", async ({ page }) => {
  const title = uniqueTitle("Recorded");
  await signIn(page, alice);
  await importSong(page, title);
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, bob);

  const takes = /\/api\/practice\/[^/]+$/;
  await page.route(takes, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));

  await test.step("Record the whole song offline", async () => {
    await page.getByRole("link", { name: "Rehearse " + title }).click();
    await page.getByRole("link", { name: "Open score" }).click();
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByRole("button", { name: "Stop recording" })).toBeVisible();
    // The song ends by itself after six seconds and a count-in.
    await expect(page.getByRole("link", { name: "Recorded · Review" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("alert")).toContainText("1 waiting to sync");
  });

  await test.step("Save it when the app opens again", async () => {
    await page.unroute(takes);
    const saved = page.waitForResponse((r) => takes.test(r.url()) && r.request().method() === "POST" && r.ok());
    await page.reload();
    await saved;
  });

  await test.step("Review the pitch and the audio", async () => {
    await page.getByRole("link", { name: "Scoring" }).click();
    await page.getByRole("link", { name: title }).click();
    await page.getByRole("button", { name: /^Soprano .* Review$/ }).click();
    const metric = async (name: string) =>
      parseInt((await page.locator(".metrics div").filter({ hasText: name }).innerText()).replace("−", "-"));
    await expect(page.getByText("Avg. offset")).toBeVisible();
    // The microphone holds a slightly flat A4, and every cent costs a point.
    expect(Math.abs((await metric("Avg. offset")) - sungCents)).toBeLessThanOrEqual(3);
    expect(Math.abs((await metric("Accuracy")) - (100 + sungCents))).toBeLessThanOrEqual(3);
    await expect(page.getByRole("checkbox", { name: "My voice" })).toBeVisible();
  });

  await test.step("Hide it from the next person on the same device", async () => {
    await page.getByRole("button", { name: "Sign out" }).click();
    await signIn(page, alice);
    await page.getByRole("link", { name: "Scoring" }).click();
    await expect(page.getByRole("heading", { name: "Scoring" })).toBeVisible();
    await expect(page.getByText(title)).toBeHidden();
  });
});
