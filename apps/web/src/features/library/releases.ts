import {
  getCurrentRelease,
  getReleaseHistory,
  validate,
  type Options,
} from "@chalmers-choir/release-notes";
import { useQuery } from "@tanstack/react-query";

// Embedded by vite.config.ts.
declare const UTANTILL_VERSION: string;
declare const UTANTILL_RELEASES: unknown[];
declare const EDITOR_RELEASES: unknown[];

export type Release = ReturnType<typeof getReleaseHistory>[number];

export function selectReleases(files: unknown[], options: Omit<Options, "defaultLocale">) {
  const releases = files.map((file) => validate(file, ["en"]));
  const complete = { ...options, defaultLocale: "en" };
  return {
    current: getCurrentRelease(releases, complete),
    history: getReleaseHistory(releases, complete),
  };
}

export function useReleases(locale: string) {
  // Prereleases stay hidden until the API says this deployment may show them.
  const { data: environment = "production" } = useQuery({
    queryKey: ["environment"],
    queryFn: async ({ signal }): Promise<Options["environment"]> => {
      const response = await fetch("/api/health", { cache: "no-store", signal });
      if (!response.ok) throw Error("Utantill is unavailable");
      return (await response.json()).environment ?? "production";
    },
    staleTime: Infinity,
  });
  const options = { version: UTANTILL_VERSION, environment, locale };
  return {
    ...selectReleases(UTANTILL_RELEASES, options),
    editors: selectReleases(EDITOR_RELEASES, options).history,
  };
}
