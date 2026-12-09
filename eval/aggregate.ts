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
type Judgment = { key: string; label: Label; rationale: string; falseClaims: string[]; seededErrorIds: string[]; regexStaleHits: { claim: string; seededErrorId: string }[]; brandMentioned: boolean; entitiesInOrder: string[]; regexDisagrees: boolean };
type Label = "correct" | "wrong" | "missing" | "competitor";
const LABELS: Label[] = ["correct", "wrong", "competitor", "missing"];

const answers = readJsonl<Answer>(path.join(dir, "answers.jsonl"));
const judgments = new Map(readJsonl<Judgment>(path.join(dir, "judgments.jsonl")).map((j) => [j.key, j]));
const urlsFrom = (calls: Call[]) =>
  calls.filter((c) => c.name === "search_web" && Array.isArray(c.output)).flatMap((c) => (c.output as { url: string }[]).map((o) => o.url));
const errById = new Map(seededErrors.map((e) => [e.id, e]));
// Root-cause attribution. Wrong answers: the judge/regex matched a planted stale claim.
// Missing / competitor answers: the question's planted error had a source among the pages the model saw.
const rows = answers.filter((a) => judgments.has(a.key)).map((a) => {
  const j = judgments.get(a.key)!;
  const q = questions.find((x) => x.id === a.questionId)!;
  const seen = urlsFrom(a.calls);
  const causes = j.label === "wrong" ? j.seededErrorIds
    : j.label === "correct" ? []
    : [...new Set(q.staleClaims.map((c) => c.seededErrorId))].filter((id) => errById.get(id)!.sources.some((u) => seen.includes(u)));
  return { ...a, j, causes, seen };
});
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
// When every question has the same outcome (e.g. 100% correct) the bootstrap collapses to a point.
// Fall back to an exact one-sided 97.5% bound that treats each question as one observation.
function ci(rs: typeof rows, stat: (x: typeof rows) => number): { ci: [number, number]; method: string } {
  const b = bootstrap(rs, stat);
  const p = stat(rs);
  if (b[0] !== b[1] || (p !== 0 && p !== 1)) return { ci: [pct(b[0]), pct(b[1])], method: "bootstrap over questions" };
  const nq = new Set(rs.map((r) => r.questionId)).size;
  const bound = Math.pow(0.025, 1 / nq);
  return p === 1
    ? { ci: [pct(bound), 100], method: `exact bound, ${nq} of ${nq} questions all-correct` }
    : { ci: [0, pct(1 - bound)], method: `exact bound, 0 of ${nq} questions` };
}

