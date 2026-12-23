import { expect, test } from "bun:test";
import { loadReleases } from "../../apps/web/releases";

const directory = new URL("../../releases/", import.meta.url);

test("release history follows the built version and keeps both languages in sync", () => {
  const { en, sv } = loadReleases(directory, "0.0.6", false);
  expect(en.map((entry) => entry.version)).toEqual(["0.0.6", "0.0.1"]);
  expect(sv.map((entry) => entry.version)).toEqual(en.map((entry) => entry.version));
  expect(sv[0].summary).not.toBe(en[0].summary);
  expect(loadReleases(directory, "0.0.5", false).en[0].version).toBe("0.0.1");
});

test("editor notes are loaded separately from public history", () => {
  const editors = loadReleases(new URL("editors/", directory), "0.0.1", false);
  expect(editors.en[0].changes[0].title).toBe("Preparing scores");
  expect(JSON.stringify(loadReleases(directory, "0.0.1", false))).not.toContain("Preparing scores");
});
