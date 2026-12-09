# If I built this as a product

_One page. A product hypothesis built on a weekend prototype, not a roadmap. Everything about customers below is to be validated; see [FEEDBACK.md](FEEDBACK.md)._

## The problem in one sentence

Customers now ask AI assistants "is it open Sunday?" and "where should I go?". Multi-location brands can't see what those assistants answer, can't tell why an answer is wrong, and can't prove that fixing their data changed anything.

## Buyer and user

- **Buyer:** the VP or Director who owns digital presence or local marketing at a multi-location brand (healthcare networks, retail, banking, restaurants, home services, roughly 50 to 5,000 locations). They already pay to keep listings accurate, and their budget question this year is "what about AI?"
- **User:** the local-marketing or operations manager who fixes the data. Today they find out an assistant was wrong when a patient shows up at a closed clinic.
- **Champion inside the account:** the person who has to report on "AI visibility" upward and has no number to report.

## The decision it drives

**Which data fixes to make first, and whether those fixes reached the assistants.** The root-cause view turns "AI gets us wrong" into a ranked list. From the prototype run (condition B, 90 answers; see the README Results block):

- *The brand's own 2024 pricing post, never updated → 10 wrong answers about the self-pay price* (E07).
- *The brand's own 2025 holiday post, still live → 5 wrong answers about Christmas Day* (E03).
- *Brand insurance page silent on Medicaid, an old forum thread says no → 5 wrong answers* (E06).
- *Relocated clinic whose new address the brand never published → 10 answers that wouldn't give an address* (E08).

Every fix has an owner, a source and an expected effect. That gives you a fix list and a before/after to show.

**The pattern that matters for the product:** every one of those causes is the brand's *own* content, stale or missing. In the same run, five stale third-party listings contradicted a brand page that was current (Sunday hours, Friday hours, minimum age, a closed clinic, a phone number). They turned up in 52 of the 90 answers and produced 0 wrong answers; it usually flagged or ignored them. Where the brand's site said nothing, a third-party claim could fill the gap (E06). So the first fix list is the brand's own site, before the directories. This is one model on an authored corpus, so it's a hypothesis to test on real brands, not a result.

## The one metric

**AI answer accuracy:** the share of a brand's high-intent location questions that a set of major assistants answers correctly, measured on a fixed, versioned question set and weighted by how often customers ask each question.

- **Guardrail:** the *wrong-answer rate*, because one confidently wrong answer ("open Christmas Day") does more damage than a missing one.
- **Diagnostic, not the goal:** share of voice on discovery questions. It is what executives will ask about, but it moves only when accuracy moves.

## What I'd build next, in order

1. **Real questions, real assistants.** Seed each brand's question set from search-console queries, call-center reasons and "People also ask". Measure ChatGPT, Gemini, Perplexity, Google AI Overviews and Claude, each through the surface customers actually use. Re-run weekly, track variance, and publish confidence intervals.
2. **Change-triggered monitoring.** When a location's hours, status or services change in the source of truth, re-ask the affected questions and alert while the assistants still give the old answer: *"You changed Arlington's Sunday hours 6 days ago; 3 of 5 assistants still say closed."*
3. **Root cause → one-click fix.** Link each wrong answer to the stale source behind it, and route the fix to where it lives: a listing update, a page to republish, a post to retire.
4. **Distribution, measured.** Publish the brand's data in every form assistants consume: schema.org on location pages, feeds, an MCP endpoint, llms.txt. Then *measure which channel actually moved accuracy for which assistant.* This prototype's headline is that structured data fixes answers once it reaches the assistant, but nothing makes assistants find it yet. That pipe is the product. The second finding (wrong answers start with the brand's own stale or missing pages) says what has to flow through it first.
5. **Per-location scorecards** for regional and franchise managers. Accuracy is a location-level operations metric, not just a brand-level marketing one.

## Risks and how I'd retire them

| Risk | Mitigation |
|---|---|
| Assistant answers are non-deterministic | Multiple trials per question, confidence intervals, trend lines instead of single runs |
| A model judging a model | Gold answers come from structured data; deterministic checks first; publish agreement with periodic human audits |
| Measurement cost at 5,000 locations | Sample questions per location, stratify by risk, re-run only what changed (item 2) |
| "Fixing" data doesn't move assistants | That is exactly what item 4 measures, and the honest answer is a feature, not a failure |
| Attribution to revenue | Start with operational harm (wrong hours or status for a healthcare location) before claiming pipeline |

## What I'd want to learn in the first 30 days

- Which question categories customers actually ask assistants per vertical. Do hours and status dominate, as I'd guess?
- Whether buyers trust an LLM-judged accuracy number, and what audit evidence earns that trust.
- Which assistant surfaces already pick up structured brand data, and how quickly after a change.
