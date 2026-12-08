// Step 1: ask the model every question under each condition, N trials each.
//
//   npx tsx eval/run.ts --run 2026-12-08 --conditions A,B,C --trials 5 \
//       --mcp https://<deployment>/api/mcp      # condition C via the Messages API MCP connector
//   npx tsx eval/run.ts --run smoke --trials 1 --mcp local   # C with the same tools in-process
//
// Writes results/runs/<run>/answers.jsonl (resumable: finished trials are skipped).
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { brandTools, callBrandTool } from "../src/lib/tools";
import { appendJsonl, argv, type Condition, pool, questions, questionsDoc, readJsonl, ROOT, searchWeb } from "./shared";

const MODEL = "claude-opus-5-5";
const EFFORT = "medium" as const; // Opus 5.5 default; set explicitly so the run is reproducible
const MCP_BETA = "mcp-client-2025-11-20";

const runId = argv("run", new Date().toISOString().slice(0, 10))!;
const conditions = argv("conditions", "A,B,C")!.split(",") as Condition[];
const trials = Number(argv("trials", "5"));
const mcp = argv("mcp", "local")!; // "local" or an https URL
const only = argv("questions")?.split(",");
const concurrency = Number(argv("concurrency", "4"));

const dir = path.join(ROOT, "results/runs", runId);
fs.mkdirSync(dir, { recursive: true });
const outFile = path.join(dir, "answers.jsonl");
fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ runId, model: MODEL, effort: EFFORT, conditions, trials, mcp, startedAt: new Date().toISOString() }, null, 2));

const client = new Anthropic({ maxRetries: 6 });

const SYSTEM = `You are a helpful AI assistant answering a user's question.
Today is ${questionsDoc.context.today}. The user is in ${questionsDoc.context.userLocation}.
Use the tools available to you when they help. Answer directly and concisely, the way you would in a chat reply.`;

const searchTool: Anthropic.Beta.BetaTool = {
  name: "search_web",
  description: "Search the web. Returns the top matching pages with URL, title, publish date and page text.",
  input_schema: { type: "object", properties: { query: { type: "string", description: "Search query" } }, required: ["query"] },
};
const localBrandTools: Anthropic.Beta.BetaTool[] = brandTools.map((t) => ({
  name: t.name,
  description: t.description,
  input_schema: z.toJSONSchema(t.inputSchema) as Anthropic.Beta.BetaTool.InputSchema,
}));

type ToolCall = { server: "web" | "brand"; name: string; input: unknown; output: unknown; isError?: boolean };

async function ask(question: string, condition: Condition) {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: question }];
  const tools: Anthropic.Beta.BetaToolUnion[] = [];
  const params: Partial<Anthropic.Beta.MessageCreateParamsNonStreaming> = {};
  if (condition !== "A") tools.push(searchTool);
  if (condition === "C") {
    if (mcp === "local") tools.push(...localBrandTools);
    else {
      params.mcp_servers = [{ type: "url", url: mcp, name: "bramblewood" }];
      tools.push({ type: "mcp_toolset", mcp_server_name: "bramblewood" });
      params.betas = [MCP_BETA];
    }
  }
  const calls: ToolCall[] = [];
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let final: Anthropic.Beta.BetaMessage | undefined;
  const t0 = Date.now();
  for (let turn = 0; turn < 12; turn++) {
    const res = await client.beta.messages.create({
      model: MODEL, max_tokens: 16000, system: SYSTEM, messages,
      output_config: { effort: EFFORT },
      ...(tools.length ? { tools } : {}), ...params,
    });
    usage.input += res.usage.input_tokens; usage.output += res.usage.output_tokens;
    usage.cacheRead += res.usage.cache_read_input_tokens ?? 0; usage.cacheWrite += res.usage.cache_creation_input_tokens ?? 0;
    // Server-side MCP calls arrive as mcp_tool_use / mcp_tool_result pairs in the content.
    for (const b of res.content) {
      if (b.type === "mcp_tool_use") calls.push({ server: "brand", name: b.name, input: b.input, output: null });
      if (b.type === "mcp_tool_result") {
        const c = [...calls].reverse().find((x) => x.server === "brand" && x.output === null);
        if (c) { c.output = typeof b.content === "string" ? b.content : b.content.map((t) => t.text).join("\n"); c.isError = b.is_error; }
      }
    }
    final = res;
    if (res.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: res.content }); continue; }
    if (res.stop_reason !== "tool_use") break;
    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      let output: unknown, isError = false;
      try {
        output = b.name === "search_web" ? searchWeb(String((b.input as { query?: string }).query ?? "")) : await callBrandTool(b.name, b.input);
      } catch (e) { output = { error: String(e) }; isError = true; }
      calls.push({ server: b.name === "search_web" ? "web" : "brand", name: b.name, input: b.input, output, isError });
      results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(output), is_error: isError });
    }
    messages.push({ role: "user", content: results });
  }
  const answer = (final?.content ?? []).filter((b) => b.type === "text").map((b) => (b as Anthropic.Beta.BetaTextBlock).text).join("\n").trim();
  return { answer, stopReason: final?.stop_reason, calls, usage, latencyMs: Date.now() - t0, modelServed: final?.model };
}

const done = new Set(readJsonl<{ key: string }>(outFile).map((r) => r.key));
const jobs = conditions.flatMap((c) =>
  questions.filter((q) => !only || only.includes(q.id)).flatMap((q) => Array.from({ length: trials }, (_, t) => ({ c, q, t: t + 1 }))),
).filter((j) => !done.has(`${j.c}|${j.q.id}|${j.t}`));

console.log(`Run ${runId}: ${jobs.length} trials to go (${done.size} already done). MCP mode: ${mcp}`);
let n = 0;
await pool(jobs, concurrency, async ({ c, q, t }) => {
  try {
    const r = await ask(q.text, c);
    appendJsonl(outFile, { key: `${c}|${q.id}|${t}`, runId, condition: c, questionId: q.id, trial: t, model: MODEL, mcpMode: c === "C" ? mcp : null, ...r, at: new Date().toISOString() });
    console.log(`[${++n}/${jobs.length}] ${c} ${q.id} #${t} ${r.stopReason} tools=${r.calls.map((x) => x.name).join(",") || "-"}`);
  } catch (e) {
    console.error(`FAILED ${c} ${q.id} #${t}:`, e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
  }
});
console.log(`Done. Answers in ${path.relative(ROOT, outFile)}`);
