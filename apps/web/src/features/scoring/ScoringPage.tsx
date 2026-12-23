import { Scoring } from "./Scoring";
import { practiceUrl } from "../practice/session/session";
export function ScoringPage() {
  return <Scoring url={practiceUrl()} />;
}
