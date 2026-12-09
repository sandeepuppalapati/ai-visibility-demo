"use client";
import { useState } from "react";
import type { CondId, ConditionResult, Label, QuestionResult, Results, RootCause } from "@/lib/results-types";

const REPO = "https://github.com/sandeepuppalapati/ai-visibility-demo";

// Labels are states, so they use the status palette — always paired with an icon and text.
// Order keeps green and red apart; "wrong" also carries a hatch texture.
const LABELS: { id: Label; name: string; icon: string; color: string; hatch?: boolean; dark?: boolean }[] = [
  { id: "correct", name: "Correct", icon: "✓", color: "var(--good)" },
  { id: "missing", name: "Missing / no answer", icon: "–", color: "var(--neutral)" },
  { id: "competitor", name: "Competitor named instead", icon: "↪", color: "var(--serious)", dark: true },
  { id: "wrong", name: "Wrong", icon: "✕", color: "var(--critical)", hatch: true },
];
const L = Object.fromEntries(LABELS.map((l) => [l.id, l])) as Record<Label, (typeof LABELS)[number]>;
const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"]; // fixed order: brand first, then competitors

type Tip = { x: number; y: number; text: string } | null;

// Bootstrap interval, or an exact one-sided bound when every question had the same outcome (see methods).
const ciText = (c: ConditionResult) =>
  !c.accuracyCIMethod?.startsWith("exact") ? `${c.accuracyCI[0]}–${c.accuracyCI[1]}%`
    : c.accuracy === 100 ? `≥${c.accuracyCI[0]}%*` : `≤${c.accuracyCI[1]}%*`;
const wrongB = (r: RootCause) => r.byCondition.B ?? 0;
const missB = (r: RootCause) => r.nonAnswersByCondition?.B ?? 0;
const PAGE: Record<RootCause["brandPage"], string> = { stale: "Stale", silent: "Silent", current: "Current" };

