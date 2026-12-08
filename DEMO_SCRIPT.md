# 2-minute demo video script

Record at 1280×800, browser at 100% zoom, dashboard in light mode. Read every number on screen from the **live dashboard** or the README Results block. The `[brackets]` below are where those numbers go. Don't round them differently from the page.

| Time | On screen | Say |
|---|---|---|
| **0:00–0:15** | Dashboard top: title and fictional-demo banner | "When a customer asks an AI assistant whether your clinic is open on Christmas, does it get it right? I built a way to measure that for a multi-location brand, trace every wrong answer to its cause, and test the fix. The brand here is fictional; the method is the point." |
| **0:15–0:35** | Scroll to *How every answer was scored* and hover the B bar | "Eighteen everyday questions, five times each, under three conditions. With only a messy web to search (old directory listings, last year's holiday post, a competitor's listicle), the assistant was right [B accuracy]% of the time and stated something false in [B wrong rate]% of answers." |
| **0:35–1:00** | *Why answers were wrong*: point at the top two rows | "Every wrong answer traces to a source. The top cause: [top root cause, e.g. a directory still showing the old Friday hours], behind [n] wrong answers. That turns 'AI is wrong about us' into a fix list with owners." |
| **1:00–1:20** | *Question by question*: click a red cell in column B, then the same row in column C | "Here's one question. On the messy web it repeats the stale listing. With the brand's MCP server connected, it called the brand's own data and got it right. The server is generated from schema.org JSON-LD, the same file the scorer uses as ground truth." |
| **1:20–1:40** | Tiles at top, then *Share of voice* | "Overall: [B accuracy]% → [C accuracy]% correct, false answers [B wrong]% → [C wrong]%. Brand share of voice on 'best' and 'where' questions went from [B SoV]% to [C SoV]%. Stale data doesn't just produce wrong facts. It hands recommendations to competitors." |
| **1:40–2:00** | The blue *headline* callout | "The real finding: structured brand data fixes answers once the assistant can reach it, but assistants don't discover a brand's MCP server today. I wired it in by hand. How authoritative brand data reaches AI assistants, and proving it did, is the product gap I'd want to work on. Code, data and method are in the repo." |

**Before recording:**
- Confirm the run ID and the numbers match the README.
- Close other tabs.
- Have the B→C drill-down cell picked in advance; one whose B trials are mostly wrong reads best.
