// Read-only query layer over the brand's source-of-truth JSON-LD (data/brand.json).
// Used by the MCP server (src/app/api/mcp/route.ts) and by the eval's local MCP mode,
// so "what the server says" and "what the eval measures" can never drift apart.
import brandDoc from "../../data/brand.json";
import placesDoc from "../../data/places.json";

type Hours = { dayOfWeek?: string[]; opens: string; closes: string; name?: string; validFrom?: string; validThrough?: string };
type Prop = { name: string; value: unknown };
type Clinic = {
  "@type": "MedicalClinic";
  identifier: string;
  name: string;
  url: string;
  telephone: string;
  address: { streetAddress: string; addressLocality: string; addressRegion: string; postalCode: string };
  geo: { latitude: number; longitude: number };
  areaServed: string[];
  openingHoursSpecification: Hours[];
  specialOpeningHoursSpecification?: Hours[];
  availableService: { identifier: string; name: string }[];
  amenityFeature: { name: string; value: boolean }[];
  knowsLanguage: string[];
  makesOffer: { name: string; price: string; priceCurrency: string };
  additionalProperty: Prop[];
  dateModified: string;
};

const graph = (brandDoc as { "@graph": Record<string, unknown>[] })["@graph"];
export const clinics = graph.filter((n) => n["@type"] === "MedicalClinic") as unknown as Clinic[];
const places = (placesDoc as unknown as { places: Record<string, [number, number]> }).places;

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const LANG: Record<string, string> = { en: "English", es: "Spanish", am: "Amharic" };

