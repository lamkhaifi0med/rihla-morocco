import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateTime } from "luxon";
import { act } from "../src/server/actions";
import { Store } from "../src/server/store";
import { forecast, weatherWithFallback } from "../src/server/weather";
import {
  inventory,
  replacements,
  suggest,
  validate,
} from "../src/domain/planner";
import { essentials, outline } from "../src/domain/catalog";
import { briefSchema, budget, changes, sampleBrief } from "../src/domain/model";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("travel harness", () => {
  let db: Store;
  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("RIHLA_DEMO", "1");
    db = new Store(":memory:");
  });
  afterEach(() => {
    db.db.close();
    vi.unstubAllEnvs();
  });
  const current = () => db.current();
  const decide = (approve = true) =>
    db.decision(current().id, current().proposal!.id, approve);
  const cancel = async () => {
    const leg = current().approved!.items.find((x) => x.kind === "transport")!;
    await act(db, {
      action: "cancel",
      workspace: current().id,
      itemId: leg.id,
    });
    return leg;
  };
  it("generates four-city plans from actual catalog searches before human acceptance", async () => {
    decide(false);
    await act(db, { action: "retry", workspace: current().id });
    const w = current();
    expect(w.approved).toBeNull();
    expect(w.proposal?.trip.brief.cities).toHaveLength(4);
    expect(
      w.proposal!.trip.items.filter((x) => x.kind === "stay"),
    ).toHaveLength(6);
    expect(budget(w.proposal!.trip.items).total).toBeGreaterThan(0);
    expect(
      db
        .rows(w.id)
        .filter((e) => e.type === "tool")
        .map((e) => e.title),
    ).toEqual(
      expect.arrayContaining([
        "search_transport",
        "search_local_experiences",
        "search_accommodation",
      ]),
    );
  });
  it("uses saved cities and nights when finding cheaper rooms", async () => {
    decide();
    const old = current().approved!;
    await act(db, {
      action: "message",
      workspace: current().id,
      message: "Make my accommodation cheaper.",
    });
    const p = current().proposal!;
    expect(p.trip.brief).toEqual(old.brief);
    expect(budget(p.trip.items).total).toBeLessThan(budget(old.items).total);
    expect(changes(old, p.trip).removed.every((x) => x.kind === "stay")).toBe(
      true,
    );
  });
  it("rejects late arrivals and compares the complete trip cost", () => {
    decide();
    const t = current().approved!,
      leg = t.items.find((x) => x.kind === "transport")!;
    const options = replacements(t, leg, [leg.id], [], "demo");
    expect(
      options
        .find((x) => x.id.endsWith("coach"))!
        .checks.some((c) => !c.ok && c.code === "ARRIVAL"),
    ).toBe(true);
    expect(
      options
        .find((x) => x.id.endsWith("transfer"))!
        .checks.some((c) => !c.ok && c.code === "BUDGET"),
    ).toBe(true);
    expect(options.filter((x) => x.checks.every((c) => c.ok))).toHaveLength(1);
  });
  it("replans a real cancellation and atomically commits only the approved replacement", async () => {
    decide();
    const old = current().approved!,
      leg = await cancel(),
      p = current().proposal!;
    expect(current().approved).toEqual(old);
    const diff = changes(old, p.trip);
    expect(diff.removed.map((x) => x.id)).toEqual([leg.id]);
    expect(diff.added).toHaveLength(1);
    expect(p.trip.brief.commitments).toEqual(old.brief.commitments);
    decide();
    db.decision(current().id, p.id, true);
    expect(current().version).toBe(2);
    expect(
      budget(current().approved!.items).total - budget(old.items).total,
    ).toBe(6000);
  });
  it("preserves unresolved cancellation on rejection and excludes the declined alternative", async () => {
    decide();
    const old = current().approved;
    const leg = await cancel();
    decide(false);
    expect(current().approved).toEqual(old);
    expect(current().canceled).toContain(leg.id);
    await expect(
      act(db, { action: "retry", workspace: current().id }),
    ).rejects.toThrow("No available alternative");
    expect(current().proposal).toBeNull();
    expect(current().activeRun).toBeNull();
  });
  it("refuses infeasible constraints and fabricated prices", () => {
    const b = briefSchema.parse({ ...sampleBrief, budget: 1 }),
      t = {
        brief: b,
        items: [
          ...suggest(b, inventory(b, "demo"), true),
          ...essentials(b, true),
        ],
      };
    expect(
      validate(t, [], null, "demo").some((c) => c.code === "BUDGET" && !c.ok),
    ).toBe(true);
    expect(
      validate({ ...t, brief: { ...b, strict: false } }, [], null, "demo").find(
        (c) => c.code === "BUDGET",
      )?.ok,
    ).toBe(true);
    t.items[0] = { ...t.items[0], cents: 1 };
    expect(
      validate(t, [], null, "demo").some((c) => c.code === "EVIDENCE" && !c.ok),
    ).toBe(true);
  });
  it("revalidates a proposal after availability changes", async () => {
    decide();
    await cancel();
    const p = current().proposal!;
    const id = changes(current().approved, p.trip).added[0].id;
    db.mutate(current().id, (w) => {
      w.canceled.push(id);
    });
    expect(() => decide()).toThrow("canceled");
    expect(current().version).toBe(1);
  });
  it("invalidates old decisions and runs on reset", async () => {
    const old = current();
    await act(db, { action: "reset", workspace: old.id });
    expect(current().id).not.toBe(old.id);
    expect(current().version).toBe(0);
    expect(current().canceled).toEqual([]);
    expect(() => db.decision(old.id, old.proposal!.id, true)).toThrow("reset");
  });
  it("persists approvals and pending proposals through a database reopen", () => {
    const dir = mkdtempSync(join(tmpdir(), "rihla-test-")),
      file = join(dir, "state.db");
    const first = new Store(file),
      w = first.current();
    first.decision(w.id, w.proposal!.id, true);
    first.db.close();
    const second = new Store(file);
    expect(second.view().version).toBe(1);
    expect(second.view().events.some((e) => e.type === "decision")).toBe(true);
    second.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  it("counts rooms, travelers, nights and cents using declared units", () => {
    const b = { ...sampleBrief, travelers: 3 };
    const t = suggest(b, inventory(b, "demo"), false);
    const result = budget([...t, ...essentials(b, true)]);
    expect(result.categories.stay).toBe(6 * 2 * 24500);
    expect(result.categories.food).toBe(7 * 3 * 8500);
  });
  it("checks trip dates, route order, and impossible protected commitments", () => {
    expect(() => outline({ ...sampleBrief, end: "2030-06-15" })).toThrow();
    expect(() =>
      outline({
        ...sampleBrief,
        commitments: [
          {
            ...sampleBrief.commitments[0],
            date: sampleBrief.start,
            city: "Tangier",
          },
        ],
      }),
    ).toThrow();
  });
  it("handles provider failure and out-of-range weather without claiming live data", async () => {
    const today = DateTime.now().setZone("Africa/Casablanca").toISODate()!;
    const fail = vi.fn().mockRejectedValue(new Error("timeout"));
    await expect(forecast("Rabat", today, fail)).rejects.toThrow("timeout");
    const far = await forecast("Tangier", "2030-06-15", fail);
    expect(far.available).toBe(false);
    expect(fail).toHaveBeenCalledTimes(1);
    const log = vi.fn();
    const fallback = await weatherWithFallback("Rabat", today, log, fail);
    expect(fallback.available).toBe(false);
    expect(log.mock.calls.map((x) => x[0])).toEqual(["error", "fallback"]);
  });
});
