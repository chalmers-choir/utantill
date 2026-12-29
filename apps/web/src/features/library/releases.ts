import { getCurrentRelease, getReleaseHistory, validate, type Options } from "@chalmers-choir/release-notes";
import { useQuery } from "@tanstack/react-query";
import { environmentQuery, type Environment } from "../../app/queries";

// Embedded by vite.config.ts.
declare const UTANTILL_VERSION: string;
declare const UTANTILL_RELEASES: unknown[];
declare const EDITOR_RELEASES: unknown[];

export type Release = ReturnType<typeof getReleaseHistory>[number];

export function selectReleases(
  files: unknown[],
  options: Omit<Options, "defaultLocale" | "environment"> & { environment: Environment },
) {
  const releases = files.map((file) => validate(file, ["en"]));
  const complete = { ...options, defaultLocale: "en" };
  return {
    current: getCurrentRelease(releases, complete),
    history: getReleaseHistory(releases, complete),
  };
}

export function useReleases(locale: string) {
  // Prereleases stay hidden until the API says this deployment may show them.
  const { data } = useQuery(environmentQuery);
  const environment = data ?? "production";
  const options = { version: UTANTILL_VERSION, environment, locale };
  return {
    ...selectReleases(UTANTILL_RELEASES, options),
    editors: selectReleases(EDITOR_RELEASES, options).history,
  };
}
