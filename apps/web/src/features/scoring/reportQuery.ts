import { queryOptions } from "@tanstack/react-query";
import { getScoringReport } from "../../api/client";
import { practiceAccount, waitForSave } from "../practice/session/session";

export function reportQuery() {
  const singer = practiceAccount();
  return queryOptions({
    queryKey: ["scoring", singer],
    queryFn: async ({ signal }) => {
      const warning = await waitForSave();
      const { data: report } = await getScoringReport({ path: { singer }, query: { range: "all" }, signal });
      if (!report) throw Error("Could not load scores.");
      return { report, warning };
    },
  });
}
