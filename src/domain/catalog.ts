import type { Brief, City, Item, AttractionSet } from "./model";
import { visitHours, entryRate } from "./visit-rules";
import { visitorInfo, wikidataUrl } from "./attractions";
import { allDates } from "./model";

import { isHub } from "./geography";

import { clock } from "./time";
import { demoMeals, demoVisits } from "./simulation";
export function outline(b: Brief) {
  const dates = allDates(b);
  if (
    new Set(b.cities).size !== b.cities.length ||
    dates.length < b.cities.length
  )
    throw new Error("Allow at least one day per distinct destination.");
  for (const c of b.commitments) {
    if (
      !b.cities.includes(c.city) ||
      !dates.includes(c.date) ||
      c.arriveBy > c.start ||
      c.end <= c.start
    )
      throw new Error(
        "Check the protected commitment’s city, dates and arrival window.",
      );
  }
  // Reserve dates required by commitments, then divide free days along the requested route.
  const n = b.cities.length;
  const memo = new Map<string, number[] | null>();
  function assign(i: number, previous: number): number[] | null {
    if (i === dates.length) return previous === n - 1 ? [] : null;
    const key = i + "/" + previous;
    if (memo.has(key)) return memo.get(key) ?? null;
    const expected = Math.floor((i * n) / dates.length);
    const allowed =
      i === 0 ? [0] : [previous, previous + 1].filter((k) => k < n);
    allowed.sort((a, c) => Math.abs(a - expected) - Math.abs(c - expected));
    for (const k of allowed) {
      if (
        n - k > dates.length - i ||
        b.commitments.some((c) => c.date === dates[i] && c.city !== b.cities[k])
      )
        continue;
      const tail = assign(i + 1, k);
      if (tail) {
        const result = [k, ...tail];
        memo.set(key, result);
        return result;
      }
    }
    memo.set(key, null);
    return null;
  }
  const indices = assign(0, 0);
  if (!indices)
    throw new Error(
      "The route order and dates cannot accommodate every protected commitment.",
    );
  return dates.map((date, i) => ({ date, city: b.cities[indices[i]] }));
}
export function unpricedServices(b: Brief, demo = false) {
  const days = outline(b);
  const gaps: { date: string; kind: "transport" | "stay"; title: string }[] =
    [];
  days.forEach(({ city, date }, i) => {
    const from = days[i - 1]?.city;
    if (from && from !== city && (!demo || !isHub(from) || !isHub(city))) {
      gaps.push({ date, kind: "transport", title: from + " → " + city });
    }
    if (i < days.length - 1 && (!demo || !isHub(city))) {
      gaps.push({ date, kind: "stay", title: "Overnight stay in " + city });
    }
  });
  return gaps;
}
// These are proposed visit windows. Neither access nor opening times are inferred.
function interestsFor(place: string) {
  const tags = new Set<string>();
  const groups: [RegExp, string[]][] = [
    [/museum|gallery|theatre|art /i, ["culture", "art", "history"]],
    [/market|square|sou[kq]/i, ["markets", "shopping", "food"]],
    [
      /rampart|wall|fort|kasbah|gate|tower|castle|citadel|borj|palace|madrasa/i,
      ["architecture", "history"],
    ],
    [
      /garden|park|beach|port|waterfall|lighthouse|harbou?r/i,
      ["outdoors", "relaxed", "photography"],
    ],
    [
      /medina|quarter|heritage|historic/i,
      ["culture", "history", "architecture"],
    ],
    [
      /mosque|cathedral|church|synagogue|mausoleum/i,
      ["architecture", "culture", "religion"],
    ],
  ];
  for (const [pattern, values] of groups)
    if (pattern.test(place)) for (const t of values) tags.add(t);
  return [...tags];
}
export function experiences(
  b: Brief,
  date: string,
  city: City,
  arrivalDay: boolean,
  nearby?: AttractionSet | "demo",
): Item[] {
  if (nearby !== "demo") {
    if (!nearby || nearby.source === "Unavailable") return [];
    const windows = arrivalDay ? [900, 1020] : [600, 840, 990];
    return nearby.places.flatMap((place) => {
      const record = visitorInfo(nearby.guide, place.id);
      const reference = nearby.references?.[place.id];
      const rate = entryRate(record?.price ?? reference?.price);
      const tags = interestsFor(place.name + " " + place.description);
      const interests = tags.filter((t) =>
        b.interests.some((i) => i.toLowerCase().includes(t)),
      );
      return windows.flatMap((start): Item[] => {
        const end = start + 60;
        const hours = visitHours(
          record?.hours ?? reference?.hours,
          date,
          start,
          end,
        );
        if (hours === "closed") return [];
        if (
          b.commitments.some(
            (c) =>
              c.date === date &&
              clock(end) > c.arriveBy &&
              clock(start) < c.end,
          )
        )
          return [];
        return [
          {
            id: [date, city, "wikidata", place.id, clock(start)].join("/"),
            kind: "experience",
            city,
            date,
            title: place.name,
            description: place.description || place.name,
            start: clock(start),
            end: clock(end),
            cents: rate ? rate.unit * b.travelers : null,
            visit: {
              hours,
              interests,
              unit: rate?.unit ?? null,
              ...(record && { revision: nearby.guide!.revision }),
              ...(reference && { reference: reference.url }),
            },
            source: nearby.source === "Wikidata" ? "LIVE" : "SNAPSHOT",
            basis: rate?.basis ?? "Admission unknown",
            url: wikidataUrl(place),
            tags,
          },
        ];
      });
    });
  }
  return demoVisits(b, date, city, arrivalDay);
}
export function essentials(b: Brief, demo = false): Item[] {
  const food = demo ? demoMeals(b, outline(b)) : [];
  const locked: Item[] = b.commitments.map((c, i) => ({
    id: c.date + "/protected/" + i,
    city: c.city,
    date: c.date,
    kind: "commitment",
    title: c.title,
    venue: c.venue,
    start: c.start,
    end: c.end,
    cents: 0,
    source: c.simulated ? "SIMULATED" : "TRAVELER",
    basis: "already held · no new expense",
    description: "Arrive by " + c.arriveBy + " · " + c.venue,
  }));
  return [...food, ...locked];
}
