// Static page: everything comes from results/latest.json, produced offline by eval/aggregate.ts.
// The public site never calls Claude.
import results from "../../results/latest.json";
import Dashboard from "./dashboard";
import type { Results } from "@/lib/results-types";

export default function Page() {
  return <Dashboard data={results as unknown as Results} />;
}
