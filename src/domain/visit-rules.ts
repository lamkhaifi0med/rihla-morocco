import { DateTime } from "luxon";
import { minutes } from "./time";
import { mad, type Item } from "./model";

const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const between = (n: number, first: number, last: number) =>
  first <= last ? n >= first && n <= last : n >= first || n <= last;
const dayPart =
  /\b(mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\b(?:\s*-\s*(mon|tue|wed|thu|fri|sat|sun)\b)?/;
const spans =
  /\b([01]?\d:[0-5]\d|2[0-3]:[0-5]\d)\s*-\s*([01]?\d:[0-5]\d|2[0-3]:[0-5]\d|24:00)\b/g;
const at = (v: string) => minutes(v.padStart(5, "0"));
export type HoursStatus = "listed" | "tour" | "conditional" | "unknown";
export function visitHours(
  text: string | undefined,
  date: string,
  start: number,
  end: number,
): HoursStatus | "closed" {
  if (!text) return "unknown";
  const local = DateTime.fromISO(date, { zone: "Africa/Casablanca" });
  const weekday = local.weekday - 1;
  const dayMatches = (m: RegExpMatchArray) =>
    between(weekday, days.indexOf(m[1]), days.indexOf(m[2] ?? m[1]));
  let raw = text.toLowerCase().replace(/[–—]/g, "-");
  const exception = raw.match(
    /(?:closed(?: on)?|except(?: for)?)\s+([a-z]{3})\b/,
  );
  if (exception && days.includes(exception[1])) {
    if (days.indexOf(exception[1]) === weekday) return "closed";
    raw = raw.split(/closed|except/)[0];
  }
  if (/\bclosed\b/.test(raw) && !raw.includes("closed for religious holidays"))
    return "closed";
  // Tour times are departures, never a continuous interval. Only use the regular departures.
  if (raw.startsWith("tours:")) {
    const part = raw
      .split(".")[0]
      .split(";")
      .find((s) => {
        const m = s.match(dayPart);
        return m && dayMatches(m);
      });
    if (!part) return "closed";
    return part.match(/\b\d{1,2}:\d{2}\b/g)?.some((t) => at(t) === start)
      ? "tour"
      : "closed";
  }
  const seasonal = raw.includes("ramadan");
  const matches = Array.from(
    raw.matchAll(/\b([a-z]{3})-([a-z]{3}):\s*(\d{1,2}:\d{2}-\d{1,2}:\d{2})/g),
  ).filter((m) => months.includes(m[1]) && months.includes(m[2]));
  if (matches.length) {
    const season = matches.find((m) =>
      between(local.month - 1, months.indexOf(m[1]), months.indexOf(m[2])),
    );
    if (!season) return "closed";
    raw =
      season[3] + (seasonal ? " ramadan " + raw.split("ramadan").at(-1) : "");
  }
  const ranges = raw
    .split(";")
    .map((part) => ({
      day: part.match(dayPart),
      windows: [...part.matchAll(spans)],
    }));
  const applicable = ranges.filter((r) => !r.day || dayMatches(r.day));
  if (!applicable.length) return "closed";
  const windows = applicable.flatMap((r) => r.windows);
  if (!windows.length) return "unknown";
  const fits = (m: RegExpMatchArray) => start >= at(m[1]) && end <= at(m[2]);
  // Without a holiday calendar require the full visit to fit both seasonal windows.
  if (seasonal ? !windows.every(fits) : !windows.some(fits)) return "closed";
  return seasonal || /holiday|generally|appointment/i.test(raw)
    ? "conditional"
    : "listed";
}

// Only accept identifiable single-admission prices, retaining categories as evidence.
export function entryRate(input?: string) {
  const text = input?.trim().toLowerCase();
  if (!text) return null;
  if (/^free(?: admission| entrance| of charge)?[.!]?$/.test(text))
    return { unit: 0, basis: "Listed free admission" };
  const foreign = text.match(
    /^foreigners?\s*:?\s*(?:adult\s+)?(\d+)\s*(?:dirhams?|mad|dh)\b/,
  );
  const single = text.match(
    /^(?:entrance\s+)?(\d+)\s*(?:dirhams?|mad|dh)(?: per person| for foreign adults| for mosque(?=,))?(?:\.?$|,\s*(?:\d+ dirham extra for|combination ticket with|\d+ dirham for museum))/,
  );
  const match = foreign ?? single;
  if (!match || match[1].length > 6) return null;
  const basis =
    foreign || text.includes("foreign adults")
      ? "Foreign adult guide rate"
      : text.includes("for mosque")
        ? "Mosque entry only"
        : "Guide rate per person";
  return { unit: Number(match[1]) * 100, basis };
}

export function admissionSummary(items: Item[]) {
  const visits = items.filter((i) => i.kind === "experience");
  const priced = visits.filter((i) => i.cents !== null);
  const cents = priced.reduce((total, i) => total + i.cents!, 0);
  return {
    cents,
    priced: priced.length,
    count: visits.length,
    unknown: visits.length - priced.length,
    label: priced.length
      ? mad(cents) +
        " MAD estimated for " +
        priced.length +
        " of " +
        visits.length +
        " visits"
      : "No matched admission prices",
  };
}
