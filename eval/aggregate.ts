// Step 3: turn answers + judgments into results/latest.json (read by the dashboard)
// and regenerate the numbers block in README.md. Numbers are never typed by hand.
//
//   npx tsx eval/aggregate.ts --run 2026-12-08
import fs from "node:fs";
import path from "node:path";
import { argv, CONDITIONS, type Condition, entities, PRICE, questions, readJsonl, ROOT, seededErrors } from "./shared";

const runId = argv("run")!;
if (!runId) throw new Error("--run is required");
const dir = path.join(ROOT, "results/runs", runId);
const config = JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8"));

type Call = { server: "web" | "brand"; name: string; input: unknown; output: unknown };
type Answer = { key: string; condition: Condition; questionId: string; trial: number; answer: string; calls: Call[]; usage: { input: number; output: number; cacheRead: number; cacheWrite: number }; latencyMs: number; mcpMode: string | null };
type Judgment = { key: string; label: Label; rationale: string; falseClaims: string[]; seededErrorIds: string[]; brandMentioned: boolean; entitiesInOrder: string[]; regexDisagrees: boolean };
type Label = "correct" | "wrong" | "missing" | "competitor";
const LABELS: Label[] = ["correct", "wrong", "competitor", "missing"];

const answers = readJsonl<Answer>(path.join(dir, "answers.jsonl"));
const judgments = new Map(readJsonl<Judgment>(path.join(dir, "judgments.jsonl")).map((j) => [j.key, j]));
const rows = answers.filter((a) => judgments.has(a.key)).map((a) => ({ ...a, j: judgments.get(a.key)! }));
const conds = (Object.keys(CONDITIONS) as Condition[]).filter((c) => rows.some((r) => r.condition === c));
if (!rows.length) throw new Error("No judged answers yet — run eval/judge.ts first");

// Deterministic RNG so the published CIs are reproducible.
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
// Cluster bootstrap over questions: trials of the same question are correlated, so resample questions.
function bootstrap(rs: typeof rows, stat: (x: typeof rows) => number, iters = 2000): [number, number] {
  const byQ = Object.values(Object.groupBy(rs, (r) => r.questionId)) as (typeof rows)[];
  const vals: number[] = [];
  for (let i = 0; i < iters; i++) {
    const sample = Array.from({ length: byQ.length }, () => byQ[Math.floor(rand() * byQ.length)]).flat();
    vals.push(stat(sample));
  }
  vals.sort((a, b) => a - b);
  return [vals[Math.floor(iters * 0.025)], vals[Math.floor(iters * 0.975)]];
}
const rate = (l: Label) => (x: typeof rows) => x.filter((r) => r.j.label === l).length / x.length;
const pct = (x: number) => Math.round(x * 1000) / 10;
const urlsFrom = (calls: Call[]) =>
  calls.filter((c) => c.name === "search_web" && Array.isArray(c.output)).flatMap((c) => (c.output as { url: string }[]).map((o) => o.url));

const conditions = conds.map((c) => {
  const rs = rows.filter((r) => r.condition === c);
  const counts = Object.fromEntries(LABELS.map((l) => [l, rs.filter((r) => r.j.label === l).length])) as Record<Label, number>;
  const cost = rs.reduce((s, r) => s + r.usage.input * PRICE.input + r.usage.output * PRICE.output + r.usage.cacheRead * PRICE.cacheRead + r.usage.cacheWrite * PRICE.cacheWrite, 0);
  return {
    id: c, ...CONDITIONS[c], n: rs.length, counts,
    accuracy: pct(rate("correct")(rs)), accuracyCI: bootstrap(rs, rate("correct")).map(pct),
    wrongRate: pct(rate("wrong")(rs)), wrongCI: bootstrap(rs, rate("wrong")).map(pct),
    brandToolUseRate: pct(rs.filter((r) => r.calls.some((x) => x.server === "brand")).length / rs.length),
    avgToolCalls: Math.round((rs.reduce((s, r) => s + r.calls.length, 0) / rs.length) * 10) / 10,
    medianLatencyMs: rs.map((r) => r.latencyMs).sort((a, b) => a - b)[Math.floor(rs.length / 2)],
    costUSD: Math.round(cost * 100) / 100,
    mcpMode: rs[0]?.mcpMode ?? null,
  };
});

