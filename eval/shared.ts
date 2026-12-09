// Shared loaders, the simulated web search (BM25 over data/corpus), and small helpers.
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

export type StaleClaim = { claim: string; pattern: string; seededErrorId: string };
export type Question = {
  id: string; category: string; text: string; gold: string; requiredFacts: string[];
  staleClaims: StaleClaim[]; discovery?: boolean;
};
export type SeededError = {
  id: string; kind: string; summary: string; truth: string; sources: string[];
  staleClaimOn: "brand" | "third_party"; // where the false claim is published
  brandPage: "stale" | "silent" | "current"; // the brand's own site for this fact
  brandPageNote: string;
};
export type Condition = "A" | "B" | "C";

export const questionsDoc = readJson<{ context: { today: string; userLocation: string }; questions: Question[] }>("data/questions.json");
export const questions = questionsDoc.questions;
export const seededErrors = readJson<{ errors: SeededError[] }>("data/seeded-errors.json").errors;
export const entities = (() => {
  const c = readJson<{ brand: { id: string; name: string; aliases: string[] }; competitors: { id: string; name: string; aliases: string[] }[] }>("data/competitors.json");
  return [{ ...c.brand, isBrand: true }, ...c.competitors.map((x) => ({ ...x, isBrand: false }))];
})();

export const CONDITIONS: Record<Condition, { label: string; description: string }> = {
  A: { label: "Model only", description: "No tools. What the model knows on its own (a floor: the brand is fictional)." },
  B: { label: "Messy web", description: "A web search tool over a 29-page simulated web with seeded stale/conflicting sources." },
  C: { label: "Web + brand MCP", description: "Same web search, plus the brand's MCP server serving its schema.org source of truth." },
};

// ---------- corpus + BM25 ----------
export type Doc = { id: string; url: string; title: string; source_type: string; published: string; body: string };
export const corpus: Doc[] = fs
  .readdirSync(path.join(ROOT, "data/corpus"))
  .filter((f) => f.endsWith(".md"))
  .sort()
  .map((f) => {
    const raw = fs.readFileSync(path.join(ROOT, "data/corpus", f), "utf8");
    const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!m) throw new Error(`Bad front matter in ${f}`);
    const meta = Object.fromEntries(m[1].split("\n").map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
    return { id: f.replace(/\.md$/, ""), url: meta.url, title: meta.title, source_type: meta.source_type, published: meta.published, body: m[2].trim() };
  });

const tok = (s: string) => s.toLowerCase().replace(/x-ray/g, "xray").match(/[a-z0-9$]+/g) ?? [];
const STOP = new Set("the a an and or of to in on at for is are be it its my i me can do does what where which how near this that with you your there any".split(" "));
const docTokens = corpus.map((d) => tok(`${d.title} ${d.title} ${d.body}`));
const avgLen = docTokens.reduce((s, t) => s + t.length, 0) / docTokens.length;
const df = new Map<string, number>();
for (const t of docTokens) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1);

export function searchWeb(query: string, k = 5) {
  const q = [...new Set(tok(query).filter((w) => !STOP.has(w)))];
  const N = corpus.length, k1 = 1.2, b = 0.75;
  const scored = corpus.map((d, i) => {
    const t = docTokens[i];
    let s = 0;
    for (const w of q) {
      const f = t.filter((x) => x === w).length;
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * t.length) / avgLen)));
    }
    return { d, s };
  });
  return scored
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map(({ d }) => ({ url: d.url, title: d.title, published: d.published, content: d.body }));
}

// ---------- helpers ----------
export function argv(name: string, def?: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
}
export const readJsonl = <T>(p: string): T[] =>
  fs.existsSync(p) ? fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T) : [];
export const appendJsonl = (p: string, row: unknown) => fs.appendFileSync(p, JSON.stringify(row) + "\n");

export async function pool<T>(items: T[], n: number, fn: (x: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i], i); }
  }));
}

export function mentions(text: string) {
  const lower = text.toLowerCase();
  return entities
    .map((e) => {
      const idx = [e.name, ...e.aliases].map((n) => lower.indexOf(n.toLowerCase())).filter((i) => i >= 0);
      return { id: e.id, isBrand: e.isBrand, first: idx.length ? Math.min(...idx) : -1 };
    })
    .filter((m) => m.first >= 0)
    .sort((a, b) => a.first - b.first);
}

// Opus 5.5 list prices, USD per token
export const PRICE = { input: 4 / 1e6, output: 20 / 1e6, cacheRead: 0.2 / 1e6, cacheWrite: 5 / 1e6 };
