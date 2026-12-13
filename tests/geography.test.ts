import { expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { act } from "../src/server/actions";
import { Store } from "../src/server/store";
import { sampleBrief } from "../src/domain/model";
import { unpricedServices } from "../src/domain/catalog";
import { activityFact } from "../src/domain/attractions";
import { attractions } from "../src/server/attractions";
import { validate } from "../src/domain/planner";
import { directRoute, hubIds, placeLabels } from "../src/domain/geography";
import {
  localSearch,
  measureRoute,
  placesByIds,
  searchCities,
} from "../src/server/geography";

const stops = placesByIds([hubIds.Tangier, 2557055]);
const offline: typeof fetch = async () => {
  throw Error("Offline");
};
it("resolves real Moroccan cities, small towns and alternate spellings without a provider", async () => {
  expect(stops[1]).toMatchObject({
    name: "Asilah",
    lat: 35.46522,
    lng: -6.03415,
  });
  expect(localSearch("Casa")[0].id).toBe(hubIds.Casablanca);
  expect(localSearch("طنجة")[0].id).toBe(hubIds.Tangier);
  const found = await searchCities("Fès", offline);
  expect(found.provider).toBe("GeoNames directory");
  expect(found.places[0].id).toBe(2548885);
});
it("merges geocoding hits once and filters out foreign and unverified IDs", async () => {
  const found = await searchCities("Asilah", async (url) => {
    expect(new URL(String(url)).searchParams.get("countryCode")).toBe("MA");
    return Response.json({
      results: [
        { id: 2557055, country_code: "MA", feature_code: "PPL" },
        { id: hubIds.Rabat, country_code: "XX", feature_code: "PPL" },
        { id: hubIds.Marrakech, country_code: "MA", feature_code: "ADM1" },
        { id: 1, country_code: "MA", feature_code: "PPL" },
      ],
    });
  });
  expect(found.provider).toBe("Open-Meteo + GeoNames");
  expect(found.places.filter((p) => p.id === 2557055)).toHaveLength(1);
  expect(
    found.places.some((p) =>
      [1, hubIds.Rabat, hubIds.Marrakech].includes(p.id),
    ),
  ).toBe(false);
});
it("uses OSRM meters and longitude-first geometry for an ordered driving route", async () => {
  const coords = stops.map((p) => [p.lng, p.lat]);
  const result = await measureRoute(stops, async (url) => {
    expect(String(url)).toContain(coords.map((p) => p.join(",")).join(";"));
    return Response.json({
      code: "Ok",
      routes: [
        {
          legs: [{ distance: 48532 }],
          geometry: { type: "LineString", coordinates: coords },
        },
      ],
    });
  });
  expect(result).toEqual({
    mode: "road",
    totalKm: 48.532,
    legsKm: [48.532],
    path: stops.map((p) => [p.lat, p.lng]),
  });
});
it("labels provider failures and invalid leg counts as straight-line distances", async () => {
  const fallback = directRoute(stops);
  expect(fallback.totalKm).toBeGreaterThan(35);
  expect(fallback.totalKm).toBeLessThan(45);
  expect(await measureRoute(stops, offline)).toEqual(fallback);
  expect(
    await measureRoute(stops, async () =>
      Response.json({
        code: "Ok",
        routes: [
          {
            legs: [],
            geometry: {
              type: "LineString",
              coordinates: [
                [0, 1],
                [1, 0],
              ],
            },
          },
        ],
      }),
    ),
  ).toEqual(fallback);
  expect(await measureRoute(stops.slice(0, 1), offline)).toMatchObject({
    legsKm: [],
    totalKm: 0,
  });
});
it("preserves small-town activities after restart and omits unavailable services", async () => {
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubGlobal("fetch", offline);
  const directory = mkdtempSync(join(tmpdir(), "rihla-places-"));
  const path = join(directory, "trip.sqlite");
  let db = new Store(path);
  try {
    const current = db.current();
    const brief = {
      ...sampleBrief,
      cities: placeLabels(stops),
      commitments: [],
    };
    await expect(
      act(db, {
        action: "new",
        workspace: current.id,
        brief,
        placeIds: [2557055, hubIds.Tangier],
      }),
    ).rejects.toThrow(/names must match/);
    expect(db.current().id).toBe(current.id);
    await act(db, {
      action: "new",
      workspace: current.id,
      brief,
      placeIds: stops.map((p) => p.id),
    });
    db.db.close();
    db = new Store(path);
    expect(db.view()).toMatchObject({
      routePlaces: stops,
      approved: null,
      version: 0,
    });
    const proposal = db.current().proposal!;
    expect(
      proposal.trip.items.some(
        (item) =>
          item.kind === "experience" &&
          item.city === "Asilah" &&
          item.source === "SNAPSHOT" &&
          item.cents === null,
      ),
    ).toBe(true);
    expect(
      proposal.trip.items.filter(
        (item) =>
          item.city === "Asilah" && ["transport", "stay"].includes(item.kind),
      ),
    ).toHaveLength(0);
    db.decision(db.current().id, proposal.id, true);
    expect(db.current().version).toBe(1);
    expect(() => placesByIds([1])).toThrow();
    expect(() => placesByIds([2557055, 2557055])).toThrow();
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    db.db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
it("plans all seven activity days on the saved Tangier to Essaouira route", async () => {
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubGlobal("fetch", offline);
  const db = new Store(":memory:");
  try {
    const brief = {
      ...sampleBrief,
      cities: ["Tangier", "Casablanca", "Marrakech", "Essaouira"],
      budget: 6000,
      commitments: [],
    };
    const w = db.create(brief, false, [2530335, 2553604, 2542997, 2549263]);
    await act(db, { action: "retry", workspace: w.id });
    const trip = db.view().proposal!.trip;
    const activities = trip.items.filter((i) => i.kind === "experience");
    expect(new Set(activities.map((i) => i.date)).size).toBe(7);
    expect(
      activities.every((i) => activityFact(i, db.view().attractions)?.place.id),
    ).toBe(true);
    expect(
      unpricedServices(brief)
        .filter((g) => g.kind === "transport")
        .map((g) => g.title),
    ).toEqual([
      "Tangier → Casablanca",
      "Casablanca → Marrakech",
      "Marrakech → Essaouira",
    ]);
    expect(
      unpricedServices(brief).filter((g) => g.kind === "stay"),
    ).toHaveLength(6);
    expect(activities).toHaveLength(18);
    expect(activities.some((x) => x.cents !== null && x.cents > 0)).toBe(true);
    expect(activities.some((x) => x.cents === null)).toBe(true);
    expect(new Set(activities.map((i) => i.url)).size).toBe(18);
    expect(
      trip.items.every(
        (i) =>
          i.source === "SNAPSHOT" &&
          (i.cents === null || i.visit?.unit === i.cents),
      ),
    ).toBe(true);
    expect(
      validate(trip, [], null, db.view().attractions).every(
        (check) => check.ok,
      ),
    ).toBe(true);
    expect(validate(trip, []).some((c) => c.code === "EVIDENCE" && !c.ok)).toBe(
      true,
    );
    db.decision(w.id, db.view().proposal!.id, true);
    expect(db.view().approved?.items).toEqual(trip.items);
  } finally {
    db.db.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
it("uses the verified snapshot offline and rejects foreign or distant records", async () => {
  const tangier = stops[0];
  expect((await attractions(tangier, offline)).places[0].id).toBe("Q5595107");
  const record = (id: string, country: string, lat: number) => ({
    id,
    labels: { en: { value: "Museum" } },
    claims: {
      P17: [{ mainsnak: { datavalue: { value: { id: country } } } }],
      P625: [
        {
          mainsnak: {
            datavalue: { value: { latitude: lat, longitude: -5.81 } },
          },
        },
      ],
    },
  });
  const result = await attractions(tangier, async () =>
    Response.json({
      entities: {
        Q5595107: record("Q5595107", "Q1", 35.78),
        Q468574: record("Q468574", "Q1028", 28),
      },
    }),
  );
  expect(result.source).toBe("Wikidata snapshot");
});
it("resolves four-city workspaces created before place IDs were stored", () => {
  const db = new Store(":memory:");
  try {
    const w = db.current();
    delete w.placeIds;
    db.save(w);
    expect(db.view().routePlaces.map((p) => p.id)).toEqual(
      sampleBrief.cities.map((city) => hubIds[city]),
    );
  } finally {
    db.db.close();
  }
});
