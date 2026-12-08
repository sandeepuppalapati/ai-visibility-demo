// Bramblewood brand MCP server (Streamable HTTP, stateless, read-only).
// Every answer comes from data/brand.json — the same schema.org JSON-LD served at /brand.jsonld.
import { createMcpHandler } from "mcp-handler";
import { brandTools } from "@/lib/tools";

const handler = createMcpHandler(
  (server) => {
    for (const t of brandTools) {
      server.registerTool(
        t.name,
        { title: t.name, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: true } },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        async (args: any) => {
          const result = await (t.handler as (a: unknown) => Promise<unknown>)(args ?? {});
          return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
        },
      );
    }
  },
  { serverInfo: { name: "bramblewood-locations", version: "1.0.0" } },
);

export { handler as GET, handler as POST };
