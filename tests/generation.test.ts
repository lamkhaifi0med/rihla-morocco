import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "../src/server/actions";
import { Store } from "../src/server/store";
import { sampleBrief, budget } from "../src/domain/model";
import { validate } from "../src/domain/planner";

const executeAgent = vi.hoisted(() => vi.fn());
vi.mock("../src/server/agent", () => ({ executeAgent }));

const brief = {
  ...sampleBrief,
  cities: ["Casablanca", "Tangier"],
  commitments: [],
};
let db: Store;
beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "test");
  vi.stubGlobal("fetch", async () => {
    throw Error("offline");
  });
  executeAgent.mockReset();
  db = new Store(":memory:");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  db.db.close();
});

it("finishes a stalled initial itinerary and keeps it pending human review", async () => {
  vi.useFakeTimers();
  executeAgent.mockImplementation(() => new Promise(() => {}));
  const pending = act(db, { action: "new", workspace: db.current().id, brief });
  await vi.dynamicImportSettled();
  expect(db.current().activeRun).toBeTruthy();
  await vi.advanceTimersByTimeAsync(20001);
  await pending;
  const w = db.current();
  const trip = w.proposal!.trip;
  expect(w.activeRun).toBeNull();
  expect(w.approved).toBeNull();
  expect(trip.brief).toEqual(brief);
  expect(new Set(trip.items.map((i) => i.date)).size).toBe(7);
  expect(budget(trip.items).hasUnknownPrices).toBe(true);
  expect(
    validate(trip, [], null, w.attractions).every((check) => check.ok),
  ).toBe(true);
  expect(db.rows(w.id).find((e) => e.type === "fallback")?.detail).toMatch(
    /20-second/,
  );
  expect(executeAgent.mock.calls[0][3].aborted).toBe(true);
});

it("builds a validated plan when the model returns only a message", async () => {
  executeAgent.mockResolvedValue("Here is a trip.");
  await act(db, { action: "new", workspace: db.current().id, brief });
  expect(db.current().proposal?.reason).toMatch(/local planner/);
});

it("retries an expired request from the exact saved brief", async () => {
  const w = db.create(brief, false);
  db.event(w.id, "interrupted", "error", "Run expired", "Retry");
  await act(db, { action: "retry", workspace: w.id });
  expect(executeAgent).not.toHaveBeenCalled();
  expect(db.current().proposal?.trip.brief).toEqual(brief);
});

it("keeps the approved trip when arrival at a fixed commitment cannot be verified", async () => {
  const w = db.create(sampleBrief, true);
  db.decision(w.id, w.proposal!.id, true);
  const approved = db.current().approved;
  executeAgent.mockRejectedValue(new Error("Request timed out."));
  await expect(
    act(db, {
      action: "new",
      workspace: w.id,
      brief: {
        ...brief,
        commitments: [
          {
            ...sampleBrief.commitments[0],
            simulated: false,
            city: "Tangier",
            date: "2030-06-18",
          },
        ],
      },
    }),
  ).rejects.toThrow(/cannot be verified/);
  expect(db.current().approved).toEqual(approved);
  expect(db.current().activeRun).toBeNull();
});
