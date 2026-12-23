import { queryOptions } from "@tanstack/react-query";
import type { Report } from "@utantill/core/report";
import { practiceUrl, waitForSave } from "../practice/session/session";

export function reportQuery() {
  const url = practiceUrl();
  return queryOptions({
    queryKey: ["scoring", url],
    queryFn: async ({ signal }) => {
      const warning = await waitForSave();
      const response = await fetch(url + "/scoring?range=all", { signal });
      if (!response.ok) throw Error("Could not load scores.");
      const report: Report = await response.json();
      return { report, warning };
    },
  });
}
