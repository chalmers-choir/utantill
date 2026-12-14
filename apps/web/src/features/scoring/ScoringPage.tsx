import { Scoring } from "./Scoring";
import { url, waitForSave } from "../practice/session";
export function ScoringPage() {
  return <Scoring url={url} waitForSave={waitForSave} />;
}
