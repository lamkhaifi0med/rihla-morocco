import { expect, it } from "vitest";
import { Store } from "../src/server/store";
import { act } from "../src/server/actions";
import { sampleBrief, changes } from "../src/domain/model";
import { mkdirSync, writeFileSync } from "node:fs";

it.skipIf(process.env.RIHLA_LIVE_SMOKE !== "1")(
  "uses the configured model to plan activities with a missing fare and look up a landmark",
  async () => {
    const db = new Store(":memory:");
    try {
      const brief = {
        ...sampleBrief,
        cities: ["Tangier", "Casablanca", "Marrakech", "Essaouira"],
        commitments: [],
        budget: 6000,
      };
      await act(db, { action: "new", workspace: db.current().id, brief });
      const w = db.view();
      const visits = w.proposal!.trip.items.filter(
        (i) => i.kind === "experience",
      );
      expect(new Set(visits.map((x) => x.date)).size).toBe(7);
      expect(visits.length).toBeGreaterThan(7);
      expect(
        visits.every(
          (x) =>
            (x.cents === null || x.visit?.unit === x.cents) &&
            x.url?.startsWith("https://www.wikidata.org/"),
        ),
      ).toBe(true);
      expect(w.events.some((e) => e.type === "runtime_end")).toBe(true);
      expect(
        w.events.some(
          (e) => e.type === "tool" && e.title === "assemble_itinerary",
        ),
      ).toBe(true);
      await act(db, {
        action: "message",
        workspace: w.id,
        message:
          "Look up the medina of Essaouira using the attraction tool and give me its Wikidata link. Just answer my question.",
      });
      expect(
        db
          .rows(w.id)
          .some((e) => e.type === "tool" && e.title === "lookup_attractions"),
      ).toBe(true);
      expect(db.current().messages.at(-1)?.text).toContain("Q11858823");
      expect(db.current().proposal?.id).toBe(w.proposal?.id);
    } finally {
      db.db.close();
    }
  },
  125000,
);

it.skipIf(process.env.RIHLA_LIVE_SMOKE !== "1")(
  "routes a geographic question through sourced city and distance tools",
  async () => {
    const db = new Store(":memory:");
    try {
      const trip = db.current();
      await act(db, {
        action: "message",
        workspace: trip.id,
        message:
          "How far by road is Asilah from Tangier in Morocco? Look up Asilah, measure the route and tell me how the distance was measured.",
      });
      const used = db
        .rows(trip.id)
        .filter((e) => e.type === "tool")
        .map((e) => e.title);
      expect(used).toEqual(
        expect.arrayContaining(["search_cities", "get_route_distances"]),
      );
      expect(db.current().messages.at(-1)?.text).toMatch(/km|kilomet/i);
      expect(db.current().proposal?.id).toBe(trip.proposal?.id);
    } finally {
      db.db.close();
    }
  },
  110000,
);

it.skipIf(process.env.RIHLA_LIVE_SMOKE !== "1")(
  "runs live OpenAI planning, cancellation, comparison and human approval",
  async () => {
    const db = new Store(":memory:");
    try {
      const init = db.create(sampleBrief, true);
      db.decision(init.id, init.proposal!.id, false);
      await act(db, { action: "retry", workspace: init.id });
      let w = db.current();
      expect(
        w.proposal,
        "Live agent should stage a valid four-city itinerary. " +
          w.messages.at(-1)?.text,
      ).toBeTruthy();
      const searches = db
        .rows(w.id)
        .filter((e) => e.type === "tool")
        .map((e) => e.title);
      expect(searches).toEqual(
        expect.arrayContaining([
          "search_transport",
          "search_accommodation",
          "search_local_experiences",
        ]),
      );
      db.decision(w.id, w.proposal!.id, true);
      w = db.current();
      const original = w.approved!;
      const leg = original.items.find(
        (x) => x.kind === "transport" && x.city === "Casablanca",
      )!;
      await act(db, { action: "cancel", workspace: w.id, itemId: leg.id });
      w = db.current();
      expect(w.approved).toEqual(original);
      expect(w.proposal, w.messages.at(-1)?.text).toBeTruthy();
      expect(w.proposal!.options.some((o) => o.checks.some((c) => !c.ok))).toBe(
        true,
      );
      expect(
        changes(original, w.proposal!.trip).removed.map((x) => x.id),
      ).toEqual([leg.id]);
      db.decision(w.id, w.proposal!.id, true);
      expect(db.current().version).toBe(2);
      if (process.env.RIHLA_SAVE_REHEARSAL === "1") {
        mkdirSync("public/demo", { recursive: true });
        writeFileSync(
          "public/demo/rehearsal.json",
          JSON.stringify(
            {
              recordedAt: new Date().toISOString(),
              model: process.env.OPENAI_MODEL || "gpt-5.4-mini",
              events: db.rows(w.id),
            },
            null,
            2,
          ),
        );
      }
    } finally {
      db.db.close();
    }
  },
  210000,
);

it.skipIf(process.env.RIHLA_LIVE_SMOKE !== "1")(
  "clarifies a new natural-language request and remembers the supplied brief",
  async () => {
    const db = new Store(":memory:");
    try {
      const w = db.current();
      await act(db, {
        action: "message",
        workspace: w.id,
        message:
          "I want to plan an entirely new Morocco trip. I have not given you my dates, destinations or budget yet. What do you need?",
      });
      expect(db.current().version).toBe(0);
      expect(db.current().proposal?.id).toBe(w.proposal?.id);
      expect(db.current().messages.at(-1)?.text).toMatch(/date|budget/i);
      await act(db, {
        action: "message",
        workspace: w.id,
        message:
          "Plan it for one traveler from 2030-07-02 through 2030-07-05. Visit Casablanca then Rabat. I enjoy architecture. Strict maximum 1800 MAD. No football match or other fixed commitment on this new trip.",
      });
      const proposed = db.current().proposal!;
      expect(proposed.trip.brief.cities).toEqual(["Casablanca", "Rabat"]);
      expect(proposed.trip.brief.start).toBe("2030-07-02");
      expect(proposed.trip.brief.budget).toBe(1800);
      expect(proposed.trip.brief.commitments).toEqual([]);
      expect(db.current().approved).toBeNull();
    } finally {
      db.db.close();
    }
  },
  210000,
);
