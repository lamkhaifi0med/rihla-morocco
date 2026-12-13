import { admissionSummary } from "./visit-rules";
import { DateTime } from "luxon";
import {
  budget,
  mad,
  type Brief,
  type AttractionIndex,
  type Candidate,
  type Check,
  type Item,
  type Trip,
} from "./model";
import { essentials, experiences, outline, unpricedServices } from "./catalog";

import { clock, minutes } from "./time";
import { transport, stays } from "./simulation";
export type Inventory = ReturnType<typeof inventory>;
export type Catalog = AttractionIndex | "demo";
export function inventory(b: Brief, attractions: Catalog = {}) {
  const demo = attractions === "demo";
  const days = outline(b);
  return {
    transport: !demo
      ? []
      : days.flatMap((d, i) =>
          i && days[i - 1].city !== d.city
            ? transport(b, d.date, days[i - 1].city, d.city)
            : [],
        ),
    stay: !demo
      ? []
      : days.slice(0, -1).flatMap((d) => stays(b, d.date, d.city)),
    experience: days.flatMap((d, i) =>
      experiences(
        b,
        d.date,
        d.city,
        Boolean(i && days[i - 1].city !== d.city),
        demo
          ? "demo"
          : Object.hasOwn(attractions, d.city)
            ? attractions[d.city]
            : undefined,
      ),
    ),
  };
}
const instant = (date: string, time: string) =>
  DateTime.fromISO(date + "T" + time, { zone: "Africa/Casablanca" }).toMillis();
