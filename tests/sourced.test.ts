import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Store } from "../src/server/store";
import { act } from "../src/server/actions";
import { inventory } from "../src/domain/planner";
import { sampleBrief } from "../src/domain/model";
import { attractions } from "../src/server/attractions";
import { placesByIds } from "../src/server/geography";
let db: Store;
beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubEnv("RIHLA_DEMO", "");
  vi.stubGlobal("fetch", async () => {
    throw Error("Offline");
  });
  db = new Store(":memory:");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  db.db.close();
});
it("does not load sample services or allow simulated commitments in regular trips", async () => {
  const w = db.current();
  expect(w.sample).toBe(false);
  expect(w.brief.commitments).toEqual([]);
  expect(w.proposal).toBeNull();
  expect(inventory(w.brief)).toEqual({
    experience: [],
    transport: [],
    stay: [],
  });
  await expect(act(db, { action: "reset", workspace: w.id })).rejects.toThrow(
    "disabled",
  );
  await expect(
    act(db, { action: "new", workspace: w.id, brief: sampleBrief }),
  ).rejects.toThrow("sample event");
  expect(db.current()).toEqual(w);
});
it("does not invent a walk for an offline town and preserves the previous proposal", async () => {
  await act(db, { action: "retry", workspace: db.current().id });
  const before = db.current();
  expect(before.proposal).toBeTruthy();
  await expect(
    act(db, {
      action: "new",
      workspace: before.id,
      brief: { ...before.brief, cities: ["Merzouga"] },
      placeIds: [2542443],
    }),
  ).rejects.toThrow("No sourced activities");
  expect(db.current().proposal).toEqual(before.proposal);
  await act(db, {
    action: "new",
    workspace: before.id,
    brief: { ...before.brief, cities: ["Merzouga", "Rabat"] },
    placeIds: [2542443, 2538475],
  });
  const w = db.current();
  expect(w.attractions?.Merzouga).toMatchObject({
    source: "Unavailable",
    places: [],
  });
  expect(w.proposal?.trip.items.every((x) => x.city === "Rabat")).toBe(true);
});
it("rechecks the exact sourced record and rejects fake admission prices at approval", async () => {
  const w = db.current();
  await act(db, { action: "retry", workspace: w.id });
  const p = db.current().proposal!;
  const first = p.trip.items.find((x) => x.cents === null)!;
  expect(first.cents).toBeNull();
  expect(p.checks.some((c) => c.code === "BUDGET")).toBe(false);
  db.mutate(w.id, (state) => {
    state.proposal!.trip.items.find((x) => x.id === first.id)!.cents = 0;
  });
  expect(() => db.decision(w.id, p.id, true)).toThrow(/matching catalog/);
  db.mutate(w.id, (state) => {
    state.proposal = p;
    state.attractions![first.city].places = [];
  });
  expect(() => db.decision(w.id, p.id, true)).toThrow(/matching catalog/);
  expect(db.current().approved).toBeNull();
});
it("shows several different Essaouira places without repeating them or scheduling over a commitment", async () => {
  const w = db.current();
  const b = {
    ...w.brief,
    cities: ["Essaouira"],
    end: "2030-06-15",
    commitments: [
      {
        ...sampleBrief.commitments[0],
        city: "Essaouira",
        date: w.brief.start,
        arriveBy: "13:00",
        start: "13:30",
        end: "15:30",
        simulated: false,
        title: "Lunch",
        venue: "Booked table",
      },
    ],
  };
  await act(db, { action: "new", workspace: w.id, brief: b });
  const state = db.current();
  const items = state.proposal!.trip.items;
  const visits = items.filter((x) => x.kind === "experience");
  expect(visits).toHaveLength(5);
  expect(new Set(visits.map((x) => x.url)).size).toEqual(5);
  expect(visits.some((x) => x.date === b.start && x.start === "14:00")).toBe(
    false,
  );
  expect(items.some((x) => x.source === "TRAVELER")).toBe(true);
  expect(state.attractions?.Essaouira.source).toBe("Wikidata snapshot");
  expect(db.rows(state.id).some((e) => e.source === "SIMULATED")).toBe(false);
});
it("validates nearby live entities and rejects missing, foreign or distant claims", async () => {
  const city = placesByIds([2542443])[0];
  const claim = (value: unknown) => [{ mainsnak: { datavalue: { value } } }];
  const ids = ["Q123", "Q124", "Q125", "Q126"];
  const result = await attractions(city, async (input) => {
    if (String(input).includes("geosearch"))
      return Response.json({
        query: {
          pages: ids.map((id) => ({
            title: "Museum",
            pageprops: { wikibase_item: id },
          })),
        },
      });
    return Response.json({
      entities: Object.fromEntries(
        ids.map((id, i) => [
          id,
          {
            id,
            labels: { en: { value: "Museum" } },
            claims: {
              P17: claim({ id: i === 1 ? "Q1" : "Q1028" }),
              P625:
                i === 3
                  ? []
                  : claim({
                      latitude: i === 2 ? 0 : city.lat,
                      longitude: city.lng,
                    }),
            },
          },
        ]),
      ),
    });
  });
  expect(result.source).toBe("Wikidata");
  expect(result.places.map((p) => p.id)).toEqual(["Q123"]);
});
