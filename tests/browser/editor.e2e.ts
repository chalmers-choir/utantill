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

test("written triplets and verse choice survive saving on desktop and phone", async ({ page }) => {
  const title = uniqueTitle("Notation");
  await signIn(page, alice);
  await page.goto("/library/import");
  const triplet = ["begin", "", "end"]
    .map(
      (
        beam,
        i,
      ) => `<note>${beam ? "<pitch><step>D</step><octave>4</octave></pitch>" : "<rest/>"}<duration>1</duration><type>eighth</type>
 <time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>
 ${beam ? `<beam>${beam}</beam><notations><tuplet type="${i ? "stop" : "start"}" bracket="yes"/></notations>` : ""}
 ${i ? "" : '<lyric number="1"><text>Vi</text></lyric><lyric number="2"><text>Du</text></lyric>'}</note>`,
    )
    .join("");
  const chord = (tie: string) =>
    ["D", "E", "F"]
      .map(
        (step, k) =>
          `<note>${k ? "<chord/>" : ""}<pitch><step>${step}</step><alter>1</alter><octave>4</octave></pitch><duration>3</duration><tie type="${tie}"/><type>quarter</type>${!k && tie === "start" ? '<lyric number="1"><text>Nu</text></lyric>' : ""}</note>`,
      )
      .join("");
  const xml = `<score-partwise><work><work-title>${title}</work-title></work><part-list><score-part id="P"><part-name>Alto</part-name></score-part></part-list><part id="P"><measure number="8a"><attributes><divisions>3</divisions></attributes><direction><direction-type><rehearsal>B</rehearsal></direction-type></direction>${triplet}</measure><measure number="9"><forward><duration>6</duration></forward>${chord("start")}${chord("stop")}</measure></part></score-partwise>`;
  await page
    .getByLabel("Choose score")
    .setInputFiles({ name: "notation.musicxml", mimeType: "application/xml", buffer: Buffer.from(xml) });
  await page.getByRole("button", { name: "Add to library" }).click();
  await page.getByLabel("Syllable, verse 1").fill("Ni");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved · v2")).toBeVisible();
  await page.reload();
  async function check(label: RegExp) {
    const staff = page.getByLabel(label).first();
    for (const width of [1200, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const value of ["3", "Ni", "8a", "B"])
        await expect(staff.getByText(value, { exact: true }).first()).toBeInViewport();
    }
  }
  await check(/^Editable staff/);
  const editor = page.getByLabel("Editable staff");
  await expect(editor.locator('path[stroke-width="4"]').first()).toBeInViewport();
  await editor.locator(".attack").last().click();
  await expect(page.getByLabel("Syllable, verse 1")).toHaveValue("Nu");
  await expect(editor.getByText("Nu")).toBeInViewport();
  await page.getByRole("link", { name: "Rehearse " + title }).click();
  await page.getByRole("link", { name: "Open score" }).click();
  await check(/^Rolling score/);
  await page.getByLabel("Practice verse").selectOption("2");
  await expect(page.getByLabel(/^Rolling score/)).not.toContainText("Ni");
  await expect(
    page
      .getByLabel(/^Rolling score/)
      .getByText("Du")
      .first(),
  ).toBeInViewport();
});