const conditions = conds.map((c) => {
  const rs = rows.filter((r) => r.condition === c);
  const counts = Object.fromEntries(LABELS.map((l) => [l, rs.filter((r) => r.j.label === l).length])) as Record<Label, number>;
  const cost = rs.reduce((s, r) => s + r.usage.input * PRICE.input + r.usage.output * PRICE.output + r.usage.cacheRead * PRICE.cacheRead + r.usage.cacheWrite * PRICE.cacheWrite, 0);
  return {
    id: c, ...CONDITIONS[c], n: rs.length, counts,
    accuracy: pct(rate("correct")(rs)), accuracyCI: ci(rs, rate("correct")).ci, accuracyCIMethod: ci(rs, rate("correct")).method,
    wrongRate: pct(rate("wrong")(rs)), wrongCI: ci(rs, rate("wrong")).ci, wrongCIMethod: ci(rs, rate("wrong")).method,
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
  const hit = rows.filter((r) => r.causes.includes(e.id));
  const wrong = hit.filter((r) => r.j.label === "wrong");
  const nonAnswer = hit.filter((r) => r.j.label !== "wrong");
  const B = rows.filter((r) => r.condition === "B");
  const sawB = B.filter((r) => e.sources.some((u) => r.seen.includes(u)));
  // "Flagged": the answer quoted the planted stale claim (regex) yet was judged correct — it named the stale source and rejected it.
  const flaggedB = B.filter((r) => r.j.label === "correct" && (r.j.regexStaleHits ?? []).some((h) => h.seededErrorId === e.id));
  const ex = wrong.find((r) => r.condition === "B") ?? wrong[0];
  const exNon = nonAnswer.find((r) => r.condition === "B") ?? nonAnswer[0];
  const byCond = (xs: typeof rows) => Object.fromEntries(conds.map((c) => [c, xs.filter((r) => r.condition === c).length]));
  return {
    ...e,
    byCondition: byCond(wrong),
    nonAnswersByCondition: byCond(nonAnswer),
    questions: [...new Set(hit.map((r) => r.questionId))],
    staleSourceRetrievedInWrongAnswers: wrong.length ? pct(wrong.filter((r) => e.sources.some((u) => r.seen.includes(u))).length / wrong.length) : null,
    seenInB: sawB.length,
    correctWhenSeenB: sawB.filter((r) => r.j.label === "correct").length,
    flaggedInB: flaggedB.length,
    status: wrong.length ? "caused_wrong" : nonAnswer.length ? "caused_non_answers" : sawB.length ? "caught" : "not_surfaced",
    example: ex ? { questionId: ex.questionId, condition: ex.condition, falseClaims: ex.j.falseClaims, answer: ex.answer } : null,
    nonAnswerExample: exNon ? { questionId: exNon.questionId, condition: exNon.condition, label: exNon.j.label, rationale: exNon.j.rationale } : null,
  };
}).sort((a, b) => {
  const t = (r: { byCondition: Record<string, number>; nonAnswersByCondition: Record<string, number> }) =>
    Object.values(r.byCondition).reduce((s, x) => s + x, 0) * 1000 + Object.values(r.nonAnswersByCondition).reduce((s, x) => s + x, 0);
  return t(b) - t(a);
});

// Headline: where did condition B's non-correct answers come from, grouped by the state of the brand's OWN site.
const brandContent = (() => {
  const B = rows.filter((r) => r.condition === "B");
  const nonCorrect = B.filter((r) => r.j.label !== "correct");
  const attributed = nonCorrect.filter((r) => r.causes.length);
  const group = (state: string) => {
    const errs = seededErrors.filter((e) => e.brandPage === state);
    const rs = attributed.filter((r) => r.causes.some((id) => errById.get(id)!.brandPage === state));
    return {
      errors: errs.map((e) => e.id),
      wrong: rs.filter((r) => r.j.label === "wrong").length,
      nonAnswers: rs.filter((r) => r.j.label !== "wrong").length,
      flagged: rootCauses.filter((rc) => rc.brandPage === state).reduce((s, rc) => s + rc.flaggedInB, 0),
      // distinct condition-B answers that retrieved at least one of this group's stale pages
      seen: B.filter((r) => errs.some((e) => e.sources.some((u) => r.seen.includes(u)))).length,
    };
  };
  const thirdParty = seededErrors.filter((e) => e.staleClaimOn === "third_party");
  return {
    nonCorrectB: nonCorrect.length,
    attributedB: attributed.length,
    stale: group("stale"), silent: group("silent"), current: group("current"),
    thirdPartyClaims: {
      errors: thirdParty.map((e) => e.id),
      wrongB: attributed.filter((r) => r.j.label === "wrong" && r.causes.some((id) => errById.get(id)!.staleClaimOn === "third_party")).length,
    },
    brandClaims: {
      errors: seededErrors.filter((e) => e.staleClaimOn === "brand").map((e) => e.id),
      wrongB: attributed.filter((r) => r.j.label === "wrong" && r.causes.some((id) => errById.get(id)!.staleClaimOn === "brand")).length,
    },
  };
})();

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
  const pairs = lines.map((l) => l.split(",")).map((c) => ({ key: c[0], condition: c[1], human: c[c.length - 1]?.trim() as Label })).filter((p) => LABELS.includes(p.human));
  if (!pairs.length) return null;
  const judged = pairs.map((p) => ({ ...p, judge: judgments.get(p.key)!.label }));
  const agree = judged.filter((p) => p.human === p.judge).length / judged.length;
  const pe = LABELS.reduce((s, l) => s + (judged.filter((p) => p.human === l).length / judged.length) * (judged.filter((p) => p.judge === l).length / judged.length), 0);
  const dis = judged.filter((p) => p.human !== p.judge);
  const byCondition = Object.fromEntries(conds.map((c) => {
    const xs = judged.filter((p) => p.condition === c);
    return [c, {
      n: xs.length, agree: xs.filter((p) => p.human === p.judge).length,
      judgeCorrect: xs.filter((p) => p.judge === "correct").length, humanCorrect: xs.filter((p) => p.human === "correct").length,
      judgeWrong: xs.filter((p) => p.judge === "wrong").length, humanWrong: xs.filter((p) => p.human === "wrong").length,
    }];
  }));
  const tKey = (p: { judge: Label; human: Label }) => `${p.judge}→${p.human}`;
  const transitions = Object.entries(Object.groupBy(dis, tKey)).map(([k, v]) => ({ judgeToHuman: k, count: v!.length, keys: v!.map((p) => p.key) })).sort((a, b) => b.count - a.count);
  return { n: judged.length, agreement: pct(agree), kappa: Math.round(((agree - pe) / (1 - pe || 1)) * 100) / 100, disagreements: dis, byCondition, transitions };
}

