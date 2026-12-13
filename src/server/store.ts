import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  briefSchema,
  sampleBrief,
  type Brief,
  type EventRow,
  type View,
  type Workspace,
} from "../domain/model";
import { essentials, outline } from "../domain/catalog";
import { placesByNames, placesByIds } from "./geography";
import { placeLabels } from "../domain/geography";
import { inventory, suggest, validate } from "../domain/planner";

export class Store {
  db: DatabaseSync;
  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;
      CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS event (seq INTEGER PRIMARY KEY AUTOINCREMENT, workspace TEXT, json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS event_workspace ON event(workspace,seq);`);
  }
  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = fn();
      this.db.exec("COMMIT");
      return value;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  raw(): Workspace | undefined {
    const row = this.db.prepare("SELECT json FROM workspace WHERE id=1").get();
    return row ? JSON.parse(String(row.json)) : undefined;
  }
  save(w: Workspace) {
    this.db
      .prepare("INSERT OR REPLACE INTO workspace VALUES(1,?)")
      .run(JSON.stringify(w));
  }
  event(
    id: string,
    run: string,
    type: string,
    title: string,
    detail: string,
    extra: Partial<Pick<EventRow, "ms" | "source">> = {},
  ) {
    this.db.prepare("INSERT INTO event(workspace,json) VALUES(?,?)").run(
      id,
      JSON.stringify({
        run,
        type,
        title,
        detail,
        at: new Date().toISOString(),
        ...extra,
      }),
    );
  }
  rows(id: string): EventRow[] {
    return this.db
      .prepare(
        "SELECT * FROM (SELECT seq,json FROM event WHERE workspace=? ORDER BY seq DESC LIMIT 250) ORDER BY seq",
      )
      .all(id)
      .map((r) => ({ ...JSON.parse(String(r.json)), seq: Number(r.seq) }));
  }
  create(brief: Brief, sample: boolean, placeIds?: number[]) {
    const b = briefSchema.parse(brief);
    if (!sample && b.commitments.some((c) => c.simulated))
      throw new Error(
        "Enter a real traveler commitment or remove the sample event.",
      );
    const places = placeIds ? placesByIds(placeIds) : placesByNames(b.cities);
    if (
      placeLabels(places).some((name, i) => b.cities[i] !== name) ||
      places.length !== b.cities.length
    )
      throw new Error("Destination names must match the selected place IDs.");
    outline(b);
    const w: Workspace = {
      placeIds: places.map((p) => p.id),
      id: randomUUID(),
      version: 0,
      brief: b,
      approved: null,
      proposal: null,
      canceled: [],
      rejected: [],
      messages: [],
      activeRun: null,
      busySince: 0,
      sample,
      lastDecision: null,
    };
    if (sample) {
      const start = performance.now(),
        inv = inventory(b, "demo");
      const trip = {
        brief: b,
        demo: true as const,
        items: [...suggest(b, inv, false), ...essentials(b, true)],
      };
      const checks = validate(trip, [], null, "demo");
      if (checks.some((x) => !x.ok))
        throw new Error("Sample fixture failed validation.");
      w.proposal = {
        id: randomUUID(),
        base: 0,
        trip,
        reason:
          "Review the four-city sample itinerary before adding it to your journey.",
        options: [],
        checks,
      };
      this.event(
        w.id,
        "preview",
        "context",
        "Sample trip loaded",
        b.cities.join(" → "),
      );
      this.event(
        w.id,
        "preview",
        "tool",
        "Local catalog searched",
        Object.values(inv).flat().length + " dated options retrieved.",
        { source: "SIMULATED" },
      );
      this.event(
        w.id,
        "preview",
        "validation",
        "Sample itinerary validated",
        checks.map((x) => x.detail).join(" "),
        { ms: Math.round(performance.now() - start) },
      );
      this.event(
        w.id,
        "preview",
        "proposal",
        "Awaiting traveler approval",
        "The sample is a local preview. Approve it to establish trip version 1.",
      );
    }
    this.save(w);
    return w;
  }
  current() {
    return (
      this.raw() ??
      this.transaction(
        () =>
          this.raw() ??
          (process.env.RIHLA_DEMO === "1"
            ? this.create(sampleBrief, true)
            : this.create({ ...sampleBrief, commitments: [] }, false)),
      )
    );
  }
  view(): View {
    const w = this.current();
    if (w.activeRun && Date.now() - w.busySince > 105000) {
      this.mutate(w.id, (current) => {
        if (current.activeRun && Date.now() - current.busySince > 105000) {
          this.event(
            current.id,
            current.activeRun,
            "error",
            "Run expired",
            "Retry planning with the last saved trip.",
          );
          current.activeRun = null;
        }
      });
      return this.view();
    }
    return {
      ...w,
      events: this.rows(w.id),
      online: Boolean(process.env.OPENAI_API_KEY?.trim()),
      model: process.env.OPENAI_MODEL || "gpt-5.4-mini",
      routePlaces: placesByNames(
        (w.approved ?? w.proposal?.trip)?.brief.cities ?? w.brief.cities,
        w.placeIds,
      ),
    };
  }
  mutate<T>(id: string, fn: (w: Workspace) => T): T {
    return this.transaction(() => {
      const w = this.raw();
      if (!w || w.id !== id)
        throw new Error("This workspace was reset. Refresh and try again.");
      const result = fn(w);
      this.save(w);
      return result;
    });
  }
  decision(id: string, proposalId: string, approve: boolean) {
    this.mutate(id, (w) => {
      if (
        w.lastDecision?.id === proposalId &&
        w.lastDecision.approve === approve
      )
        return;
      if (w.activeRun)
        throw new Error("Wait for the current run before deciding.");
      const p = w.proposal;
      if (!p || p.id !== proposalId || p.base !== w.version)
        throw new Error("This proposal is no longer current.");
      if (approve) {
        const checks = validate(
          p.trip,
          w.canceled,
          w.approved,
          w.sample ? "demo" : w.attractions,
        );
        if (checks.some((x) => !x.ok))
          throw new Error(
            checks
              .filter((x) => !x.ok)
              .map((x) => x.detail)
              .join(" "),
          );
        w.approved = p.trip;
        w.placeIds = placesByNames(p.trip.brief.cities, w.placeIds).map(
          (p) => p.id,
        );
        w.brief = p.trip.brief;
        w.version++;
        w.rejected = [];
      } else if (w.approved) {
        const old = new Set(w.approved.items.map((x) => x.id));
        w.rejected.push(
          ...p.trip.items.filter((x) => !old.has(x.id)).map((x) => x.id),
        );
      }
      w.lastDecision = { id: p.id, approve };
      w.proposal = null;
      this.event(
        w.id,
        p.id,
        "decision",
        approve ? "Itinerary approved" : "Proposal rejected",
        approve
          ? "Committed trip version " + w.version + "."
          : "The approved itinerary is preserved.",
      );
      w.messages.push({
        role: "assistant",
        text: approve
          ? "Your itinerary is approved and saved as version " + w.version + "."
          : "Proposal rejected. You can request another option.",
      });
    });
  }
}
const host = globalThis as typeof globalThis & { rihlaStore?: Store };
export function store() {
  return (host.rihlaStore ??= new Store(
    process.env.RIHLA_DB ||
      resolve(
        ".local",
        process.env.RIHLA_DEMO === "1" ? "demo.sqlite" : "rihla.sqlite",
      ),
  ));
}