const prop = (c: Clinic, name: string) => c.additionalProperty.find((p) => p.name === name)?.value;
const status = (c: Clinic) => (prop(c, "status") as string) ?? "open";
const fmtAddr = (c: Clinic) => `${c.address.streetAddress}, ${c.address.addressLocality}, ${c.address.addressRegion} ${c.address.postalCode}`;
const to12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  const s = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, "0")}${s}` : `${h12}${s}`;
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

export function resolveLocation(query: string): Clinic | undefined {
  const q = norm(query);
  return (
    clinics.find((c) => c.identifier === q.replace(/ /g, "-")) ??
    clinics.find((c) => norm(c.name).includes(q)) ??
    clinics.find((c) => c.areaServed.some((a) => norm(a) === q)) ??
    clinics.find((c) => q.split(" ").some((w) => w.length > 3 && norm(c.name).includes(w)))
  );
}

function weeklyHours(c: Clinic) {
  return DAYS.slice(1).concat("Sunday").map((d) => {
    const spec = c.openingHoursSpecification.find((h) => h.dayOfWeek?.includes(d));
    return { day: d, hours: spec ? `${to12(spec.opens)}–${to12(spec.closes)}` : "Closed" };
  });
}

/** Hours that apply on a specific date, honoring holiday/special hours and closures. */
export function hoursOn(c: Clinic, isoDate: string) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  const day = DAYS[date.getUTCDay()];
  const special = (c.specialOpeningHoursSpecification ?? []).find(
    (h) => h.validFrom && isoDate >= h.validFrom && (!h.validThrough || isoDate <= h.validThrough),
  );
  if (special) {
    const closed = special.opens === "00:00" && special.closes === "00:00";
    return { date: isoDate, dayOfWeek: day, open: !closed, opens: closed ? null : special.opens, closes: closed ? null : special.closes,
      display: closed ? `Closed (${special.name})` : `${to12(special.opens)}–${to12(special.closes)} (${special.name})`, special: special.name };
  }
  const spec = c.openingHoursSpecification.find((h) => h.dayOfWeek?.includes(day));
  if (!spec) return { date: isoDate, dayOfWeek: day, open: false, opens: null, closes: null, display: "Closed", special: null };
  return { date: isoDate, dayOfWeek: day, open: true, opens: spec.opens, closes: spec.closes, display: `${to12(spec.opens)}–${to12(spec.closes)}`, special: null };
}

function services(c: Clinic) {
  const out = c.availableService.map((s) => s.name);
  for (const a of c.amenityFeature) if (a.value) out.push(a.name);
  return out;
}

export function summary(c: Clinic) {
  if (status(c) === "permanently_closed") {
    const to = clinics.find((x) => x.identifier === prop(c, "patientsRedirectedTo"));
    return { id: c.identifier, name: c.name, status: "PERMANENTLY CLOSED", closedOn: prop(c, "closedOn"), formerAddress: fmtAddr(c),
      patientsDirectedTo: to ? { id: to.identifier, name: to.name, address: fmtAddr(to), phone: to.telephone } : undefined };
  }
  return { id: c.identifier, name: c.name, status: "open", address: fmtAddr(c), phone: c.telephone };
}

export function detail(c: Clinic) {
  if (status(c) === "permanently_closed") return summary(c);
  const relocatedFrom = prop(c, "relocatedFrom");
  return {
    ...summary(c),
    ...(relocatedFrom ? { note: `Relocated on ${prop(c, "relocatedOn")} from ${relocatedFrom}. The old address is no longer in use.` } : {}),
    weeklyHours: weeklyHours(c),
    upcomingHolidayHours: (c.specialOpeningHoursSpecification ?? []).map((h) => ({
      date: h.validFrom, name: h.name, hours: h.opens === "00:00" && h.closes === "00:00" ? "Closed" : `${to12(h.opens)}–${to12(h.closes)}`,
    })),
    services: c.availableService.map((s) => s.name),
    servicesNotOffered: ["On-site X-ray", "Occupational health and DOT physicals", "STI testing"].filter(
      (n) => !c.availableService.some((s) => s.name === n),
    ),
    ...(prop(c, "xRayReferral") ? { xRayReferral: prop(c, "xRayReferral") } : {}),
    amenities: c.amenityFeature.map((a) => `${a.name}: ${a.value ? "yes" : "no"}`),
    languagesSpoken: c.knowsLanguage.map((l) => LANG[l] ?? l),
    acceptedInsurance: prop(c, "acceptedInsurance"),
    minimumPatientAge: (prop(c, "minimumPatientAgeMonths") as number) >= 24 ? `${(prop(c, "minimumPatientAgeMonths") as number) / 12} years` : `${prop(c, "minimumPatientAgeMonths")} months`,
    selfPayVisitPrice: `$${c.makesOffer.price.replace(/\.00$/, "")} (base visit; tests, X-rays and procedures extra)`,
    walkIns: "Walk-ins welcome; online check-in available",
    lastUpdated: c.dateModified,
  };
}

function distanceKm(a: [number, number], b: [number, number]) {
  const R = 6371, toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]), dLon = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function findLocations(opts: { near?: string; service?: string; date?: string; time?: string }) {
  let origin: [number, number] | undefined;
  if (opts.near) {
    const q = norm(opts.near);
    const key = Object.keys(places).sort((a, b) => b.length - a.length).find((p) => q.includes(p));
    if (key) origin = places[key];
    else {
      const c = resolveLocation(opts.near);
      if (c) origin = [c.geo.latitude, c.geo.longitude];
    }
  }
  const svc = opts.service ? norm(opts.service).replace("xray", "x ray") : undefined;
  const rows = clinics.map((c) => {
    const d = origin ? Math.round(distanceKm(origin, [c.geo.latitude, c.geo.longitude]) * 0.621 * 10) / 10 : undefined;
    const closed = status(c) === "permanently_closed";
    const offers = !svc || services(c).some((s) => norm(s).includes(svc) || svc.split(" ").every((w) => norm(s).includes(w)));
    let openAtRequested: boolean | undefined;
    let hoursThatDay: string | undefined;
    if (opts.date && !closed) {
      const h = hoursOn(c, opts.date);
      hoursThatDay = h.display;
      openAtRequested = opts.time ? h.open && !!h.opens && !!h.closes && opts.time >= h.opens && opts.time < h.closes : h.open;
    }
    return { c, d, closed, offers, openAtRequested, hoursThatDay };
  });
  const matches = rows
    .filter((r) => !r.closed && r.offers && r.openAtRequested !== false)
    .sort((a, b) => (a.d ?? 0) - (b.d ?? 0))
    .map((r) => ({ ...summary(r.c), distanceMiles: r.d, ...(r.hoursThatDay ? { hoursOnRequestedDate: r.hoursThatDay } : {}) }));
  const closedNearby = rows.filter((r) => r.closed && (r.d ?? 99) < 15).map((r) => summary(r.c));
  return {
    query: opts,
    resolvedOrigin: origin ? opts.near : opts.near ? `Unknown place "${opts.near}" – showing all locations` : undefined,
    matches,
    ...(closedNearby.length ? { closedLocationsNearby: closedNearby } : {}),
  };
}

export function checkService(c: Clinic, service: string) {
  if (status(c) === "permanently_closed") return { location: summary(c), offered: false, note: "This location is permanently closed." };
  const q = norm(service).replace("xray", "x ray").replace("curbside", "car side").replace("car-side", "car side");
  const all = [...c.availableService.map((s) => ({ name: s.name, offered: true })), ...c.amenityFeature.map((a) => ({ name: a.name, offered: a.value }))];
  const hit = all.find((s) => norm(s.name).includes(q) || q.split(" ").filter((w) => w.length > 2).every((w) => norm(s.name).includes(w)));
  const offered = hit?.offered ?? false;
  const alternatives = offered ? [] : clinics.filter((x) => x !== c && status(x) !== "permanently_closed" && services(x).some((s) => norm(s).includes(q))).map(summary);
  return {
    location: { id: c.identifier, name: c.name },
    service,
    offered,
    matchedService: hit?.name ?? null,
    ...(prop(c, "xRayReferral") && q.includes("x ray") ? { referral: prop(c, "xRayReferral") } : {}),
    ...(alternatives.length ? { otherBramblewoodLocationsOffering: alternatives } : {}),
    note: hit ? undefined : `No service matching "${service}" is listed for this location. Use get_location for the full service list.`,
  };
}

export const brandMeta = {
  name: "Bramblewood Urgent Care",
  dataLastUpdated: clinics.map((c) => c.dateModified).sort().at(-1),
  selfPayVisitPrice: "$139",
  telehealth: "Video visits available 7 days, 8am–10pm",
};
