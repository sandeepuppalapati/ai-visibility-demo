// Serves the brand's source-of-truth schema.org JSON-LD so anyone can inspect what the
// MCP server and the scorer treat as ground truth.
import brand from "../../../data/brand.json";

export function GET() {
  return new Response(JSON.stringify(brand, null, 2), {
    headers: { "content-type": "application/ld+json; charset=utf-8", "access-control-allow-origin": "*" },
  });
}
