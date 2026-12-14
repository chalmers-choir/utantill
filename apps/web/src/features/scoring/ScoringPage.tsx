import { Scoring } from "./Scoring";
import { practiceUrl, waitForSave } from "../practice/session";
export function ScoringPage() {
  return <Scoring url={practiceUrl()} waitForSave={waitForSave} />;
}