const questionsOut = questions.map((q) => ({
  id: q.id, category: q.category, text: q.text, gold: q.gold, discovery: !!q.discovery,
  cells: Object.fromEntries(conds.map((c) => {
    const rs = rows.filter((r) => r.condition === c && r.questionId === q.id).sort((a, b) => a.trial - b.trial);
    const counts = Object.fromEntries(LABELS.map((l) => [l, rs.filter((r) => r.j.label === l).length]));
    const majority = LABELS.slice().sort((a, b) => (counts[b] as number) - (counts[a] as number))[0];
    return [c, {
      counts, majority, n: rs.length,
      trials: rs.map((r) => ({
        trial: r.trial, label: r.j.label, answer: r.answer, rationale: r.j.rationale, falseClaims: r.j.falseClaims,
        seededErrorIds: r.j.seededErrorIds,
        toolCalls: r.calls.map((x) => ({ server: x.server, name: x.name, input: x.input })),
        sourcesRetrieved: [...new Set(urlsFrom(r.calls))],
      })),
    }];
  })),
}));

const rootCauses = seededErrors.map((e) => {
  const hit = rows.filter((r) => r.j.label === "wrong" && r.j.seededErrorIds.includes(e.id));
  const retrievedWhenWrong = hit.filter((r) => urlsFrom(r.calls).some((u) => e.sources.includes(u))).length;
  const ex = hit.find((r) => r.condition === "B") ?? hit[0];
  return {
    ...e,
    byCondition: Object.fromEntries(conds.map((c) => [c, hit.filter((r) => r.condition === c).length])),
    questions: [...new Set(hit.map((r) => r.questionId))],
    staleSourceRetrievedInWrongAnswers: hit.length ? pct(retrievedWhenWrong / hit.length) : null,
    example: ex ? { questionId: ex.questionId, condition: ex.condition, falseClaims: ex.j.falseClaims, answer: ex.answer } : null,
  };
}).sort((a, b) => Object.values(b.byCondition).reduce((s, x) => s + x, 0) - Object.values(a.byCondition).reduce((s, x) => s + x, 0));

const unexplainedWrong = Object.fromEntries(conds.map((c) => [c, rows.filter((r) => r.condition === c && r.j.label === "wrong" && !r.j.seededErrorIds.length).length]));

// Share of voice on discovery questions, from deterministic name detection in the answer text.
const shareOfVoice = Object.fromEntries(conds.map((c) => {
  const rs = rows.filter((r) => r.condition === c && questions.find((q) => q.id === r.questionId)?.discovery);
  const mentionCount = Object.fromEntries(entities.map((e) => [e.id, rs.filter((r) => r.j.entitiesInOrder.includes(e.id)).length]));
  const total = Object.values(mentionCount).reduce((s, x) => s + x, 0) || 1;
  const first = Object.fromEntries(entities.map((e) => [e.id, rs.filter((r) => r.j.entitiesInOrder[0] === e.id).length]));
  return [c, {
    answers: rs.length,
    share: Object.fromEntries(entities.map((e) => [e.id, pct(mentionCount[e.id] / total)])),
    mentionedIn: Object.fromEntries(entities.map((e) => [e.id, pct(mentionCount[e.id] / (rs.length || 1))])),
    recommendedFirst: Object.fromEntries(entities.map((e) => [e.id, pct(first[e.id] / (rs.length || 1))])),
  }];
}));

// Hand audit (results/runs/<run>/audit.csv, filled in by a person) — optional.
function auditStats() {
  const f = path.join(dir, "audit.csv");
  if (!fs.existsSync(f)) return null;
  const lines = fs.readFileSync(f, "utf8").trim().split("\n").slice(1);
  const pairs = lines.map((l) => l.split(",")).map((c) => ({ key: c[0], human: c[c.length - 1]?.trim() })).filter((p) => LABELS.includes(p.human as Label));
  if (!pairs.length) return { n: 0, agreement: null, kappa: null, disagreements: [] };
  const judged = pairs.map((p) => ({ ...p, judge: judgments.get(p.key)?.label }));
  const agree = judged.filter((p) => p.human === p.judge).length / judged.length;
  const pe = LABELS.reduce((s, l) => s + (judged.filter((p) => p.human === l).length / judged.length) * (judged.filter((p) => p.judge === l).length / judged.length), 0);
  return { n: judged.length, agreement: pct(agree), kappa: Math.round(((agree - pe) / (1 - pe || 1)) * 100) / 100, disagreements: judged.filter((p) => p.human !== p.judge) };
}

