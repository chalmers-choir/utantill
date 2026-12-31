import { Scoring } from "./Scoring";
import { practiceAccount } from "../practice/session/session";
export function ScoringPage() {
  return <Scoring singer={practiceAccount()} />;
}
