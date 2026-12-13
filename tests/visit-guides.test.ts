import { citedNote } from "../src/server/research";
import { expect, it } from "vitest";
import { placesByIds } from "../src/server/geography";
import { visitGuides } from "../src/server/visit-guides";
import { visitorInfo, guideUrl } from "../src/domain/attractions";

it("retains price categories and only links matching entity IDs", async () => {
  const [city] = placesByIds([2542997]);
  const guides = await visitGuides([city], async (url) => {
    expect(new URL(String(url)).hostname).toBe("en.wikivoyage.org");
    return Response.json({
      query: {
        pages: [
          {
            title: city.name,
            revisions: [
              {
                revid: 42,
                slots: {
                  main: {
                    content: [
                      "{{see | name=One | hours=10:00–17:00 | price=Adult 70 MAD, child 30 MAD | wikidata=Q123 | lastedit=2023-01 }}",
                      "{{do | name=Nearby | lat=31.634 | long=-7.99 | price=Free }}",
                      "{{see | name=Distant | lat=12 | long=-7.99 | price=Free }}",
                      "{{eat | name=Restaurant | wikidata=Q444 | price=Free }}",
                      "{{see | name=Markup | wikidata=Q222 | hours=<script>bad</script> }}",
                    ].join("\n"),
                  },
                },
              },
            ],
          },
        ],
      },
    });
  });
  const guide = guides[city.id];
  expect(guide.entries).toHaveLength(2);
  expect(guideUrl(guide)).toContain("oldid=42");
  expect(visitorInfo(guide, "Q123")).toMatchObject({
    price: "Adult 70 MAD, child 30 MAD",
    updated: "2023-01",
    hours: "10:00–17:00",
  });
  expect(visitorInfo(guide, "Q444")).toBeUndefined();
  expect(guide.entries[1].wikidata).toBeUndefined();
});
it("keeps source revisions when offline and does not infer unmatched prices", async () => {
  const [m, e] = placesByIds([2542997, 2549263]);
  const guides = await visitGuides(
    [m, e],
    async () => new Response(null, { status: 429 }),
  );
  expect(guides[m.id].source).toBe("Wikivoyage snapshot");
  expect(visitorInfo(guides[m.id], "Q2465115")?.price).toBeTruthy();
  expect(visitorInfo(guides[e.id], "Q11858823")).toBeUndefined();
});

it("rejects uncited research and renders only hosted search citations", () => {
  const tool = { type: "web_search_call", status: "completed" };
  const note = {
    type: "message",
    content: [
      {
        type: "output_text",
        text: "Open on Monday.",
        annotations: [
          { type: "url_citation", url: "javascript:alert(1)" },
          {
            type: "url_citation",
            url: "https://example.com/visit?utm_source=openai",
          },
        ],
      },
    ],
  };
  expect(() => citedNote([note])).toThrow();
  expect(() => citedNote([tool])).toThrow();
  expect(citedNote([tool, note]).urls).toEqual(["https://example.com/visit"]);
});