export default function Dashboard({ data }: { data: Results }) {
  const [tip, setTip] = useState<Tip>(null);
  if (data.status === "pending") return <Pending />;
  const cond = (id: CondId) => data.conditions.find((c) => c.id === id);
  const A = cond("A"), B = cond("B"), C = cond("C");
  const sovB = data.shareOfVoice.B, sovC = data.shareOfVoice.C;
  const causesHit = data.rootCauses.filter((r) => wrongB(r) + missB(r) > 0).length;
  const bc = data.brandContent;
  const showTip = (e: React.MouseEvent, text: string) => setTip({ x: e.clientX + 14, y: e.clientY + 14, text });

  return (
    <>
      <div className="banner">
        <b>Fictional demo.</b> Bramblewood Urgent Care, its competitors and the web pages are invented to exercise the method. No real business is measured.
      </div>
      <main className="wrap">
        <h1>Does AI get your brand right?</h1>
        <p className="lede">
          We asked an AI assistant {data.questions.length} everyday customer questions about a multi-location brand, {data.config.trials} times each,
          scored every answer against the brand&apos;s own schema.org data, and traced each wrong answer to the stale web source behind it.
          Then we gave the assistant the brand&apos;s data directly, through an MCP server, and asked again.
        </p>
        <p className="sub" style={{ marginTop: 6 }}>
          Model <span className="mono">{data.config.model}</span> · {data.totals.answers} answers · run {data.runId} ·{" "}
          <a href="#method">method &amp; caveats</a> · <a href={REPO}>source</a>
        </p>

        {B && C && (
          <div className="tiles">
            <Tile label="Answers correct" from={B.accuracy} to={C.accuracy} unit="%" goodWhenUp
              note={`Messy web → web + brand MCP · 95% CI ${ciText(B)} → ${ciText(C)}`} />
            <Tile label="Answers stating something false" from={B.wrongRate} to={C.wrongRate} unit="%" goodWhenUp={false} note="Stale hours, old address, closed clinic shown as open…" />
            {sovB && sovC && (
              <Tile label="Brand share of voice (discovery questions)" from={sovB.share.bramblewood} to={sovC.share.bramblewood} unit="%" goodWhenUp
                note="Share of brand mentions in 'best / where / cheapest' answers" />
            )}
            <div className="tile">
              <div className="label">Root causes traced</div>
              <div className="value">{causesHit}<span className="from"> / {data.rootCauses.length}</span></div>
              <div className="delta sub">planted inconsistencies behind at least one wrong or missing answer</div>
            </div>
          </div>
        )}

        <div className="insight">
          <b>The headline isn&apos;t the score. It&apos;s the pipe.</b>
          {B && C ? <>With the brand&apos;s data in reach, the assistant called it in {C.brandToolUseRate}% of answers and false statements went from {B.wrongRate}% to {C.wrongRate}%. </> : null}
          But assistants don&apos;t discover a brand&apos;s MCP server on their own today. In this demo it is wired in by hand.
          <b style={{ display: "inline", fontSize: "inherit" }}> How authoritative brand data reaches AI assistants is the real gap</b>, and that is the product opportunity.
          {bc && (
            <p style={{ margin: "10px 0 0" }}>
              <b style={{ display: "inline", fontSize: "inherit" }}>And the errors start at home.</b>{" "}
              {bc.attributedB === bc.nonCorrectB ? `All ${bc.nonCorrectB}` : `${bc.attributedB} of the ${bc.nonCorrectB}`} answers with the messy web that weren&apos;t correct trace to a fact the brand&apos;s own site had stale ({bc.stale.errors.join(", ")}: {bc.stale.wrong} wrong)
              or never published ({bc.silent.errors.join(", ")}: {bc.silent.wrong} wrong, {bc.silent.nonAnswers} missing).
              Where the brand&apos;s page was current, stale third-party listings ({bc.current.errors.join(", ")}) caused {bc.current.wrong} wrong answers, though they turned up in {bc.current.seen} of {B?.n} answers.
            </p>
          )}
        </div>

        {/* Outcome by condition */}
        <section className="card">
          <h2>How every answer was scored</h2>
          <p className="sub">Each bar is all answers in one condition ({data.config.trials} trials × {data.questions.length} questions). Hover a segment for counts.</p>
          <Legend />
          <div className="bars">
            {data.conditions.map((c) => (
              <div className="barrow" key={c.id}>
                <div className="name">{c.id}. {c.label}<small>{c.description}</small></div>
                <div className="stack" role="img" aria-label={`${c.label}: ${LABELS.map((l) => `${c.counts[l.id]} ${l.name}`).join(", ")}`}>
                  {LABELS.filter((l) => c.counts[l.id] > 0).map((l) => {
                    const p = (c.counts[l.id] / c.n) * 100;
                    return (
                      <div key={l.id} className={`seg${l.hatch ? " hatch" : ""}`} style={{ width: `${p}%`, background: l.color, color: l.dark ? "#0b0b0b" : "#fff" }}
                        onMouseMove={(e) => showTip(e, `${c.label} · ${l.name}: ${c.counts[l.id]} of ${c.n} (${Math.round(p)}%)`)} onMouseLeave={() => setTip(null)}>
                        {p >= 9 ? `${l.icon} ${Math.round(p)}%` : ""}
                      </div>
                    );
                  })}
                </div>
                <div className="val"><b>{c.accuracy}%</b> correct<small>95% CI {ciText(c)}</small></div>
              </div>
            ))}
          </div>
          <details className="tableview"><summary>Table view</summary>
            <table className="t"><thead><tr><th>Condition</th><th>Answers</th>{LABELS.map((l) => <th key={l.id}>{l.name}</th>)}<th>Accuracy</th><th>Brand tool used</th><th>Avg tool calls</th></tr></thead>
              <tbody>{data.conditions.map((c) => (
                <tr key={c.id}><td>{c.id}. {c.label}</td><td className="num">{c.n}</td>{LABELS.map((l) => <td className="num" key={l.id}>{c.counts[l.id]}</td>)}
                  <td className="num">{c.accuracy}% ({ciText(c)})</td><td className="num">{c.brandToolUseRate}%</td><td className="num">{c.avgToolCalls}</td></tr>))}
              </tbody></table>
          </details>
          {data.conditions.some((c) => c.accuracyCIMethod?.startsWith("exact")) && (
            <p className="k">* {data.conditions.filter((c) => c.accuracyCIMethod?.startsWith("exact")).map((c) => c.id).join(" and ")}: every question had the same outcome in all {data.config.trials} trials, so the bootstrap gives no interval. Shown instead is an exact one-sided 97.5% bound that treats each of the {data.questions.length} questions as one observation.</p>
          )}
          {A && <p className="k">Condition A is a floor, not a finding: the brand is fictional, so a model with no tools cannot know it.</p>}
        </section>

        {/* Root causes */}
        <section className="card">
          <h2>Why answers were wrong: root causes</h2>
          <p className="sub">
            Each row is an inconsistency planted in the simulated web, the kind real brands accumulate across directories, old posts and listicles.
            &ldquo;Brand&apos;s own page&rdquo; is what the brand&apos;s site said about the same fact. Counts are answers in each condition.
          </p>
          <p className="k only-narrow">Scroll the table sideways →</p>
          <div className="scrollx">
            <table className="t rc">
              <thead><tr><th>Stale source</th><th>Brand&apos;s own page</th><th>Truth (brand data)</th><th className="num">Wrong · web</th><th className="num">Missing · web</th><th className="num">Wrong · web + MCP</th><th>What happened</th></tr></thead>
              <tbody>
                {data.rootCauses.map((r) => (
                  <tr key={r.id}>
                    <td><b>{r.id}</b> {r.summary}<div className="k">{r.sources.map((s) => <div key={s} className="mono">{s.replace("https://", "")}</div>)}</div></td>
                    <td><b>{PAGE[r.brandPage]}</b><div className="k">{r.brandPageNote}</div></td>
                    <td>{r.truth}</td>
                    <td className="num">{wrongB(r)}</td>
                    <td className="num">{missB(r)}</td>
                    <td className="num">{r.byCondition.C ?? 0}</td>
                    <td>
                      {r.example?.falseClaims[0] ? <q>{r.example.falseClaims[0]}</q>
                        : missB(r) > 0 ? <span>Missing: the model wouldn&apos;t commit to a fact the brand&apos;s own site never stated.</span>
                        : r.seenInB > 0 ? <span>Caught: the model flagged or ignored this stale source<div className="k">seen in {r.seenInB} answers · named and rejected in {r.flaggedInB}</div></span>
                        : <span className="sub">Never retrieved</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="k">
            Wrong answers with no planted cause (the model invented or misread something): web {data.unexplainedWrong.B ?? 0}, web + MCP {data.unexplainedWrong.C ?? 0}.
            Missing answers are attributed to a planted error when that error&apos;s stale page was among the pages the model retrieved.
          </p>
        </section>

        {/* Question grid */}
        <QuestionGrid questions={data.questions} conds={data.conditions.map((c) => c.id)} condNames={Object.fromEntries(data.conditions.map((c) => [c.id, c.label]))} />

        {/* Share of voice */}
        {sovB && sovC && (
          <section className="card">
            <h2>Share of voice on discovery questions</h2>
            <p className="sub">
              “Best urgent care near Dupont Circle?”, “Open Sunday evening near Navy Yard?”… Share of all brand-name mentions in {sovB.answers} answers per condition.
              Mentions of the fictional brand and its three fictional competitors only.
            </p>
            <div className="legend">{data.entities.map((e, i) => <span key={e.id}><i className="sw" style={{ background: SERIES[i] }} />{e.name}{e.isBrand ? " (brand)" : ""}</span>)}</div>
            <div className="bars">
              {(["B", "C"] as CondId[]).map((id) => {
                const s = data.shareOfVoice[id]!;
                return (
                  <div className="barrow" key={id}>
                    <div className="name">{id}. {cond(id)?.label}</div>
                    <div className="stack">
                      {data.entities.filter((e) => s.share[e.id] > 0).map((e) => {
                        const i = data.entities.indexOf(e);
                        return (
                          <div key={e.id} className="seg" style={{ width: `${s.share[e.id]}%`, background: SERIES[i], color: i === 3 || i === 2 ? "#0b0b0b" : "#fff" }}
                            onMouseMove={(ev) => showTip(ev, `${e.name}: ${s.share[e.id]}% of mentions · named in ${s.mentionedIn[e.id]}% of answers · recommended first in ${s.recommendedFirst[e.id]}%`)} onMouseLeave={() => setTip(null)}>
                            {s.share[e.id] >= 12 ? `${Math.round(s.share[e.id])}%` : ""}
                          </div>
                        );
                      })}
                    </div>
                    <div className="val"><b>{s.share.bramblewood}%</b> brand<small>first pick in {s.recommendedFirst.bramblewood}%</small></div>
                  </div>
                );
              })}
            </div>
            <details className="tableview"><summary>Table view</summary>
              <table className="t"><thead><tr><th>Entity</th>{(["B", "C"] as CondId[]).map((id) => <th key={id} className="num">{id}: share · named in · first</th>)}</tr></thead>
                <tbody>{data.entities.map((e) => (
                  <tr key={e.id}><td>{e.name}</td>{(["B", "C"] as CondId[]).map((id) => { const s = data.shareOfVoice[id]!; return <td key={id} className="num">{s.share[e.id]}% · {s.mentionedIn[e.id]}% · {s.recommendedFirst[e.id]}%</td>; })}</tr>))}
                </tbody></table>
            </details>
          </section>
        )}

        {/* Method */}
        <section className="card" id="method">
          <h2>Method &amp; caveats</h2>
          <div className="cols">
            <div>
              <h3 style={{ marginTop: 10 }}>What was measured</h3>
              <ul className="plain sub">
                <li><b>Source of truth:</b> 8 locations as schema.org <span className="mono">MedicalClinic</span> JSON-LD (<a href="/brand.jsonld">view it</a>): hours, holiday hours, services, insurance, languages, status.</li>
                <li><b>Questions:</b> {data.questions.length} customer-style questions (hours, services, policy, status, discovery), written for this demo.</li>
                <li><b>Conditions:</b> A, no tools. B, a search tool over a 29-page simulated web with 10 planted inconsistencies. C, the same search plus the brand&apos;s MCP server (<span className="mono">/api/mcp</span>, 5 read-only tools){C?.mcpMode && C.mcpMode !== "local" ? ", connected through the Messages API MCP connector" : ""}. Same prompt in every condition; nothing tells the model which source to trust.</li>
                <li><b>Scoring:</b> one label per answer, first that applies: wrong → competitor instead → missing → correct. Deterministic checks flag known stale values and brand names; a Claude judge with structured output assigns the label against the gold answer.{data.audit?.n ? <> Judge agreed with hand labels on {data.audit.agreement}% of {data.audit.n} audited answers (κ {data.audit.kappa}): {(Object.entries(data.audit.byCondition) as [CondId, { n: number; agree: number }][]).map(([id, v]) => `${id} ${v.agree}/${v.n}`).join(", ")}. {data.audit.transitions.reduce((s, t) => s + t.count, 0)} disagreements ({data.audit.transitions.map((t) => `judge ${t.judgeToHuman.replace("→", ", hand ")} ×${t.count}`).join("; ")}), in condition {(Object.entries(data.audit.byCondition) as [CondId, { n: number; agree: number }][]).filter(([, v]) => v.agree < v.n).map(([id]) => id).join(" and ")} only. Charts use the judge&apos;s labels.</> : " Hand audit of judge labels: pending."}</li>
                <li><b>Uncertainty:</b> 95% intervals from a bootstrap over questions (trials of one question are not independent). Where every question had the same outcome, an exact one-sided bound over the {data.questions.length} questions instead (marked *).</li>
              </ul>
            </div>
            <div>
              <h3 style={{ marginTop: 10 }}>What it does not show</h3>
              <ul className="plain sub">
                <li>Only Claude was measured, not ChatGPT, Gemini, Perplexity or Google AI Overviews.</li>
                <li>With no tools (condition A), {A?.counts.competitor ?? 0} answers recommended real local providers instead of the fictional brand. Share of voice only counts the fictional names, so those aren&apos;t in it.</li>
                <li>The web is authored, not crawled. The planted error rate (~40% of facts have a conflicting source) is a design choice, so the absolute numbers describe this corpus. The method and the root-cause view are the product.</li>
                <li>Condition C assumes the assistant can reach the brand&apos;s data. Today that wiring is manual, which is the point of the headline above.</li>
                <li>Run cost: ${data.totals.costUSD} in API usage. Generated {new Date(data.generatedAt).toISOString().slice(0, 10)}.</li>
              </ul>
            </div>
          </div>
        </section>
        <p className="k" style={{ marginTop: 20 }}>{data.disclaimer} Not affiliated with any company. <a href={REPO}>Code, data and README</a>.</p>
      </main>
      {tip && <div className="tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
    </>
  );
}

function Tile({ label, from, to, unit, goodWhenUp, note }: { label: string; from: number; to: number; unit: string; goodWhenUp: boolean; note: string }) {
  const d = Math.round((to - from) * 10) / 10;
  const good = goodWhenUp ? d > 0 : d < 0;
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className="value"><span className="from">{from}{unit} → </span>{to}{unit}</div>
      <div className={`delta ${d === 0 ? "sub" : good ? "up-good" : "down-bad"}`}>{d > 0 ? "▲" : d < 0 ? "▼" : "•"} {Math.abs(d)} pts</div>
      <div className="k">{note}</div>
    </div>
  );
}

function Legend() {
  return (
    <div className="legend">
      {LABELS.map((l) => (
        <span key={l.id}><i className={`sw${l.hatch ? " seg hatch" : ""}`} style={{ background: l.color }} />{l.icon} {l.name}</span>
      ))}
    </div>
  );
}

function Chip({ label }: { label: Label }) {
  const l = L[label];
  return <span className="chip" style={{ background: l.color, color: l.dark ? "#0b0b0b" : "#fff" }}>{l.icon} {l.name}</span>;
}

function QuestionGrid({ questions, conds, condNames }: { questions: QuestionResult[]; conds: CondId[]; condNames: Record<string, string> }) {
  const [sel, setSel] = useState<{ q: string; c: CondId } | null>({ q: questions[0].id, c: conds.includes("B") ? "B" : conds[0] });
  const q = questions.find((x) => x.id === sel?.q);
  const cell = q && sel ? q.cells[sel.c] : undefined;
  return (
    <section className="card">
      <h2>Question by question</h2>
      <p className="sub">Each cell shows the most common label and how many of the trials got it right. Click a cell to read every answer, the tools it used and the sources it saw.</p>
      <Legend />
      <div className="grid" role="table">
        <div className="hd">Question</div>
        {conds.map((c) => <div className="hd" key={c} style={{ textAlign: "center" }}>{c}. {condNames[c]}</div>)}
        {questions.map((qq) => (
          <Row key={qq.id} q={qq} conds={conds} sel={sel} onSel={setSel} />
        ))}
      </div>
      {q && cell && sel && (
        <div className="drawer" aria-live="polite">
          <h3>{q.text} <span className="sub">· {sel.c}. {condNames[sel.c]}</span></h3>
          <p className="k"><b>Brand data says:</b> {q.gold}</p>
          {cell.trials.map((t) => (
            <div className="trial" key={t.trial}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <b className="sub">Trial {t.trial}</b> <Chip label={t.label} />
                {t.seededErrorIds.length > 0 && <span className="k" style={{ marginTop: 0 }}>root cause {t.seededErrorIds.join(", ")}</span>}
              </div>
              <pre>{t.answer || "(no answer text)"}</pre>
              <div className="k"><b>Judge:</b> {t.rationale}</div>
              {t.toolCalls.length > 0 && (
                <div className="k"><b>Tools:</b> {t.toolCalls.map((tc, i) => (
                  <span key={i} className="mono">{i ? " → " : ""}{tc.server === "brand" ? "🏷 " : "🔎 "}{tc.name}({JSON.stringify(tc.input)})</span>))}</div>
              )}
              {t.sourcesRetrieved.length > 0 && <div className="k"><b>Pages seen:</b> {t.sourcesRetrieved.map((u) => u.replace("https://", "")).join(" · ")}</div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Row({ q, conds, sel, onSel }: { q: QuestionResult; conds: CondId[]; sel: { q: string; c: CondId } | null; onSel: (s: { q: string; c: CondId }) => void }) {
  return (
    <>
      <div className="q" role="rowheader"><small>{q.id} · {q.category}</small>{q.text}</div>
      {conds.map((c) => {
        const cell = q.cells[c];
        if (!cell) return <div key={c} />;
        const l = L[cell.majority];
        const isSel = sel?.q === q.id && sel.c === c;
        return (
          <button key={c} className={`cell${isSel ? " sel" : ""}${l.hatch ? " seg hatch" : ""}`} style={{ background: l.color, color: l.dark ? "#0b0b0b" : "#fff", borderRadius: 6 }}
            onClick={() => onSel({ q: q.id, c })} aria-label={`${q.id} condition ${c}: mostly ${l.name}, ${cell.counts.correct} of ${cell.n} correct`}>
            <span>{l.icon} {l.name.split(" ")[0]}</span>
            <span className="n">{cell.counts.correct}/{cell.n} correct</span>
          </button>
        );
      })}
    </>
  );
}

function Pending() {
  return (
    <main className="wrap">
      <h1>Does AI get your brand right?</h1>
      <p className="lede">The evaluation hasn&apos;t been run yet. Once <span className="mono">eval/aggregate.ts</span> writes <span className="mono">results/latest.json</span>, this page shows the measured results.</p>
      <p className="sub" style={{ marginTop: 10 }}>Meanwhile: <a href="/brand.jsonld">the brand&apos;s source-of-truth JSON-LD</a> · MCP server at <span className="mono">/api/mcp</span> · <a href={REPO}>source</a></p>
    </main>
  );
}
