import { useQuery } from "@tanstack/react-query";
import { auth } from "./auth";
import { environmentQuery } from "./queries";

const badges = {
  staging: { text: "STG", name: "Staging", background: "#fee685", color: "#461901" },
  development: { text: "DEV", name: "Development", background: "#bedbff", color: "#162456" },
  local: { text: "LOCAL", name: "Local", background: "#d4d4d4", color: "#171717" },
};

/** Tells a test copy of the app from the real one. Production, and an unknown environment, show nothing. */
export function EnvironmentBadge() {
  const { data } = useQuery(environmentQuery);
  // A laptop and the shared dev server both report "development". Only a laptop has local accounts.
  const environment = data === "development" && auth.local ? "local" : data;
  if (environment !== "staging" && environment !== "development" && environment !== "local") return null;
  const { text, name, background, color } = badges[environment];
  return (
    <span className="environment" role="img" aria-label={name} title={name} style={{ background, color }}>
      {text}
    </span>
  );
}
