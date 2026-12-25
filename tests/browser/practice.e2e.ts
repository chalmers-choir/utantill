import { devices } from "@playwright/test";
import { bob, expect, signIn, test } from "./support";

const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];

test("a guest picks a song and a voice, and hears it play", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Rehearse Ode to Joy" }).click();
  await page.getByLabel("Your voice part").selectOption("Alto");
  await page.getByRole("link", { name: "Open score" }).click();

  const score = (measure: number) =>
    page.getByRole("img", { name: `Rolling score. Alto, measure ${measure}`, exact: true });
  await expect(score(1)).toContainText("Joy-");

  // The score follows the audio clock, so it only moves when the browser really plays.
  await page.keyboard.press("Space");
  await expect(score(3)).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Tenor", exact: true }).click();
  await expect(page.getByRole("img", { name: /^Rolling score\. Tenor/ })).toBeVisible();
});

test("every rehearsal mode opens", async ({ page }) => {
  const controls = {
    "Open score": "Record",
    "Phrase by phrase": "Loop phrase",
    "Follow my voice": "Start mic",
    "Slow build": "Loop phrase",
    "Tap the rhythm": "Start rhythm",
    "Missing bars": "Reveal",
    "Finish the line": "Reveal words",
    Concert: "Play",
    "Concert test": "Start concert test",
  };
  await signIn(page, bob);
  await page.goto("/rehearse/ode-to-joy");
  await expect(page.locator(".modeRow")).toHaveCount(Object.keys(controls).length);
  for (const [mode, control] of Object.entries(controls)) {
    await test.step(mode, async () => {
      await page
        .locator(".modeRow")
        .filter({ has: page.getByText(mode, { exact: true }) })
        .click();
      await expect(page.getByRole("link", { name: mode + " · Change mode", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: control, exact: true })).toBeVisible();
      await page.getByRole("link", { name: mode + " · Change mode", exact: true }).click();
    });
  }
});

test.describe("on a phone", () => {
  test.use(phone);

  test("the player fits the screen", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Rehearse Ode to Joy" }).tap();
    await page.getByRole("link", { name: "Open score" }).tap();
    await expect(page.getByRole("img", { name: /^Rolling score/ })).toBeInViewport();
    const play = page.getByRole("button", { name: "Play", exact: true });
    await expect(play).toBeInViewport({ ratio: 1 });
    await play.tap();
    await expect(page.getByRole("button", { name: "Pause" })).toBeInViewport({ ratio: 1 });
    // Nothing may push the page sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test("the player stays clear of the status bar and home indicator on an iPhone", async ({ page }) => {
    const insets = { top: 59, bottom: 34 };
    await page.setViewportSize({ width: 393, height: 852 });
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Emulation.setSafeAreaInsetsOverride", { insets });
    await page.goto("/rehearse/ode-to-joy");

    // Chromium applies the insets either way, but iOS reports 0 without this.
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
    const library = await page.getByRole("link", { name: "Utantill library" }).boundingBox();
    expect(library!.y).toBeGreaterThanOrEqual(insets.top);

    await page.getByRole("link", { name: "Open score" }).tap();
    const player = page.locator(".player");
    const bottom = async () => (await player.boundingBox())!.y + (await player.boundingBox())!.height;
    expect(await bottom()).toBeLessThanOrEqual(852 - insets.bottom);

    await page.getByRole("button", { name: "Toggle focus mode" }).tap();
    expect((await player.boundingBox())!.y).toBe(insets.top);
    expect(await bottom()).toBe(852 - insets.bottom);
  });
});
