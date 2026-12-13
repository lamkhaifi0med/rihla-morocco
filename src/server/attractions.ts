import references from "../../data/visitor-references.json";
import { z } from "zod";
import snapshot from "../../data/landmarks.json";
import cityIndex from "../../data/landmark-index.json";
import { directDistance, type CityPlace } from "../domain/geography";
import type { AttractionSet, Landmark } from "../domain/model";

const headers = {
  "User-Agent": "RihlaTravel/1.0 (Morocco trip planning demo)",
};
const landmarkSchema = z.object({
  id: z.string().regex(/^Q\d+$/),
  name: z.string().trim().min(1).max(150),
  description: z.string().max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
const touristSite =
  /\b(museum|monument|fortress|garden|mosque|palace|medina|tower|square|synagogue|gallery|beach|kasbah|park|heritage site|cathedral|market|waterfall|ramparts?|fort|gate|ruins|harbou?r|port|lighthouse|mausoleum|cave|madrasa|botanical gardens|fortifications|citadel|archaeological site|hammam|zoo|theatre|aquarium|sou[kq]|old town|historic district|church|walls|landmark)\b/i;
// Exclude a museum under renovation and articles about events or lost sites.
const excluded = new Set(["Q3855723"]);
const irrelevant =
  /\b(former (?:mosque|church|synagogue|museum)|destroyed|demolished|defunct|disused|ruined|nonexistent|battle|siege|attack|bombing|explosion|massacre|person|born|football|railway station|industrial|container port|airport|proposed|planned|film|album|military base)\b/i;
const referenceIds: Record<number, string[]> = {
  2530335: ["Q5595107", "Q468574"],
  2553604: ["Q41346", "Q12192689", "Q2405581"],
  2549263: ["Q11858823", "Q55264662", "Q15921409"],
};
const relevant = (p: Landmark, city: CityPlace) => {
  const text = p.name + " " + p.description;
  return (
    !excluded.has(p.id) &&
    directDistance(city, p) <= 5 &&
    !irrelevant.test(text) &&
    (referenceIds[city.id]?.includes(p.id) || touristSite.test(text))
  );
};
const snapshots: Record<string, { retrievedAt: string; ids: string[] }> =
  cityIndex;
const records: Record<string, Landmark> = snapshot;
const cache = new Map<number, { expires: number; result: AttractionSet }>();
const pending = new Map<number, Promise<AttractionSet>>();

async function wikimedia(
  host: string,
  params: Record<string, string>,
  fetcher: typeof fetch,
  signal: AbortSignal,
) {
  const url =
    "https://" +
    host +
    "/w/api.php?" +
    new URLSearchParams({ ...params, format: "json" });
  const res = await fetcher(url, { headers, signal, cache: "no-store" });
  if (!res.ok) throw new Error("Wikimedia returned HTTP " + res.status);
  return res.json();
}
async function nearbyIds(
  city: CityPlace,
  fetcher: typeof fetch,
  signal: AbortSignal,
) {
  const result = await wikimedia(
    "en.wikipedia.org",
    {
      action: "query",
      formatversion: "2",
      generator: "geosearch",
      ggsradius: "5000",
      ggscoord: city.lat + "|" + city.lng,
      ggslimit: "75",
      prop: "pageprops|description",
      ppprop: "wikibase_item",
    },
    fetcher,
    signal,
  );
  const ids: string[] = [];
  for (const p of result.query?.pages ?? []) {
    const id = p.pageprops?.wikibase_item;
    if (/^Q\d+$/.test(id) && touristSite.test(p.title + " " + p.description))
      ids.push(id);
  }
  return ids.slice(0, 30);
}
async function retrieve(
  city: CityPlace,
  fetcher: typeof fetch,
): Promise<AttractionSet> {
  const saved = snapshots[city.id];
  const keys = [...(referenceIds[city.id] ?? []), ...(saved?.ids ?? [])];
  const offline = (saved?.ids ?? [])
    .map((key) => records[key])
    .filter((p) => p && relevant(p, city));
  const signal = AbortSignal.timeout(8000);
  try {
    const nearby =
      offline.length >= 7
        ? []
        : await nearbyIds(city, fetcher, signal).catch(() => []);
    const ids = [...new Set([...keys, ...nearby])]
      .filter((id) => !excluded.has(id))
      .slice(0, 40);
    if (ids.length) {
      const data = await wikimedia(
        "www.wikidata.org",
        {
          action: "wbgetentities",
          ids: ids.join("|"),
          props: "labels|descriptions|claims",
          languages: "en|fr",
        },
        fetcher,
        signal,
      );
      const places: Landmark[] = [];
      for (const id of ids) {
        const entity = data.entities?.[id];
        const value = (property: string) =>
          entity?.claims?.[property]?.[0]?.mainsnak?.datavalue?.value;
        const coords = value("P625");
        if (value("P17")?.id !== "Q1028" || entity.id !== id) continue;
        const result = landmarkSchema.safeParse({
          id,
          name: entity.labels?.en?.value ?? entity.labels?.fr?.value,
          description: entity.descriptions?.en?.value ?? "",
          lat: coords?.latitude,
          lng: coords?.longitude,
        });
        if (result.success && relevant(result.data, city))
          places.push(result.data);
      }
      if (places.length)
        return {
          source: "Wikidata",
          retrievedAt: new Date().toISOString(),
          places,
        };
    }
  } catch {
    /* Keep the last verified snapshot when Wikimedia is unavailable. */
  }
  return {
    source: offline.length ? "Wikidata snapshot" : "Unavailable",
    retrievedAt: saved?.retrievedAt,
    places: offline,
  };
}
async function withReferences(city: CityPlace, fetcher: typeof fetch) {
  const result = await retrieve(city, fetcher);
  const matches = Object.fromEntries(
    Object.entries(references).filter(([id]) =>
      result.places.some((p) => p.id === id),
    ),
  );
  return Object.keys(matches).length
    ? { ...result, references: matches }
    : result;
}
export async function attractions(
  city: CityPlace,
  fetcher: typeof fetch = fetch,
): Promise<AttractionSet> {
  if (fetcher !== fetch) return withReferences(city, fetcher);
  const saved = cache.get(city.id);
  if (saved && saved.expires > Date.now()) return saved.result;
  const existing = pending.get(city.id);
  if (existing) return existing;
  const task = withReferences(city, fetcher);
  pending.set(city.id, task);
  try {
    const result = await task;
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(city.id, {
      result,
      expires: Date.now() + (result.source === "Wikidata" ? 3600000 : 60000),
    });
    return result;
  } finally {
    pending.delete(city.id);
  }
}
