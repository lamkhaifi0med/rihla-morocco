import { it, expect, vi } from "vitest";
import { act } from "../src/server/actions";
import { Store } from "../src/server/store";
import { visitHours } from "../src/domain/visit-rules";

it("enriches missing exact IDs, checks days off and isolates research from approvals", async () => {
  const db = new Store(":memory:");
  try {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubGlobal("fetch", async () => {
      throw Error("offline");
    });
    await act(db, { action: "retry", workspace: db.current().id });
    const w = db.current();
    const museum = w.attractions?.Tangier.references?.Q5221954;
    expect(museum?.price).toBe("30 MAD");
    expect(visitHours(museum?.hours, "2030-06-18", 600, 660)).toBe("closed");
    expect(
      visitHours(
        w.attractions?.Tangier.references?.Q4898811.hours,
        "2030-06-14",
        600,
        660,
      ),
    ).toBe("closed");
    const itemId = w.proposal!.trip.items[0].id;
    vi.stubEnv("OPENAI_API_KEY", "test");
    const lookup = vi.fn(async () =>
      Response.json({
        output: [
          { type: "web_search_call", status: "completed" },
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: "Check with the venue.",
                annotations: [
                  { type: "url_citation", url: "https://example.org/venue" },
                ],
              },
            ],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", lookup);
    await act(db, { action: "research", workspace: w.id, itemId });
    expect(db.current().proposal).toEqual(w.proposal);
    expect(db.current().approved).toBeNull();
    expect(Object.keys(db.current().webNotes ?? {})).toHaveLength(1);
    await expect(
      act(db, { action: "research", workspace: w.id, itemId: "fake" }),
    ).rejects.toThrow("sourced visit");
    expect(lookup).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    db.db.close();
  }
});
