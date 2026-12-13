import { z } from "zod";
import { maxStops, type CityPlace } from "./geography";

export const cities = ["Marrakech", "Casablanca", "Rabat", "Tangier"] as const;
export const citySchema = z.string().trim().min(1).max(180);
export type City = z.infer<typeof citySchema>;
const date = z.iso.date();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const commitmentSchema = z.object({
  title: z.string().trim().min(1).max(100),
  city: citySchema,
  date,
  start: clock,
  end: clock,
  arriveBy: clock,
  venue: z.string().trim().min(1).max(100),
  kind: z.enum(["match", "reservation"]),
  simulated: z.boolean(),
});
export const briefSchema = z.object({
  cities: z.array(citySchema).min(1).max(maxStops),
  start: date,
  end: date,
  travelers: z.number().int().min(1).max(8),
  budget: z.number().int().min(1).max(1000000),
  strict: z.boolean(),
  interests: z.array(z.string().min(1).max(60)).max(8),
  commitments: z.array(commitmentSchema).max(8),
});
export type Brief = z.infer<typeof briefSchema>;
export type Source =
  | "CURATED"
  | "SIMULATED"
  | "ESTIMATED"
  | "SNAPSHOT"
  | "LIVE"
  | "TRAVELER";
export type Kind = "transport" | "stay" | "experience" | "food" | "commitment";
export interface Item {
  id: string;
  kind: Kind;
  city: City;
  date: string;
  title: string;
  description: string;
  start: string;
  end: string;
  cents: number | null;
  source: Source;
  basis: string;
  visit?: {
    hours: import("./visit-rules").HoursStatus;
    interests: string[];
    unit: number | null;
    revision?: number;
    reference?: string;
  };
  from?: City;
  venue?: string;
  tags?: string[];
  url?: string;
}
export interface Trip {
  comparisons?: Record<string, string>;
  demo?: true;
  brief: Brief;
  items: Item[];
}
export interface Check {
  code: string;
  ok: boolean;
  detail: string;
  ids: string[];
}
export interface Candidate {
  id: string;
  title: string;
  arrival: string;
  cents: number;
  checks: Check[];
}
export interface Proposal {
  id: string;
  base: number;
  trip: Trip;
  reason: string;
  checks: Check[];
  options: Candidate[];
}
export interface EventRow {
  seq: number;
  run: string;
  at: string;
  type: string;
  title: string;
  detail: string;
  source?: Source;
  ms?: number;
}
export interface Message {
  role: "assistant" | "user";
  text: string;
}
export interface WebNote {
  text: string;
  urls: string[];
  checked: string;
}
export interface VisitorReference {
  publisher: string;
  url: string;
  note: string;
  checked: string;
  hours?: string;
  price?: string;
}
export interface Workspace {
  webNotes?: Record<string, WebNote>;
  placeIds?: number[];
  attractions?: AttractionIndex;
  id: string;
  version: number;
  brief: Brief;
  approved: Trip | null;
  proposal: Proposal | null;
  canceled: string[];
  rejected: string[];
  messages: Message[];
  activeRun: string | null;
  busySince: number;
  sample: boolean;
  lastDecision: { id: string; approve: boolean } | null;
}
export interface View extends Workspace {
  routePlaces: CityPlace[];
  model: string;
  events: EventRow[];
  online: boolean;
}
export interface VisitListing {
  name: string;
  wikidata?: string;
  hours?: string;
  price?: string;
  updated?: string;
  lat?: number;
  lng?: number;
}
export interface VisitGuide {
  title: string;
  revision: number;
  source: "Wikivoyage" | "Wikivoyage snapshot";
  entries: VisitListing[];
}
export type VisitGuides = Record<number, VisitGuide>;
export interface Landmark {
  id: string;
  name: string;
  description: string;
  lat: number;
  lng: number;
}
export interface AttractionSet {
  references?: Record<string, VisitorReference>;
  guide?: VisitGuide;
  retrievedAt?: string;
  source: "Wikidata" | "Wikidata snapshot" | "Unavailable";
  places: Landmark[];
}
export type AttractionIndex = Record<string, AttractionSet>;
export const sampleBrief: Brief = {
  cities: [...cities],
  start: "2030-06-14",
  end: "2030-06-20",
  travelers: 1,
  budget: 3200,
  strict: true,
  interests: ["culture", "architecture", "food"],
  commitments: [
    {
      title: "World Cup match",
      city: "Casablanca",
      date: "2030-06-16",
      start: "19:00",
      end: "21:00",
      arriveBy: "17:00",
      venue: "Demo stadium",
      kind: "match",
      simulated: true,
    },
  ],
};
export const mad = (cents: number) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(
    cents / 100,
  );
export const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(
    new Date(day + "T12:00:00Z"),
  );
export const allDates = (brief: Brief) => {
  const first = Date.parse(brief.start + "T12:00:00Z");
  const n =
    Math.round((Date.parse(brief.end + "T12:00:00Z") - first) / 86400000) + 1;
  if (!Number.isInteger(n) || n < 1 || n > 14)
    throw new Error("Choose a trip between one and fourteen days.");
  return Array.from({ length: n }, (_, i) =>
    new Date(first + i * 86400000).toISOString().slice(0, 10),
  );
};
export function budget(items: Item[]) {
  const categories: Record<Kind, number> = {
    stay: 0,
    transport: 0,
    experience: 0,
    food: 0,
    commitment: 0,
  };
  for (const item of items)
    if (item.cents !== null) categories[item.kind] += item.cents;
  return {
    hasUnknownPrices: items.some((item) => item.cents === null),
    categories,
    total: Object.values(categories).reduce((a, b) => a + b, 0),
  };
}
export function changes(before: Trip | null, after: Trip) {
  const oldIds = new Set(before?.items.map((x) => x.id));
  const nextIds = new Set(after.items.map((x) => x.id));
  return {
    removed: (before?.items ?? []).filter((x) => !nextIds.has(x.id)),
    added: after.items.filter((x) => !oldIds.has(x.id)),
  };
}
