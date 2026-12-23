import { readFileSync, readdirSync } from "node:fs";
import { getReleaseHistory, validate } from "@chalmers-choir/release-notes";

export function loadReleases(folder: URL, version: string, development: boolean) {
  const files = readdirSync(folder).filter((name) => name.endsWith(".json"));
  const releases = files.map((name) => {
    const data = JSON.parse(readFileSync(new URL(name, folder), "utf8"));
    const release = validate(data, ["en", "sv"]);
    if (name !== `v${release.version}.json`) throw Error(`Wrong release filename: ${name}`);
    return release;
  });
  function history(locale: string) {
    return getReleaseHistory(releases, {
      version, locale, defaultLocale: "en",
      environment: development ? "development" : "production",
    });
  }
  return { en: history("en"), sv: history("sv") };
}