const out = {
  generatedAt: new Date().toISOString(), runId, config,
  disclaimer: "Bramblewood Urgent Care and all competitors are fictional. The web corpus is simulated. Only Claude was measured.",
  totals: { answers: rows.length, costUSD: Math.round(conditions.reduce((s, c) => s + c.costUSD, 0) * 100) / 100 },
  conditions, questions: questionsOut, rootCauses, brandContent, unexplainedWrong, shareOfVoice,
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
    ...conditions.map((c) => `| ${c.id}. ${c.label} | ${c.n} | ${c.counts.correct} | ${c.counts.wrong} | ${c.counts.competitor} | ${c.counts.missing} | **${c.accuracy}%** (${!c.accuracyCIMethod.startsWith("exact") ? c.accuracyCI[0] + "–" + c.accuracyCI[1] : c.accuracy === 100 ? "≥" + c.accuracyCI[0] + "%¹" : "≤" + c.accuracyCI[1] + "%¹"}) |`),
  ].join("\n");
  const exact = conditions.filter((c) => c.accuracyCIMethod.startsWith("exact"));
  const exactNote = exact.length ? `¹ ${exact.map((c) => `Condition ${c.id} ${c.accuracy === 100 ? `answered every question correctly in all ${config.trials} trials` : `answered no question correctly in any of ${config.trials} trials`}`).join("; ")}, so the bootstrap interval collapses to a single point. These bounds are exact one-sided 97.5% bounds that treat each of the ${questions.length} questions as one observation. They are not claims of ${exact.map((c) => c.accuracy + "%").join(" or ")} accuracy in general.` : "";
  const a = out.audit;
  const auditLine = a?.n
    ? `Judge vs. hand labels on ${a.n} answers: ${a.agreement}% agreement (Cohen's κ ${a.kappa}). By condition: ${conds.map((c) => `${c} ${a.byCondition[c]?.agree}/${a.byCondition[c]?.n}`).join(", ")}. The ${a.disagreements.length} disagreements: ${a.transitions.map((t) => `judge said ${t.judgeToHuman.split("→")[0]}, hand label ${t.judgeToHuman.split("→")[1]} (×${t.count})`).join("; ")}. All ${a.disagreements.length} are in condition ${conds.filter((c) => (a.byCondition[c]?.agree ?? 0) < (a.byCondition[c]?.n ?? 0)).join(" and ")}; none of the judge disagreements are in condition ${conds.filter((c) => a.byCondition[c]?.n && a.byCondition[c].agree === a.byCondition[c].n).join(" or ")}. Tables use the judge's labels.`
    : "Hand audit of judge labels: pending (see `results/runs/<run>/audit.csv`).";
  const bc = brandContent;
  const findingLine = `Where wrong answers came from: ${bc.attributedB === bc.nonCorrectB ? `all ${bc.nonCorrectB}` : `${bc.attributedB} of the ${bc.nonCorrectB}`} answers in condition B that weren't correct trace to a planted error where **the brand's own site was stale** (${bc.stale.errors.join(", ")}: ${bc.stale.wrong} wrong, ${bc.stale.nonAnswers} missing) **or silent** (${bc.silent.errors.join(", ")}: ${bc.silent.wrong} wrong, ${bc.silent.nonAnswers} missing). Stale third-party listings where the brand page was current (${bc.current.errors.join(", ")}) caused **${bc.current.wrong} wrong answers**, though those listings turned up in ${bc.current.seen} of ${B?.n} answers.`;
  const block = `<!-- RESULTS:START (generated by eval/aggregate.ts — do not edit by hand) -->
**Run \`${runId}\`** · model \`${config.model}\` (effort ${config.effort}) · ${config.trials} trials × ${questions.length} questions per condition · condition C via ${C?.mcpMode === "local" ? "the same MCP tools called in-process" : "the deployed MCP server through the Messages API MCP connector"} · total API cost $${out.totals.costUSD}

${table}

${exactNote}

${B && C ? `- Accuracy: **${B.accuracy}% → ${C.accuracy}%** with the brand's MCP server connected. Wrong answers: **${B.wrongRate}% → ${C.wrongRate}%**.
- With the server available, the model called a brand tool in ${C.brandToolUseRate}% of answers.
- ${findingLine}
- Bramblewood share of voice on discovery questions: **${sovB?.share.bramblewood ?? "–"}% → ${sovC?.share.bramblewood ?? "–"}%**.
- Top root cause in condition B: ${rootCauses[0] ? `${rootCauses[0].id}: ${rootCauses[0].summary} (${rootCauses[0].byCondition.B ?? 0} wrong answers)` : "–"}.` : ""}
- ${auditLine}
<!-- RESULTS:END -->`;
  const md = fs.readFileSync(readme, "utf8");
  if (md.includes("<!-- RESULTS:START")) fs.writeFileSync(readme, md.replace(/<!-- RESULTS:START[\s\S]*?<!-- RESULTS:END -->/, block));
}
console.log(JSON.stringify(conditions.map((c) => ({ id: c.id, n: c.n, accuracy: c.accuracy, wrong: c.wrongRate, counts: c.counts, cost: c.costUSD })), null, 1));
