// Only used in the opt-in cancellation rehearsal. Normal trips never read this inventory.
import { isHub } from "./geography";
import { guide } from "./guide";
import type { Brief, City, Item } from "./model";
import { clock } from "./time";
type Place = [string, string, number, string[]];
type CityData = {
  stays?: [string, string];
  places: Place[];
};
const fixture: Record<City, CityData> = {
  Marrakech: {
    stays: ["Medina courtyard riad", "Medina guesthouse"],
    places: [
      [
        "Jemaa el-Fna",
        "Explore the square and the market streets of the medina.",
        35,
        ["culture", "food", "markets"],
      ],
      [
        "Bahia Palace quarter",
        "Walk the lanes surrounding the palace.",
        25,
        ["architecture", "culture"],
      ],
      [
        "Koutoubia gardens",
        "Follow the garden paths around the minaret.",
        0,
        ["gardens", "relaxed", "outdoors"],
      ],
      [
        "Medina craft walk",
        "Look for traditional crafts in the souks.",
        45,
        ["crafts", "shopping", "markets"],
      ],
    ],
  },
  Casablanca: {
    stays: ["Art deco city hotel", "Central guesthouse"],
    places: [
      [
        "Habous Quarter",
        "Walk the arcades and browse small shops.",
        30,
        ["culture", "food", "markets"],
      ],
      [
        "Hassan II Mosque esplanade",
        "Explore the oceanfront exterior and its architecture.",
        0,
        ["architecture", "culture"],
      ],
      [
        "Ain Diab Corniche",
        "Take an oceanfront walk.",
        0,
        ["relaxed", "outdoors"],
      ],
      [
        "Old Medina walk",
        "Explore the market streets on foot.",
        25,
        ["crafts", "shopping"],
      ],
    ],
  },
  Rabat: {
    stays: ["Bouregreg courtyard inn", "Rabat medina lodge"],
    places: [
      [
        "Kasbah des Oudayas",
        "Explore the kasbah lanes above the river.",
        20,
        ["culture", "architecture"],
      ],
      [
        "Andalusian gardens",
        "Walk through the garden near the kasbah.",
        0,
        ["relaxed", "gardens"],
      ],
      [
        "Hassan Tower esplanade",
        "Visit the open esplanade.",
        0,
        ["architecture", "history"],
      ],
      [
        "Rabat medina",
        "Browse food stalls and local craft shops.",
        40,
        ["food", "markets", "crafts"],
      ],
    ],
  },
  Tangier: {
    stays: ["Kasbah terrace inn", "Portside guesthouse"],
    places: [
      [
        "Grand Socco",
        "Walk through the square near the medina.",
        25,
        ["culture", "food", "markets"],
      ],
      [
        "Tangier kasbah",
        "Explore the hillside streets overlooking the strait.",
        15,
        ["architecture", "history"],
      ],
      [
        "American Legation quarter",
        "Discover the lanes around the historic legation.",
        20,
        ["culture", "architecture"],
      ],
      [
        "Merkala waterfront",
        "Follow the coast along the waterfront.",
        0,
        ["relaxed", "outdoors"],
      ],
    ],
  },
};
const corridor: Record<City, number> = {
  Marrakech: 0,
  Casablanca: 180,
  Rabat: 245,
  Tangier: 355,
};

export function transport(
  b: Brief,
  date: string,
  from: City,
  city: City,
): Item[] {
  if (!isHub(city) || !isHub(from)) return [];
  const duration = Math.abs(corridor[city] - corridor[from]);
  const base = Math.round(duration / 3) + 60;
  const variants: [string, string, number, number][] = [
    ["day-rail", "Morning train", 510, base],
    ["coach", "Intercity coach", Math.max(780, 1090 - duration), base - 30],
    ["flex-rail", "Afternoon train", Math.min(810, 930 - duration), base + 60],
    ["transfer", "Private transfer", 480, base + 2250],
  ];
  return variants.map(([code, title, start, price]) => ({
    id: [date, from, city, code].join("/"),
    kind: "transport",
    title,
    city,
    from,
    date,
    start: clock(start),
    end: clock(start + duration + (code === "coach" ? 25 : 0)),
    cents:
      price *
      100 *
      (code === "transfer" ? Math.ceil(b.travelers / 3) : b.travelers),
    source: "SIMULATED",
    basis:
      code === "transfer" ? "per vehicle · up to 3 travelers" : "per traveler",
    description: from + " → " + city + " · simulated service",
  }));
}
export function stays(b: Brief, date: string, city: City): Item[] {
  if (!isHub(city)) return [];
  return (fixture[city].stays ?? []).map((title, i) => ({
    id: [date, city, "stay", i].join("/"),
    kind: "stay",
    title,
    city,
    date,
    start: "00:00",
    end: "23:59",
    cents: (i === 0 ? 245 : 155) * 100 * Math.ceil(b.travelers / 2),
    source: "SIMULATED",
    basis: "per room/night · 2 guests",
    description:
      i === 0 ? "Courtyard room · private bath" : "Simple room · private bath",
  }));
}
export function demoVisits(
  b: Brief,
  date: string,
  city: City,
  arrivalDay: boolean,
): Item[] {
  const curated = Object.hasOwn(fixture, city) ? fixture[city] : undefined;
  const suggestions = curated?.places ?? [];
  return suggestions.map(([title, description, mad, tags], i) => ({
    id: [date, city, "place", i].join("/"),
    kind: "experience",
    title,
    description,
    city,
    date,
    start: arrivalDay ? "17:15" : "10:00",
    end: arrivalDay ? "18:15" : "11:30",
    cents: mad * 100 * b.travelers,
    source: "CURATED",
    basis: "estimated per traveler",
    tags,
    url: guide[city]?.url,
  }));
}
export function demoMeals(
  b: Brief,
  days: { city: City; date: string }[],
): Item[] {
  return days.map(({ city, date }) => ({
    id: date + "/meals",
    city,
    date,
    kind: "food",
    title: "Daily meal allowance",
    start: "00:00",
    end: "23:59",
    description: "Estimated meals for the traveling party",
    source: "ESTIMATED",
    basis: "85 MAD per traveler/day",
    cents: 8500 * b.travelers,
  }));
}
