import { it, expect } from "vitest";
import {
  visitHours,
  entryRate,
  admissionSummary,
} from "../src/domain/visit-rules";
import { inventory, suggest, validate } from "../src/domain/planner";
import { sampleBrief, type AttractionIndex } from "../src/domain/model";

it("checks the entire visit against weekday, split and special hours in Morocco", () => {
  const fri = "2030-06-14",
    sat = "2030-06-15",
    tue = "2030-06-18";
  expect(visitHours("Wed-Mon 09:00–17:00", tue, 600, 660)).toBe("closed");
  expect(visitHours("Wed-Mon 09:00–17:00", fri, 960, 1020)).toBe("listed");
  expect(visitHours("Tue-Sat 09:30–13:00 and 14:00–17:00", fri, 750, 810)).toBe(
    "closed",
  );
  expect(visitHours("09:00-19:00 (closed Sat)", sat, 600, 660)).toBe("closed");
  expect(
    visitHours(
      "09:00–19:00 daily (during Ramadan 09:00–16:30), closed for religious holidays",
      fri,
      990,
      1050,
    ),
  ).toBe("closed");
  expect(
    visitHours(
      "Tours: Sat-Thu 10:00, 11:00; Fri 08:00 and 14:00",
      fri,
      600,
      660,
    ),
  ).toBe("closed");
  expect(
    visitHours(
      "Tours: Sat-Thu 10:00, 11:00; Fri 08:00 and 14:00",
      fri,
      840,
      900,
    ),
  ).toBe("tour");
  expect(visitHours(undefined, fri, 840, 900)).toBe("unknown");
});
it("keeps unknown amounts separate from free admission and respects tiers", () => {
  expect(entryRate("Free entrance")?.unit).toBe(0);
  expect(
    entryRate(
      "Foreigners: adult 100 dirham, child aged 7–13 50 dirham; Moroccan/resident: adult 30 dirham",
    )?.unit,
  ).toBe(10000);
  expect(entryRate("Around 60 dirham")).toBeNull();
  expect(entryRate("10 dirham for children")).toBeNull();
});
it("revalidates group prices, hours and strict caps and still supports a flexible target", () => {
  const b = {
    ...sampleBrief,
    cities: ["Rabat"],
    travelers: 2,
    budget: 70,
    end: sampleBrief.start,
    commitments: [],
  };
  const guide = {
    source: "Wikivoyage" as const,
    title: "Rabat",
    revision: 123,
    entries: [
      {
        name: "Museum",
        wikidata: "Q1",
        price: "50 dirham",
        hours: "09:00–17:00",
      },
    ],
  };
  const index: AttractionIndex = {
    Rabat: {
      source: "Wikidata",
      places: [
        { id: "Q1", name: "Museum", description: "Museum", lat: 34, lng: -6 },
      ],
      guide,
    },
  };
  const inv = inventory(b, index);
  expect(inv.experience.map((x) => x.start)).toEqual(["10:00", "14:00"]);
  expect(suggest(b, inv, false)).toHaveLength(0);
  const items = [inv.experience[0]];
  expect(admissionSummary(items).cents).toBe(10000);
  expect(
    validate({ brief: b, items }, [], null, index).some(
      (c) => c.code === "ADMISSIONS" && !c.ok,
    ),
  ).toBe(true);
  const brief = { ...b, strict: false };
  expect(validate({ brief, items }, [], null, index).every((c) => c.ok)).toBe(
    true,
  );
  guide.entries[0].price = "65 dirham";
  expect(
    validate({ brief, items }, [], null, index).some(
      (c) => c.code === "EVIDENCE" && !c.ok,
    ),
  ).toBe(true);
  guide.entries[0].hours = "15:00-18:00";
  expect(
    validate({ brief, items }, [], null, index).some(
      (c) => c.code === "HOURS" && !c.ok,
    ),
  ).toBe(true);
});
