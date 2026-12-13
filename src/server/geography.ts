import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import {
  directRoute,
  guideIds,
  hubIds,
  maxStops,
  placeLabels,
  type CityPlace,
  type RouteMeasure,
} from "../domain/geography";

type RecordRow = [number, string, string, number, number, number, string[]];
const normalize = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const hubNames = new Map(
  Object.entries(hubIds).map(([name, id]) => [id, name]),
);
function loadDirectory() {
  const raw = JSON.parse(
    gunzipSync(
      readFileSync(join(process.cwd(), "data/morocco-places.json.gz")),
    ).toString("utf8"),
  ) as { regions: Record<string, string>; records: RecordRow[] };
  const byId = new Map<number, CityPlace>();
  const entries = raw.records.map(
    ([id, original, region, lat, lng, pop, aliases]) => {
      const place = {
        id,
        name: hubNames.get(id) ?? original,
        region: raw.regions[region] ?? "",
        lat,
        lng,
      };
      const names = [
        ...new Set(
          [
            place.name,
            original,
            ...aliases,
            ...(id === hubIds.Casablanca ? ["Casa"] : []),
          ]
            .map(normalize)
            .filter(Boolean),
        ),
      ];
      byId.set(id, place);
      return { place, names, pop };
    },
  );
  return { byId, entries };
}
let directory: ReturnType<typeof loadDirectory> | undefined;
const records = () => (directory ??= loadDirectory());
export function placesByIds(ids: number[]) {
  if (
    ids.length < 1 ||
    ids.length > maxStops ||
    new Set(ids).size !== ids.length
  )
    throw new Error("Choose distinct destination stops.");
  return ids.map((id) => {
    const place = records().byId.get(id);
    if (!place)
      throw new Error(
        "Unknown Moroccan destination. Select a city from search.",
      );
    return place;
  });
}
export function placesByNames(names: string[], savedIds?: number[]) {
  if (savedIds?.length === names.length) {
    const found = placesByIds(savedIds);
    if (placeLabels(found).every((n, i) => n === names[i])) return found;
  }
  return names.map((name) => {
    if (Object.hasOwn(guideIds, name)) return placesByIds([guideIds[name]])[0];
    const needle = normalize(name);
    const exact = records().entries.filter((e) => e.names.includes(needle));
    if (exact.length !== 1)
      throw new Error(
        "Select " + name + " from city search to identify the exact place.",
      );
    return exact[0].place;
  });
}
export function localSearch(query: string, limit = 8) {
  const needle = normalize(query);
  if (!needle) return [];
  const hits: { p: CityPlace; rank: number; pop: number }[] = [];
  for (const e of records().entries) {
    const rank = e.names.some((n) => n === needle)
      ? 0
      : e.names[0].startsWith(needle)
        ? 1
        : e.names.some((n) => n.startsWith(needle))
          ? 2
          : 3;
    if (rank < 3) hits.push({ p: e.place, rank, pop: e.pop });
  }
  return hits
    .sort((a, b) => a.rank - b.rank || b.pop - a.pop || a.p.id - b.p.id)
    .slice(0, limit)
    .map((e) => e.p);
}
const liveResult = z.object({
  results: z
    .array(
      z.object({
        id: z.number().int(),
        country_code: z.string(),
        feature_code: z.string(),
      }),
    )
    .optional(),
});
type SearchResult = {
  places: CityPlace[];
  provider: "Open-Meteo + GeoNames" | "GeoNames directory";
};
const searchCache = new Map<string, { at: number; result: SearchResult }>();
export async function searchCities(
  query: string,
  fetcher: typeof fetch = fetch,
): Promise<SearchResult> {
  const q = query.trim(),
    key = q.toLowerCase();
  if (q.length < 2 || q.length > 80)
    return { places: [], provider: "GeoNames directory" };
  const cached = searchCache.get(key);
  if (fetcher === fetch && cached && Date.now() - cached.at < 300000)
    return cached.result;
  const local = localSearch(q);
  let result: SearchResult = { places: local, provider: "GeoNames directory" };
  try {
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
    url.search = new URLSearchParams({
      name: q,
      count: "12",
      countryCode: "MA",
      language: "en",
      format: "json",
    }).toString();
    const res = await fetcher(url, {
      signal: AbortSignal.timeout(2200),
      cache: "no-store",
    });
    if (!res.ok) throw Error();
    const ids = (liveResult.parse(await res.json()).results ?? [])
      .filter(
        (p) => p.country_code === "MA" && p.feature_code.startsWith("PPL"),
      )
      .map((p) => p.id);
    const live = ids
      .map((id) => records().byId.get(id))
      .filter((p): p is CityPlace => Boolean(p));
    const best = local.filter((p) => normalize(p.name) === normalize(q));
    const unique = new Map<number, CityPlace>();
    for (const p of [...best, ...live, ...local]) unique.set(p.id, p);
    result = {
      places: [...unique.values()].slice(0, 8),
      provider: "Open-Meteo + GeoNames",
    };
  } catch {
    /* The attributed local extract provides searchable places offline. */
  }
  if (fetcher === fetch) {
    if (searchCache.size >= 256)
      searchCache.delete(searchCache.keys().next().value!);
    searchCache.set(key, { at: Date.now(), result });
  }
  return result;
}
const routeSchema = z.object({
  code: z.literal("Ok"),
  routes: z
    .array(
      z.object({
        legs: z.array(
          z.object({ distance: z.number().finite().nonnegative() }),
        ),
        geometry: z.object({
          type: z.literal("LineString"),
          coordinates: z
            .array(
              z.tuple([
                z.number().min(-180).max(180),
                z.number().min(-90).max(90),
              ]),
            )
            .min(2),
        }),
      }),
    )
    .min(1),
});
const routeCache = new Map<string, { at: number; result: RouteMeasure }>();
const pending = new Map<string, Promise<RouteMeasure>>();
let lastRequest = 0;
export async function measureRoute(
  stops: CityPlace[],
  fetcher: typeof fetch = fetch,
): Promise<RouteMeasure> {
  const direct = directRoute(stops);
  if (stops.length < 2) return direct;
  const key = stops.map((p) => p.id).join(",");
  const cached = routeCache.get(key);
  if (
    fetcher === fetch &&
    cached &&
    Date.now() - cached.at < (cached.result.mode === "road" ? 86400000 : 15000)
  )
    return cached.result;
  if (fetcher === fetch && pending.has(key)) return pending.get(key)!;
  const request = async (): Promise<RouteMeasure> => {
    try {
      if (fetcher === fetch) {
        const scheduled = Math.max(Date.now(), lastRequest + 1050);
        if (scheduled - Date.now() > 2500) return direct;
        lastRequest = scheduled;
        await new Promise((r) =>
          setTimeout(r, Math.max(0, scheduled - Date.now())),
        );
      }
      const path = stops.map((p) => p.lng + "," + p.lat).join(";");
      const res = await fetcher(
        "https://routing.openstreetmap.de/routed-car/route/v1/driving/" +
          path +
          "?overview=simplified&geometries=geojson&steps=false",
        {
          signal: AbortSignal.timeout(6500),
          headers: { "User-Agent": "Rihla Morocco travel workspace/0.1" },
          cache: "no-store",
        },
      );
      if (!res.ok) throw Error();
      const r = routeSchema.parse(await res.json()).routes[0];
      if (r.legs.length !== stops.length - 1) throw Error();
      const legsKm = r.legs.map((l) => l.distance / 1000);
      return {
        mode: "road",
        legsKm,
        totalKm: legsKm.reduce((a, b) => a + b, 0),
        path: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      };
    } catch {
      return direct;
    }
  };
  const job = request();
  if (fetcher !== fetch) return job;
  pending.set(key, job);
  try {
    const result = await job;
    if (routeCache.size >= 128)
      routeCache.delete(routeCache.keys().next().value!);
    routeCache.set(key, { at: Date.now(), result });
    return result;
  } finally {
    pending.delete(key);
  }
}
