// The brand MCP server's tools, defined once. The route handler registers these with
// mcp-handler; the eval can also call them in-process ("local MCP" mode) with identical
// names, descriptions and schemas.
import { z } from "zod";
import { brandMeta, checkService, clinics, detail, findLocations, hoursOn, resolveLocation, summary } from "./brand";

const SOURCE = `Official data published by Bramblewood Urgent Care from its location database (last updated ${brandMeta.dataLastUpdated}).`;

const notFound = (q: string) => ({
  error: `No Bramblewood location matches "${q}".`,
  knownLocations: clinics.map((c) => ({ id: c.identifier, name: c.name })),
});

export const brandTools = [
  {
    name: "list_locations",
    description: `List every Bramblewood Urgent Care location with status (open or permanently closed), address and phone. ${SOURCE}`,
    inputSchema: z.object({}),
    handler: async () => ({ brand: brandMeta, locations: clinics.map(summary) }),
  },
  {
    name: "find_locations",
    description: `Find open Bramblewood Urgent Care locations near a neighborhood or city in the DC area, optionally filtered by a service (e.g. "x-ray", "stitches", "car-side check-in", "DOT physicals") and by being open on a date/time. Results are sorted by distance. ${SOURCE}`,
    inputSchema: z.object({
      near: z.string().optional().describe("Neighborhood or city, e.g. 'Dupont Circle', 'Navy Yard', 'Arlington'"),
      service: z.string().optional().describe("Service or amenity keyword"),
      date: z.string().optional().describe("ISO date YYYY-MM-DD to check opening hours"),
      time: z.string().optional().describe("24h time HH:MM; requires date"),
    }),
    handler: async (a: { near?: string; service?: string; date?: string; time?: string }) => findLocations(a),
  },
  {
    name: "get_location",
    description: `Full details for one Bramblewood location: current address, phone, weekly hours, upcoming holiday hours, services offered and not offered, amenities, languages spoken, accepted insurance (including Medicaid), minimum patient age and self-pay price. ${SOURCE}`,
    inputSchema: z.object({ location: z.string().describe("Location id or name, e.g. 'bethesda' or 'Old Town Alexandria'") }),
    handler: async (a: { location: string }) => {
      const c = resolveLocation(a.location);
      return c ? detail(c) : notFound(a.location);
    },
  },
  {
    name: "get_hours",
    description: `Opening hours for a Bramblewood location on a specific date, including holiday hours and closures. ${SOURCE}`,
    inputSchema: z.object({
      location: z.string().describe("Location id or name"),
      date: z.string().describe("ISO date YYYY-MM-DD"),
    }),
    handler: async (a: { location: string; date: string }) => {
      const c = resolveLocation(a.location);
      if (!c) return notFound(a.location);
      const s = summary(c);
      if (s.status !== "open") return s;
      return { location: s, ...hoursOn(c, a.date) };
    },
  },
  {
    name: "check_service",
    description: `Check whether a Bramblewood location offers a service or amenity (e.g. "x-ray", "stitches", "car-side check-in", "DOT physicals", "pediatric care"), and which other Bramblewood locations do if it doesn't. ${SOURCE}`,
    inputSchema: z.object({ location: z.string(), service: z.string() }),
    handler: async (a: { location: string; service: string }) => {
      const c = resolveLocation(a.location);
      return c ? checkService(c, a.service) : notFound(a.location);
    },
  },
] as const;

export type BrandTool = (typeof brandTools)[number];

export async function callBrandTool(name: string, input: unknown) {
  const t = brandTools.find((x) => x.name === name);
  if (!t) throw new Error(`Unknown tool ${name}`);
  const parsed = t.inputSchema.parse(input ?? {});
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (t.handler as (a: any) => Promise<unknown>)(parsed);
}
