import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { readEnvironment } from "../../apps/web/src/app/queries";
import { selectReleases } from "../../apps/web/src/features/library/releases";

function readFolder(folder: string) {
  const directory = new URL(`../../${folder}/`, import.meta.url);
  return readdirSync(directory).map((name) => {
    const file = JSON.parse(readFileSync(new URL(name, directory), "utf8"));
    expect(name).toBe(`v${file.version}.json`);
    return file;
  });
}

const files = readFolder("releases");
const versions = (list: { version: string }[]) => list.map((entry) => entry.version);

test("release history follows the running version in both languages", () => {
  const options = { version: "0.0.6", environment: "production" } as const;
  const en = selectReleases(files, { ...options, locale: "en" });
  const sv = selectReleases(files, { ...options, locale: "sv" });
  expect(versions(en.history)).toEqual(["0.0.6", "0.0.1"]);
  expect(versions(sv.history)).toEqual(["0.0.6", "0.0.1"]);
  expect(sv.current?.summary).not.toBe(en.current?.summary);
});

test("a version without an announcement never shows an older one as new", () => {
  const { current, history } = selectReleases(files, {
    version: "0.0.5",
    environment: "production",
    locale: "en",
  });
  expect(current).toBeUndefined();
  expect(versions(history)).toEqual(["0.0.1"]);
});

test("a prerelease is announced only outside production", () => {
  const beta = { ...files[0], version: "0.0.7-beta.1" };
  const select = (environment: "staging" | "production") =>
    selectReleases([...files, beta], { version: beta.version, environment, locale: "en" });
  expect(select("staging").current?.version).toBe(beta.version);
  expect(select("production").current).toBeUndefined();
  expect(versions(select("production").history)).not.toContain(beta.version);
});

test("unknown environments do not reveal prereleases", () => {
  const beta = { ...files[0], version: "0.0.7-beta.1" };
  for (const value of ["preview", undefined, "unknown"]) {
    const environment = readEnvironment(value);
    expect(environment).toBeNull();
    expect(
      selectReleases([beta], { version: beta.version, environment: environment ?? "production", locale: "en" }).current,
    ).toBeUndefined();
  }
  expect(readEnvironment("development")).toBe("development");
  expect(readEnvironment("staging")).toBe("staging");
});

test("editor notes share the format and match a public announcement", () => {
  const editors = readFolder("releases-editors");
  const { history } = selectReleases(editors, {
    version: "0.0.7",
    environment: "production",
    locale: "en",
  });
  expect(history.length).toBe(editors.length);
  for (const { version } of history) expect(versions(files)).toContain(version);
  expect(JSON.stringify(files)).not.toContain("Preparing scores");
});
