import { admissionSummary } from "../domain/visit-rules";
import { randomUUID } from "node:crypto";
import {
  budget,
  changes,
  mad,
  type Brief,
  type Candidate,
  type Proposal,
  type Source,
  type Trip,
  type Workspace,
} from "../domain/model";
import { attractions } from "./attractions";
import { visitGuides } from "./visit-guides";
import { outline, unpricedServices } from "../domain/catalog";
import {
  inventory,
  replacements,
  resolveItems,
  suggest,
  validate,
  type Inventory,
} from "../domain/planner";
import { Store } from "./store";
import { hasCatalog } from "../domain/geography";
import { placesByNames } from "./geography";

export class PlanningSession {
  brief: Brief;
  seen = new Set<string>();
  options: Candidate[] = [];
  calls = 0;
  repairs = 0;
  draft: Proposal | null = null;
  comparisons: Record<string, string> = {};
  retrieved: Partial<Inventory> = {};
  base: Trip | null;
  reason: string;
  excluded: string[];
  constructor(
    public db: Store,
    public w: Workspace,
    public run: string,
    reason: string,
  ) {
    this.brief = w.proposal?.trip.brief ?? w.approved?.brief ?? w.brief;
    this.base = w.approved;
    this.reason = reason;
    this.excluded = w.rejected;
    for (const x of this.base?.items ?? []) this.seen.add(x.id);
  }
  log(
    type: string,
    title: string,
    detail: string,
    source?: Source,
    ms?: number,
  ) {
    this.db.event(this.w.id, this.run, type, title, detail, { source, ms });
  }
  get catalog() {
    return this.w.sample ? ("demo" as const) : (this.w.attractions ?? {});
  }
  async loadAttractions() {
    if (this.w.sample) return;
    const cities = this.brief.cities;
    const places = placesByNames(cities, this.w.placeIds);
    const missing = places.flatMap((place, i) =>
      Object.hasOwn(this.w.attractions ?? {}, cities[i])
        ? []
        : [{ place, city: cities[i] }],
    );
    if (!missing.length) return;
    const guides = await this.lookup(
      "lookup_visit_guides",
      missing.map((m) => m.city).join(" → "),
      () => visitGuides(missing.map((m) => m.place)),
      (result) =>
        Object.values(result)
          .map(
            (guide) =>
              guide.title +
              " · " +
              guide.entries.length +
              " visitor listings · " +
              guide.source,
          )
          .join(" | ") || "No matching listings.",
    );
    const records = await this.lookup(
      "lookup_attractions",
      missing.map((x) => x.city).join(" → "),
      async () => {
        const results: [string, Awaited<ReturnType<typeof attractions>>][] = [];
        for (let i = 0; i < missing.length; i += 3) {
          const batch = missing.slice(i, i + 3);
          results.push(
            ...(await Promise.all(
              batch.map(
                async ({ city, place }): Promise<(typeof results)[number]> => [
                  city,
                  { ...(await attractions(place)), guide: guides[place.id] },
                ],
              ),
            )),
          );
        }
        return Object.fromEntries(results);
      },
      (index) =>
        Object.entries(index)
          .map(
            ([city, result]) =>
              city +
              " · " +
              result.places.length +
              " landmarks · " +
              result.source,
          )
          .join(" | "),
    );
    this.w.attractions = { ...this.w.attractions, ...records };
  }
  context() {
    const b = this.brief,
      affected =
        this.base?.items.filter((x) => this.w.canceled.includes(x.id)) ?? [];
    const subjects = this.base?.items ?? this.w.proposal?.trip.items ?? [];
    const lodging = /accommodation|lodging|hotel|stays?|rooms?/i.test(
      this.reason,
    );
    const relevant = subjects.filter((x) => {
      if (affected.length) return affected.some((leg) => leg.date === x.date);
      if (lodging) return x.kind === "stay";
      return !["food", "commitment"].includes(x.kind);
    });
    const ctx = {
      samplePreview: this.w.sample && !this.w.approved,
      dates: [b.start, b.end],
      route: b.cities,
      routePlaces: placesByNames(b.cities, this.w.placeIds),
      demo: this.w.sample,
      detailedInventoryAvailable: this.w.sample && hasCatalog(b.cities),
      unpricedServices: unpricedServices(b, this.w.sample),
      travelers: b.travelers,
      budgetMAD: b.budget,
      admissionEstimate: this.w.sample ? undefined : admissionSummary(subjects),
      strict: b.strict,
      preferences: b.interests,
      protected: b.commitments,
      approvedVersion: this.w.version,
      approvedCostMAD: this.w.sample
        ? budget(this.base?.items ?? []).total / 100
        : null,
      unavailable: this.w.canceled,
      affected: affected.map((x) => ({
        id: x.id,
        from: x.from,
        city: x.city,
        date: x.date,
      })),
      currentItems: relevant.map((x) => ({
        id: x.id,
        title: x.title,
        costMAD: x.cents === null ? null : x.cents / 100,
      })),
      pending: this.w.proposal
        ? {
            id: this.w.proposal.id,
            costMAD: this.w.sample
              ? budget(this.w.proposal.trip.items).total / 100
              : null,
            reason: this.w.proposal.reason,
          }
        : null,
      recentMessages: this.w.messages.slice(-4),
      rejected: this.excluded,
    };
    this.log(
      "context",
      "Trip context assembled",
      b.cities.join(" → ") +
        " · " +
        b.start +
        " to " +
        b.end +
        " · " +
        b.travelers +
        " traveler(s) · " +
        b.budget +
        " MAD · " +
        relevant.length +
        " relevant items. Protected: " +
        (b.commitments
          .map((c) => c.title + " in " + c.city + ", arrive by " + c.arriveBy)
          .join(" | ") || "none") +
        ". Affected: " +
        (affected.map((x) => x.id).join(", ") || "none") +
        ".",
    );
    return ctx;
  }
  private beginCall(name: string, input: string) {
    if (++this.calls > 12 || Date.now() - this.w.busySince > 90000)
      throw new Error("Execution limit reached. Narrow the request and retry.");
    if (this.db.raw()?.activeRun !== this.run)
      throw new Error("This run is no longer active.");
    const start = performance.now();
    this.log("start", name, input);
    return start;
  }
  async lookup<T>(
    name: string,
    input: string,
    request: () => Promise<T>,
    summary: (value: T) => string,
  ) {
    const start = this.beginCall(name, input);
    try {
      const value = await request();
      this.log(
        "tool",
        name,
        summary(value),
        undefined,
        Math.round(performance.now() - start),
      );
      return value;
    } catch (e) {
      this.log(
        "error",
        name,
        e instanceof Error ? e.message : "Lookup failed.",
      );
      throw e;
    }
  }
  call<T>(
    name: string,
    input: string,
    fn: () => T,
    summary: (value: T) => string,
    source?: Source,
  ): T {
    const start = this.beginCall(name, input);
    try {
      const value = fn();
      this.log(
        "tool",
        name,
        summary(value),
        source,
        Math.round(performance.now() - start),
      );
      return value;
    } catch (e) {
      this.log("error", name, e instanceof Error ? e.message : "Tool failed.");
      throw e;
    }
  }
  search(kind: "transport" | "stay" | "experience") {
    const names = {
      transport: "search_transport",
      stay: "search_accommodation",
      experience: "search_local_experiences",
    };
    return this.call(
      names[kind],
      this.brief.cities.join(" → ") +
        " · " +
        this.brief.start +
        " to " +
        this.brief.end,
      () => {
        const list = inventory(this.brief, this.catalog)[kind].filter(
          (x) =>
            !this.w.canceled.includes(x.id) && !this.excluded.includes(x.id),
        );
        this.retrieved[kind] = list;
        for (const x of list) this.seen.add(x.id);
        if (kind === "transport" && this.base) {
          const leg = this.base.items.find((x) =>
            this.w.canceled.includes(x.id),
          );
          if (leg) {
            this.options = replacements(
              this.base,
              leg,
              this.w.canceled,
              this.excluded,
              this.catalog,
            );
            for (const option of this.options) {
              const fails = option.checks.filter((x) => !x.ok);
              this.log(
                fails.length ? "violation" : "validation",
                option.title,
                fails.length
                  ? fails.map((x) => x.detail).join(" ")
                  : "Venue arrival " +
                      option.arrival +
                      " · feasible at " +
                      mad(option.cents) +
                      " MAD.",
                "SIMULATED",
              );
            }
          }
        }
        return list;
      },
      (r) =>
        r.length +
        " candidate visits or services. " +
        r
          .slice(0, 4)
          .map(
            (x) =>
              x.title +
              " · " +
              x.date +
              " · " +
              (x.cents === null ? "price unknown" : mad(x.cents) + " MAD"),
          )
          .join(" | "),
      !this.w.sample
        ? undefined
        : kind !== "experience"
          ? "SIMULATED"
          : "CURATED",
    );
  }
  setBrief(b: Brief) {
    if (!this.w.sample && b.commitments.some((c) => c.simulated))
      throw new Error("Sample commitments are disabled.");
    if (
      !hasCatalog(b.cities) &&
      JSON.stringify(b.cities) !== JSON.stringify(this.brief.cities)
    )
      throw new Error(
        "Select these stops in New journey so the itinerary uses their exact geographic IDs.",
      );
    outline(b);
    const previous = this.brief;
    const explicitBudget =
      this.reason
        .replaceAll(",", "")
        .match(/\d+(?:\.\d+)?/g)
        ?.some((value) => Number(value) === b.budget) &&
      /budget|cap|limit|mad\b|dirham|spend|maximum/i.test(this.reason);
    if (previous.budget !== b.budget && !explicitBudget)
      throw new Error(
        "Changing the budget requires an explicit traveler-supplied amount.",
      );
    if (
      previous.strict &&
      !b.strict &&
      !/flexible|soft|target|not strict/i.test(this.reason)
    )
      throw new Error("The traveler has specified a strict budget.");
    if (
      !this.base &&
      !this.w.sample &&
      previous.commitments.some(
        (c) =>
          !b.commitments.some(
            (d) =>
              c.city === d.city &&
              c.venue === d.venue &&
              c.date === d.date &&
              c.arriveBy === d.arriveBy &&
              c.start === d.start &&
              c.end === d.end,
          ),
      )
    )
      throw new Error(
        "The confirmed trip brief includes a protected commitment.",
      );
    if (
      this.base &&
      this.base.brief.commitments.some(
        (c) =>
          !b.commitments.some(
            (d) =>
              c.title === d.title &&
              c.city === d.city &&
              c.date === d.date &&
              c.start === d.start &&
              c.end === d.end &&
              c.arriveBy === d.arriveBy &&
              c.venue === d.venue,
          ),
      )
    )
      throw new Error("Preserve all protected commitments.");
    this.brief = b;
    this.seen.clear();
    this.retrieved = {};
    this.options = [];
    for (const x of this.base?.items ?? []) this.seen.add(x.id);
  }
  assemble(economy: boolean, preferredIds: string[], reason: string) {
    if (this.base) throw new Error("Use a patch for an approved trip.");
    const {
      transport = this.w.sample ? undefined : [],
      stay = this.w.sample ? undefined : [],
      experience,
    } = this.retrieved;
    if (!transport || !stay || !experience)
      return {
        valid: false,
        detail: this.w.sample
          ? "Retrieve transport, accommodation and experience options for this brief first."
          : "Retrieve local experiences for this brief first.",
      };
    return this.call(
      "assemble_itinerary",
      !this.w.sample
        ? "Schedule sourced places"
        : economy
          ? "Economy rooms"
          : "Courtyard rooms",
      () => {
        const records = [...transport, ...stay, ...experience];
        let chosen = suggest(
          this.brief,
          { transport, stay, experience },
          economy,
          [],
          this.comparisons,
        );
        for (const id of preferredIds) {
          const pick = records.find((x) => x.id === id);
          if (!pick) throw new Error("Unknown preferred option: " + id);
          chosen = chosen.filter(
            (x) =>
              (x.date !== pick.date ||
                x.kind !== pick.kind ||
                (pick.visit && x.start !== pick.start)) &&
              (!pick.url || !pick.visit || x.url !== pick.url),
          );
          chosen.push(pick);
        }
        return this.stage(
          chosen.map((x) => x.id),
          [],
          reason,
        );
      },
      (r) =>
        r.valid
          ? "Feasible day-by-day proposal staged."
          : "Constraint feedback returned for repair.",
    );
  }
  candidate(add: string[], remove: string[]) {
    const ids = (this.base?.items ?? [])
      .filter(
        (x) =>
          !["food", "commitment"].includes(x.kind) && !remove.includes(x.id),
      )
      .map((x) => x.id);
    return resolveItems(this.brief, [...ids, ...add], this.seen, this.catalog);
  }
  stage(add: string[], remove: string[], reason: string) {
    return this.call(
      "propose_itinerary_change",
      add.length + " selections · " + remove.length + " removals",
      () => {
        const trip = this.candidate(add, remove),
          checks = validate(trip, this.w.canceled, this.base, this.catalog);
        const affected =
          this.base?.items.filter((x) => this.w.canceled.includes(x.id)) ?? [];
        if (affected.length && this.base) {
          const difference = changes(this.base, trip);
          const minimal =
            difference.removed.every((x) =>
              affected.some((a) => a.id === x.id),
            ) &&
            difference.added.every(
              (x) =>
                x.kind === "transport" &&
                affected.some(
                  (a) =>
                    a.city === x.city && a.from === x.from && a.date === x.date,
                ),
            ) &&
            JSON.stringify({
              ...this.base.brief,
              budget: trip.brief.budget,
              strict: trip.brief.strict,
            }) === JSON.stringify(trip.brief);
          checks.push({
            code: "SCOPE",
            ok: minimal,
            detail: minimal
              ? "Unaffected days and commitments are preserved."
              : "Cancellation recovery may only replace the disrupted journey.",
            ids: affected.map((x) => x.id),
          });
        }
        if (!this.w.sample) {
          trip.comparisons = Object.fromEntries(
            trip.items.flatMap((x) =>
              this.comparisons[x.id] ? [[x.id, this.comparisons[x.id]]] : [],
            ),
          );
          this.log(
            "validation",
            "Opening hours checked",
            checks.find((c) => c.code === "HOURS")!.detail,
          );
        }
        const failed = checks.filter((x) => !x.ok);
        this.log(
          "budget",
          this.w.sample ? "Budget calculated" : "Admission estimate",
          !this.w.sample
            ? admissionSummary(trip.items).label +
                ". Total trip cost is unknown."
            : mad(budget(trip.items).total) +
                " MAD across " +
                trip.items.length +
                " items.",
        );
        if (failed.length) {
          this.log(
            "violation",
            "Candidate failed validation",
            failed.map((x) => x.detail).join(" "),
          );
          if (++this.repairs > 2)
            throw new Error(
              "Repair limit reached. " + failed.map((x) => x.detail).join(" "),
            );
          return { valid: false, checks: failed };
        }
        const diff = changes(this.base, trip);
        if (
          this.base &&
          !diff.added.length &&
          !diff.removed.length &&
          JSON.stringify(this.brief) === JSON.stringify(this.base.brief)
        )
          return {
            valid: false,
            checks: [{ detail: "The proposal contains no change." }],
          };
        const gaps = unpricedServices(trip.brief, this.w.sample);
        this.draft = {
          id: randomUUID(),
          base: this.w.version,
          trip,
          reason: !this.w.sample
            ? reason +
              " Guide rates are estimates. Confirm access and exceptional closures before travel."
            : gaps.length
              ? reason +
                " The estimate excludes " +
                [...new Set(gaps.map((g) => g.title))].join(", ") +
                "."
              : reason,
          checks,
          options: this.options,
        };
        this.log(
          "validation",
          "Itinerary validated",
          checks.map((c) => c.detail).join(" "),
        );
        return { valid: true, checks };
      },
      (r) => (r.valid ? "Valid proposal prepared." : "Candidate needs repair."),
    );
  }
  local(action: "plan" | "cheaper" | "recover") {
    this.log(
      "runtime",
      "Local planner started",
      "Deterministic catalog search and validation.",
    );
    if (action === "recover" && this.base) {
      const leg = this.base.items.find((x) => this.w.canceled.includes(x.id));
      if (!leg) throw new Error("There is no open cancellation.");
      this.search("transport");
      const selected = this.options.find((x) => x.checks.every((c) => c.ok));
      if (!selected)
        throw new Error(
          "No available alternative meets the protected timing and budget. Review the failed checks or adjust the trip constraints.",
        );
      this.stage(
        [selected.id],
        [leg.id],
        "Replace the canceled " +
          leg.title.toLowerCase() +
          " with " +
          selected.title.toLowerCase() +
          ". Arrival at the venue or onward stop is estimated at " +
          selected.arrival +
          ".",
      );
    } else if (action === "cheaper" && this.base) {
      if (!this.w.sample)
        return "Accommodation prices are unavailable for this trip.";
      const found = this.search("stay"),
        before = this.base.items.filter((x) => x.kind === "stay");
      const swaps = before
        .map((x) => ({
          old: x,
          new: found
            .filter(
              (y) =>
                y.city === x.city &&
                y.date === x.date &&
                y.cents !== null &&
                x.cents !== null &&
                y.cents < x.cents,
            )
            .sort((a, b) => a.cents! - b.cents!)[0],
        }))
        .filter((x) => x.new);
      if (!swaps.length)
        throw new Error(
          "The catalog has no cheaper available stays for these dates.",
        );
      this.stage(
        swaps.map((x) => x.new.id),
        swaps.map((x) => x.old.id),
        "Switch to lower-cost rooms for the same cities and nights.",
      );
    } else {
      const inv = {
        transport: this.w.sample ? this.search("transport") : [],
        stay: this.w.sample ? this.search("stay") : [],
        experience: this.search("experience"),
      };
      const remove =
        this.base?.items
          .filter((x) => !["food", "commitment"].includes(x.kind))
          .map((x) => x.id) ?? [];
      for (const cheap of [false, true]) {
        const items = suggest(this.brief, inv, cheap, [], this.comparisons);
        const result = this.stage(
          items.map((x) => x.id),
          remove,
          cheap
            ? "Lower-cost stays and activities fit the travel brief."
            : "A day-by-day route based on your destinations, interests and protected commitments.",
        );
        if (result.valid) break;
        if (cheap || !this.w.sample) {
          const failures = result.checks.map((c) => c.detail).join(" ");
          throw new Error("No itinerary fits this brief. " + failures);
        }
        this.log(
          "repair",
          "Searching lower-cost options",
          result.checks.map((c) => c.detail).join(" "),
        );
      }
    }
    if (!this.draft)
      throw new Error(
        "No feasible proposal found for the current dates, budget and commitments.",
      );
    return "Your proposal is ready for review.";
  }
}
