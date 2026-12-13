import type { CityPlace } from "../domain/geography";
import { directDistance } from "../domain/geography";
import type { VisitGuide, VisitGuides, VisitListing } from "../domain/model";
import saved from "../../data/visit-guides.json";

type Query = {
  redirects?: { from: string; to: string }[];
  pages?: {
    title: string;
    revisions?: { revid: number; slots: { main: { content: string } } }[];
  }[];
};

// Accept only plain listing fields. Never render wikitext or follow external URLs.
function clean(value: string | undefined, limit: number) {
  const text = value?.trim().replace(/\s+/g, " ").replace(/&amp;/g, "&");
  if (!text || text.length > limit || /[\[\]{}<>]|https?:|^[?—-]+$/i.test(text))
    return undefined;
  return text;
}
export function parseGuide(
  query: Query,
  city: CityPlace,
): VisitGuide | undefined {
  const title =
    query.redirects?.find((r) => r.from === city.name)?.to ?? city.name;
  const rev = query.pages?.find((page) => page.title === title)?.revisions?.[0];
  if (!rev || !Number.isSafeInteger(rev.revid) || rev.revid <= 0) return;
  const entries: VisitListing[] = [];
  const source = rev.slots.main.content.replace(/<!--[\s\S]*?-->/g, "");
  for (const m of source.matchAll(
    /\{\{\s*(see|do|listing)\s*\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}/gi,
  )) {
    const fields: Record<string, string> = {};
    for (const param of m[2].split("|")) {
      const match = param.match(/^\s*([a-z]+)\s*=\s*([\s\S]*)$/i);
      if (match) fields[match[1].toLowerCase()] = match[2].trim();
    }
    if (m[1].toLowerCase() === "listing" && !/^(do|see)$/i.test(fields.type))
      continue;
    const name = clean(fields.name, 120);
    const hours = clean(fields.hours, 220);
    const price = clean(fields.price, 240);
    if (!name || (!hours && !price)) continue;
    const wikidata = /^Q\d+$/.test(fields.wikidata)
      ? fields.wikidata
      : undefined;
    const lat = Number(fields.lat),
      lng = Number(fields.long);
    const located = Boolean(
      fields.lat && fields.long && Number.isFinite(lat) && Number.isFinite(lng),
    );
    if (located && directDistance(city, { lat, lng }) > 5) continue;
    if (!located && !wikidata) continue;
    const updated = /^\d{4}-\d{2}(-\d{2})?$/.test(fields.lastedit)
      ? fields.lastedit
      : undefined;
    if (
      entries.some((x) =>
        wikidata ? x.wikidata === wikidata : x.name === name,
      )
    )
      continue;
    entries.push({
      name,
      hours,
      price,
      wikidata,
      updated,
      ...(located ? { lat, lng } : {}),
    });
    if (entries.length >= 50) break;
  }
  return { title, revision: rev.revid, source: "Wikivoyage", entries };
}

const cache = new Map<number, { until: number; guide?: VisitGuide }>();
export async function visitGuides(
  cities: CityPlace[],
  fetcher: typeof fetch = fetch,
): Promise<VisitGuides> {
  const result: VisitGuides = {};
  const missing = cities.filter((city) => {
    const hit = fetcher === fetch ? cache.get(city.id) : undefined;
    if (!hit || hit.until <= Date.now()) return true;
    if (hit.guide) result[city.id] = hit.guide;
    return false;
  });
  if (!missing.length) return result;
  let query: Query | undefined;
  try {
    const params = new URLSearchParams({
      action: "query",
      prop: "revisions",
      rvprop: "content|ids",
      rvslots: "main",
      titles: [...new Set(missing.map((c) => c.name))].join("|"),
      redirects: "1",
      format: "json",
      formatversion: "2",
    });
    const response = await fetcher(
      "https://en.wikivoyage.org/w/api.php?" + params,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
        headers: { "User-Agent": "RihlaTravel/1.0 (Morocco travel planner)" },
      },
    );
    if (response.ok) query = (await response.json()).query;
  } catch {
    /* Offline or rate limited. The saved revision stays explicitly labelled. */
  }
  for (const city of missing) {
    let guide: VisitGuide | undefined;
    try {
      if (query) guide = parseGuide(query, city);
    } catch {
      /* Malformed guide */
    }
    if (!guide) guide = (saved as VisitGuides)[city.id];
    if (guide) result[city.id] = guide;
    if (fetcher === fetch) {
      if (cache.size >= 128) cache.delete(cache.keys().next().value!);
      cache.set(city.id, {
        guide,
        until: Date.now() + (guide?.source === "Wikivoyage" ? 3600000 : 60000),
      });
    }
  }
  return result;
}