const out = {
  generatedAt: new Date().toISOString(), runId, config,
  disclaimer: "Bramblewood Urgent Care and all competitors are fictional. The web corpus is simulated. Only Claude was measured.",
  totals: { answers: rows.length, costUSD: Math.round(conditions.reduce((s, c) => s + c.costUSD, 0) * 100) / 100 },
  conditions, questions: questionsOut, rootCauses, unexplainedWrong, shareOfVoice,
  entities: entities.map((e) => ({ id: e.id, name: e.name, isBrand: e.isBrand })),
  audit: auditStats(),
  judgeRegexDisagreements: rows.filter((r) => r.j.regexDisagrees).map((r) => r.key),
};
fs.writeFileSync(path.join(ROOT, "results/latest.json"), JSON.stringify(out, null, 2) + "\n");

// ---- README numbers block ----
const readme = path.join(ROOT, "README.md");
if (fs.existsSync(readme)) {
  const B = conditions.find((c) => c.id === "B"), C = conditions.find((c) => c.id === "C");
  const sovB = shareOfVoice.B as { share: Record<string, number> } | undefined, sovC = shareOfVoice.C as { share: Record<string, number> } | undefined;
  const table = [
    `| Condition | Answers | Correct | Wrong | Competitor instead | Missing | Accuracy (95% CI) |`,
    `|---|---|---|---|---|---|---|`,
    ...conditions.map((c) => `| ${c.id}. ${c.label} | ${c.n} | ${c.counts.correct} | ${c.counts.wrong} | ${c.counts.competitor} | ${c.counts.missing} | **${c.accuracy}%** (${c.accuracyCI[0]}–${c.accuracyCI[1]}) |`),
  ].join("\n");
  const audit = out.audit?.n ? `Judge vs. hand labels on ${out.audit.n} answers: ${out.audit.agreement}% agreement (Cohen's κ ${out.audit.kappa}).` : "Hand audit of judge labels: pending (see `results/runs/<run>/audit.csv`).";
  const block = `<!-- RESULTS:START (generated by eval/aggregate.ts — do not edit by hand) -->
**Run \`${runId}\`** · model \`${config.model}\` (effort ${config.effort}) · ${config.trials} trials × ${questions.length} questions per condition · condition C via ${C?.mcpMode === "local" ? "the same MCP tools called in-process" : "the deployed MCP server through the Messages API MCP connector"} · total API cost $${out.totals.costUSD}

${table}

${B && C ? `- Accuracy: **${B.accuracy}% → ${C.accuracy}%** with the brand's MCP server connected. Wrong answers: **${B.wrongRate}% → ${C.wrongRate}%**.
- With the server available, the model called a brand tool in ${C.brandToolUseRate}% of answers.
- Bramblewood share of voice on discovery questions: **${sovB?.share.bramblewood ?? "–"}% → ${sovC?.share.bramblewood ?? "–"}%**.
- Top root cause in condition B: ${rootCauses[0] ? `${rootCauses[0].id} – ${rootCauses[0].summary} (${rootCauses[0].byCondition.B ?? 0} wrong answers)` : "–"}.` : ""}
- ${audit}
<!-- RESULTS:END -->`;
  const md = fs.readFileSync(readme, "utf8");
  if (md.includes("<!-- RESULTS:START")) fs.writeFileSync(readme, md.replace(/<!-- RESULTS:START[\s\S]*?<!-- RESULTS:END -->/, block));
}
console.log(JSON.stringify(conditions.map((c) => ({ id: c.id, n: c.n, accuracy: c.accuracy, wrong: c.wrongRate, counts: c.counts, cost: c.costUSD })), null, 1));
