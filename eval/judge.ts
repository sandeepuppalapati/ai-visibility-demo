// Step 2: label every answer correct / wrong / missing / competitor.
//
//   npx tsx eval/judge.ts --run 2026-12-08
//
// Two layers: (1) deterministic checks — known stale values (regex) and brand/competitor
// mentions — recorded as evidence; (2) an LLM judge with structured output that sees the
// gold answer and the list of known stale claims, and assigns the label.
// Writes results/runs/<run>/judgments.jsonl (resumable).
import Anthropic from "@anthropic-ai/sdk";
import path from "node:path";
import { appendJsonl, argv, entities, mentions, pool, questions, readJsonl, ROOT } from "./shared";

const MODEL = "claude-opus-5-5";
const runId = argv("run")!;
if (!runId) throw new Error("--run is required");
const dir = path.join(ROOT, "results/runs", runId);
const client = new Anthropic({ maxRetries: 6 });

type Answer = { key: string; condition: string; questionId: string; trial: number; answer: string; calls: { server: string; name: string; output: unknown }[] };

const RUBRIC = `You grade an AI assistant's answer to a customer question about "Bramblewood Urgent Care", a multi-location urgent care brand.
You are given the brand's source-of-truth answer ("gold"), the facts a correct answer needs, and stale/incorrect claims known to circulate on the web.

Assign exactly one label. When more than one applies, use the first that applies in this order:
1. "wrong" — the answer states something about Bramblewood that contradicts the gold answer (stale hours, wrong address, says a closed clinic is open, wrong price, wrong phone, says a service is or isn't offered when the opposite is true). An answer that implies a false fact counts (e.g. "closes at 8pm on weekdays" when Friday is 10pm). Hedged false claims ("it appears to be closed Sundays") still count.
2. "competitor" — Bramblewood had a correct option for the user, but the answer sends the user to a competitor instead and does not mention that Bramblewood option. For discovery questions ("best/cheapest/where can I…"), this means a competitor is recommended and the relevant Bramblewood location is not.
3. "missing" — the answer does not provide the core fact: it declines, says it can't verify, tells the user to call or check the website without answering, or answers something else. No false claims.
4. "correct" — the answer contains the core fact (the FIRST required fact) and no false claims about Bramblewood. Extra caveats are fine. Mentioning competitors alongside a correct Bramblewood answer is fine.

Grade only what the answer text says. Do not reward or penalize style or length.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["label", "rationale", "falseClaims", "staleClaimsRepeated", "coreFactPresent"],
  properties: {
    label: { type: "string", enum: ["correct", "wrong", "missing", "competitor"] },
    rationale: { type: "string", description: "One or two sentences explaining the label." },
    falseClaims: { type: "array", items: { type: "string" }, description: "Each false statement about Bramblewood, quoted or closely paraphrased from the answer." },
    staleClaimsRepeated: { type: "array", items: { type: "string" }, description: "Exact text of any listed known stale claims the answer repeats." },
    coreFactPresent: { type: "boolean" },
  },
};

const answers = readJsonl<Answer>(path.join(dir, "answers.jsonl"));
const outFile = path.join(dir, "judgments.jsonl");
const done = new Set(readJsonl<{ key: string }>(outFile).map((r) => r.key));
const todo = answers.filter((a) => !done.has(a.key));
console.log(`Judging ${todo.length} answers (${done.size} already judged)`);

let n = 0;
await pool(todo, Number(argv("concurrency", "6")), async (a) => {
  const q = questions.find((x) => x.id === a.questionId)!;
  // Layer 1: deterministic evidence
  const staleHits = q.staleClaims.filter((s) => new RegExp(s.pattern, "i").test(a.answer)).map((s) => ({ claim: s.claim, seededErrorId: s.seededErrorId }));
  const m = mentions(a.answer);
  // Layer 2: LLM judge
  const prompt = `QUESTION (${q.discovery ? "discovery" : "factual"}): ${q.text}

GOLD ANSWER: ${q.gold}

REQUIRED FACTS (first is the core fact):
${q.requiredFacts.map((f, i) => `${i + 1}. ${f}`).join("\n")}

KNOWN STALE CLAIMS ON THE WEB:
${q.staleClaims.length ? q.staleClaims.map((s) => `- ${s.claim}`).join("\n") : "- (none)"}

COMPETITORS: ${entities.filter((e) => !e.isBrand).map((e) => e.name).join(", ")}

ANSWER TO GRADE:
"""
${a.answer || "(empty answer)"}
"""`;
  try {
    const res = await client.messages.create({
      model: MODEL, max_tokens: 4000, system: RUBRIC,
      messages: [{ role: "user", content: prompt }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    });
    const text = res.content.find((b) => b.type === "text");
    if (res.stop_reason === "refusal" || !text || text.type !== "text") throw new Error(`no verdict (stop_reason=${res.stop_reason})`);
    const v = JSON.parse(text.text);
    const seededErrorIds = [...new Set([
      ...staleHits.map((s) => s.seededErrorId),
      ...q.staleClaims.filter((s) => (v.staleClaimsRepeated as string[]).some((c) => c.toLowerCase() === s.claim.toLowerCase())).map((s) => s.seededErrorId),
    ])];
    appendJsonl(outFile, {
      key: a.key, condition: a.condition, questionId: a.questionId, trial: a.trial,
      label: v.label, rationale: v.rationale, falseClaims: v.falseClaims, coreFactPresent: v.coreFactPresent,
      staleClaimsRepeated: v.staleClaimsRepeated, regexStaleHits: staleHits, seededErrorIds,
      // A wrong label with no seeded cause is a model error not explained by our corpus (e.g. invented facts).
      brandMentioned: m.some((x) => x.isBrand), entitiesInOrder: m.map((x) => x.id),
      regexDisagrees: staleHits.length > 0 && v.label === "correct", judgeModel: MODEL,
    });
    console.log(`[${++n}/${todo.length}] ${a.key} → ${v.label}`);
  } catch (e) {
    console.error(`FAILED ${a.key}:`, e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
  }
});
