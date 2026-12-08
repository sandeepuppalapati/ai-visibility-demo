// Step 2b: draw a stratified sample of ~30 answers for a person to label by hand,
// so the LLM judge's agreement with a human can be published.
//
//   npx tsx eval/audit.ts --run 2026-12-08 [--n 30]
//
// Writes results/runs/<run>/audit.csv and audit.md (readable version).
// Fill the last CSV column (human_label: correct | wrong | missing | competitor)
// WITHOUT looking at judge_label first (it's in a separate column you can hide),
// then re-run eval/aggregate.ts.
import fs from "node:fs";
import path from "node:path";
import { argv, questions, readJsonl, ROOT } from "./shared";

const runId = argv("run")!;
const N = Number(argv("n", "30"));
const dir = path.join(ROOT, "results/runs", runId);
const out = path.join(dir, "audit.csv");
if (fs.existsSync(out)) { console.log(`${out} already exists — not overwriting.`); process.exit(0); }

type A = { key: string; condition: string; questionId: string; answer: string };
type J = { key: string; label: string };
const answers = readJsonl<A>(path.join(dir, "answers.jsonl"));
const judged = new Map(readJsonl<J>(path.join(dir, "judgments.jsonl")).map((j) => [j.key, j.label]));

// Condition A is ~all "missing" by construction, so weight the sample toward B and C,
// and cover every judge label so disagreements are visible.
const quota: Record<string, number> = { A: Math.round(N * 0.1), B: Math.round(N * 0.45), C: N - Math.round(N * 0.1) - Math.round(N * 0.45) };
let seed = 7;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const picked: A[] = [];
for (const [c, k] of Object.entries(quota)) {
  const pool = answers.filter((a) => a.condition === c && judged.has(a.key)).sort(() => rand() - 0.5);
  const byLabel = new Map<string, A[]>();
  for (const a of pool) byLabel.set(judged.get(a.key)!, [...(byLabel.get(judged.get(a.key)!) ?? []), a]);
  while (picked.filter((p) => p.condition === c).length < k && [...byLabel.values()].some((v) => v.length)) {
    for (const v of byLabel.values()) if (v.length && picked.filter((p) => p.condition === c).length < k) picked.push(v.shift()!);
  }
}
const esc = (s: string) => `"${s.replace(/"/g, '""').replace(/\n/g, " ")}"`;
fs.writeFileSync(out, ["key,condition,question,gold,answer,judge_label,human_label",
  ...picked.map((a) => { const q = questions.find((x) => x.id === a.questionId)!; return [a.key, a.condition, esc(q.text), esc(q.gold), esc(a.answer), judged.get(a.key), ""].join(","); })].join("\n") + "\n");
fs.writeFileSync(path.join(dir, "audit.md"), picked.map((a, i) => {
  const q = questions.find((x) => x.id === a.questionId)!;
  return `## ${i + 1}. \`${a.key}\`\n**Q:** ${q.text}\n\n**Gold:** ${q.gold}\n\n**Answer:**\n\n${a.answer}\n\n**Your label:** ____\n`;
}).join("\n---\n"));
console.log(`Wrote ${picked.length} rows to ${path.relative(ROOT, out)} (+ audit.md)`);