export function validate(
  trip: Trip,
  canceled: string[],
  protectedTrip?: Trip | null,
  attractions: Catalog = {},
): Check[] {
  const b = trip.brief,
    items = trip.items,
    days = outline(b),
    demo = attractions === "demo",
    base = essentials(b, demo),
    inv = inventory(b, attractions);
  const truth = new Map(
    [...inv.stay, ...inv.transport, ...inv.experience, ...base].map((x) => [
      x.id,
      x,
    ]),
  );
  const checks: Check[] = [];
  const gaps = unpricedServices(b, demo);
  const check = (
    code: string,
    ok: boolean,
    detail: string,
    ids: string[] = [],
  ) => checks.push({ code, ok, detail, ids });
  const bad = items.filter((x) => {
    const ref = truth.get(x.id);
    return !ref || JSON.stringify(ref) !== JSON.stringify(x);
  });
  check(
    "EVIDENCE",
    bad.length === 0 && new Set(items.map((x) => x.id)).size === items.length,
    bad.length
      ? "An item lacks a matching catalog record. Replan to refresh times and prices."
      : "Each item has a unique, matching catalog record.",
    bad.map((x) => x.id),
  );
  const missing = base.filter((x) => !items.some((y) => x.id === y.id));
  const removed = (protectedTrip?.brief.commitments ?? []).filter(
    (c) => !b.commitments.some((d) => JSON.stringify(d) === JSON.stringify(c)),
  );
  check(
    "PROTECTED",
    !missing.length && !removed.length,
    demo
      ? "Protected commitments and daily meal allowances are included."
      : "Protected commitments are preserved.",
    missing.map((x) => x.id),
  );
  if (!demo) {
    const visits = items.filter((i) => i.kind === "experience");
    check(
      "PLACES",
      visits.length > 0 &&
        new Set(visits.map((i) => i.url)).size === visits.length,
      visits.length === 0
        ? "No sourced activities are available for these stops and dates. Try a nearby city or retry the lookup."
        : new Set(visits.map((i) => i.url)).size === visits.length
          ? "Every visit has a distinct location record."
          : "A location is repeated in the itinerary.",
    );
  }
  const unavailable = items.filter((x) => canceled.includes(x.id));
  check(
    "AVAILABILITY",
    !unavailable.length,
    unavailable.length
      ? "A selected service is canceled."
      : demo
        ? "Selected services are available in the demo catalog."
        : "No canceled items selected. Opening hours and visitor access are unconfirmed.",
    unavailable.map((x) => x.id),
  );
  for (const [i, d] of days.entries()) {
    const daily = items.filter((x) => x.date === d.date);
    const legs = daily.filter((x) => x.kind === "transport");
    const moving = i > 0 && days[i - 1].city !== d.city;
    const unpricedLeg = gaps.some(
      (g) => g.date === d.date && g.kind === "transport",
    );
    const unpricedStay = gaps.some(
      (g) => g.date === d.date && g.kind === "stay",
    );
    const needsLeg = moving && !unpricedLeg;
    const complete =
      legs.length === Number(needsLeg) &&
      daily.filter((x) => x.kind === "stay").length ===
        Number(i < days.length - 1 && !unpricedStay) &&
      daily.every((x) => x.city === d.city) &&
      (!needsLeg || legs[0]?.from === days[i - 1].city);
    if (!complete)
      check(
        "COVERAGE",
        false,
        "Missing or duplicate journey or overnight stay on " + d.date + ".",
      );
    const timed = daily
      .filter((x) => !["stay", "food"].includes(x.kind))
      .sort((x, y) => x.start.localeCompare(y.start));
    for (const [idx, item] of timed.entries()) {
      const prev = timed[idx - 1];
      if (
        prev &&
        instant(d.date, item.start) <
          instant(d.date, prev.end) +
            (prev.kind === "transport" ? 45 : 0) * 60000
      )
        check(
          "OVERLAP",
          false,
          prev.title + " conflicts with " + item.title + " on " + d.date + ".",
          [prev.id, item.id],
        );
      if (
        item.kind === "transport" &&
        timed.slice(0, idx).some((x) => x.city === item.city)
      )
        check(
          "LOCATION",
          false,
          "An activity is scheduled before arrival in " + item.city + ".",
          [item.id],
        );
    }
    for (const c of b.commitments.filter((x) => x.date === d.date)) {
      if (unpricedLeg)
        check(
          "ARRIVAL",
          false,
          "Arrival for " +
            c.title +
            " in " +
            d.city +
            " cannot be verified. Allow an earlier day in " +
            d.city +
            ".",
        );
      const deadline = instant(d.date, c.arriveBy);
      if (legs.some((x) => instant(d.date, x.end) + 45 * 60000 > deadline))
        check(
          "ARRIVAL",
          false,
          "Venue arrival " +
            clock(minutes(legs[0].end) + 45) +
            " misses " +
            c.arriveBy +
            " for " +
            c.title +
            ".",
          legs.map((x) => x.id),
        );
      if (
        timed.some(
          (x) =>
            x.kind === "experience" && x.end > c.arriveBy && x.start < c.end,
        )
      )
        check(
          "ARRIVAL",
          false,
          "An activity occupies the protected arrival window for " +
            c.title +
            ".",
        );
    }
  }
  if (!checks.some((x) => x.code === "COVERAGE"))
    check(
      "COVERAGE",
      true,
      !demo
        ? "Travel and lodging are unscheduled. Confirm arrangements separately."
        : gaps.length
          ? "All available travel items are included. Arrange separately: " +
            gaps.map((g) => g.title + " (" + g.date + ")").join(", ") +
            "."
          : "Every route leg and overnight stay is covered.",
    );
  if (!checks.some((x) => ["OVERLAP", "ARRIVAL", "LOCATION"].includes(x.code)))
    check(
      "TIMING",
      true,
      !demo
        ? "Proposed visits do not overlap. Confirm travel times before departure."
        : gaps.length
          ? "Scheduled activities fit. Confirm unpriced transfers before travel."
          : "Activity times, transfers and protected arrival windows fit.",
    );
  if (!demo) {
    const visits = items.filter((x) => x.kind === "experience");
    const supported = visits.filter(
      (x) => x.visit?.hours === "listed" || x.visit?.hours === "tour",
    );
    const outside = visits.filter((x) => !truth.has(x.id));
    check(
      "HOURS",
      !outside.length,
      outside.length
        ? "A selected visit has no eligible time slot."
        : supported.length +
            " of " +
            visits.length +
            " visits match published hours or tour starts. Other times need confirmation.",
      outside.map((x) => x.id),
    );
    const subtotal = admissionSummary(items);
    const over = subtotal.cents > b.budget * 100;
    check(
      "ADMISSIONS",
      !over || !b.strict,
      subtotal.label +
        ". " +
        (over
          ? b.strict
            ? "Admission exceeds your strict cap."
            : "Admission exceeds your target."
          : "Travel, lodging, food and unpriced visits are excluded."),
    );
    return checks;
  }
  const total = budget(items).total,
    delta = total - b.budget * 100;
  check(
    "BUDGET",
    delta <= 0 || !b.strict,
    delta <= 0
      ? mad(-delta) +
          (gaps.length
            ? " MAD remaining before unpriced services."
            : " MAD remaining.")
      : mad(delta) +
          " MAD over the " +
          (b.strict ? "strict cap." : "target budget."),
  );
  return checks;
}
export function resolveItems(
  b: Brief,
  ids: string[],
  seen: Set<string>,
  attractions: Catalog = {},
): Trip {
  const inv = inventory(b, attractions),
    records = new Map(
      [...inv.stay, ...inv.experience, ...inv.transport].map((x) => [x.id, x]),
    );
  const selected = ids.map((id) => {
    const item = records.get(id);
    if (!item || !seen.has(id))
      throw new Error("Option was not retrieved for this trip: " + id);
    return item;
  });
  return {
    brief: b,
    ...(attractions === "demo" && { demo: true as const }),
    items: [...selected, ...essentials(b, attractions === "demo")],
  };
}
// Spread scarce records across days first. Subsequent passes add variety to
// each day, never filling a gap with a duplicate or an invented attraction.
function selectVisits(
  b: Brief,
  options: Item[],
  decisions?: Record<string, string>,
) {
  let spent = 0;
  const days = outline(b);
  const chosen: Item[] = [];
  const used = new Set<string>();
  const interests = b.interests.map((t) => t.toLowerCase());
  for (let pass = 0; pass < 3; pass++)
    for (const { date } of days) {
      const day = chosen.filter((x) => x.date === date);
      const available = options.filter(
        (x) =>
          x.date === date &&
          x.url &&
          !used.has(x.url) &&
          (!b.strict ||
            x.cents === null ||
            spent + x.cents <= b.budget * 100) &&
          !day.some((y) => y.start === x.start),
      );
      if (!available.length) continue;
      const start = available.reduce(
        (t, x) => (x.start < t ? x.start : t),
        available[0].start,
      );
      const score = (x: Item) => {
        const tags = x.tags ?? [];
        const matches = tags.filter((t) =>
          interests.some((i) => i.includes(t)),
        ).length;
        const similar = day.some((y) => y.tags?.some((t) => tags.includes(t)));
        const sameType = day.some((y) => y.tags?.join() === tags.join());
        const timed = x.visit?.hours === "listed" || x.visit?.hours === "tour";
        return (
          matches * 4 +
          (timed ? 5 : x.visit?.hours === "conditional" ? 3 : 0) +
          (x.cents === null ? 0 : 3) -
          Number(similar) * 4 -
          Number(sameType) * 6 -
          (x.cents !== null && spent + x.cents > b.budget * 100 ? 8 : 0)
        );
      };
      const ranked = available
        .filter((x) => x.start === start)
        .sort(
          (a, b) =>
            score(b) - score(a) ||
            (a.cents ?? Infinity) - (b.cents ?? Infinity),
        );
      const pick = ranked[0];
      const other = ranked.find((x) => x.url !== pick.url);
      if (decisions && other) {
        const difference = score(pick) - score(other);
        const note =
          difference === 0 &&
          pick.cents !== null &&
          other.cents !== null &&
          pick.cents < other.cents
            ? "The selected visit has a lower listed admission."
            : difference === 0
              ? "Both options ranked equally for this time."
              : "The ranking weighs interests, variety, published hours and price coverage.";
        decisions[pick.id] =
          "Also considered " +
          other.title +
          " at " +
          start +
          (other.cents !== null
            ? " (" + mad(other.cents) + " MAD)"
            : " (price unknown)") +
          ". " +
          note;
      }
      spent += pick.cents ?? 0;
      chosen.push(pick);
      used.add(pick.url!);
    }
  return chosen.sort((a, b) =>
    (a.date + a.start).localeCompare(b.date + b.start),
  );
}
export function suggest(
  b: Brief,
  inv: Inventory,
  cheap: boolean,
  unavailable: string[] = [],
  decisions?: Record<string, string>,
): Item[] {
  if (
    !inv.stay.length &&
    !inv.transport.length &&
    inv.experience.every((x) => x.visit)
  )
    return selectVisits(
      b,
      inv.experience.filter((x) => !unavailable.includes(x.id)),
      decisions,
    );
  const days = outline(b);
  const selected: Item[] = [];
  const used = new Set<string>();
  for (const [i, day] of days.entries()) {
    const options = (list: Item[]) =>
      list.filter((x) => x.date === day.date && !unavailable.includes(x.id));
    const leg =
      options(inv.transport).find((x) => x.id.endsWith("day-rail")) ??
      options(inv.transport)[0];
    if (leg) selected.push(leg);
    const beds = options(inv.stay);
    if (cheap) beds.sort((a, c) => (a.cents ?? 0) - (c.cents ?? 0));
    if (beds[0]) selected.push(beds[0]);
    const score = (x: Item) =>
      (x.tags ?? []).filter((t) =>
        b.interests.some((p) => p.toLowerCase().includes(t)),
      ).length *
        5 -
      (used.has(x.title) ? 15 : 0) -
      (cheap ? (x.cents ?? 0) / 100 : 0);
    const place = options(inv.experience).sort(
      (a, c) => score(c) - score(a),
    )[0];
    if (
      place &&
      (!leg || minutes(leg.end) + 45 <= minutes(place.start)) &&
      !b.commitments.some(
        (c) =>
          c.date === day.date && place.end > c.arriveBy && place.start < c.end,
      )
    ) {
      used.add(place.title);
      selected.push(place);
    }
    if (
      i === days.length - 1 &&
      !leg &&
      !place &&
      !b.commitments.some((c) => c.date === day.date)
    )
      throw new Error("No available experience for the final day.");
  }
  return selected;
}
export function replacements(
  trip: Trip,
  leg: Item,
  canceled: string[],
  rejected: string[],
  attractions: Catalog = {},
): Candidate[] {
  if (attractions !== "demo") return [];
  if (!leg.from) throw new Error("Choose an intercity journey.");
  return transport(trip.brief, leg.date, leg.from, leg.city)
    .filter(
      (x) =>
        !canceled.includes(x.id) && !rejected.includes(x.id) && x.id !== leg.id,
    )
    .map((x) => {
      const swapped = {
        ...trip,
        items: trip.items.map((i) => (i.id === leg.id ? x : i)),
      };
      return {
        id: x.id,
        title: x.title,
        arrival: clock(minutes(x.end) + 45),
        cents: x.cents!,
        checks: validate(swapped, canceled, trip, attractions),
      };
    })
    .sort((a, b) => a.cents - b.cents);
}
