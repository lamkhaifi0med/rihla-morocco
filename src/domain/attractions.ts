import snapshot from "../../data/landmarks.json";
import type { AttractionIndex, Item, Landmark, VisitGuide } from "./model";

// Some activities are walks around a landmark. The point is a reference
// for the walk, not a claim that admission or a guided tour is included.
export const landmarksByActivity: Record<string, keyof typeof snapshot> = {
  "Grand Socco": "Q5595107",
  "American Legation quarter": "Q468574",
  "Habous Quarter": "Q2405581",
  "Hassan II Mosque esplanade": "Q41346",
  "Ain Diab Corniche": "Q1070799",
  "Old Medina walk": "Q12192689",
  "Jemaa el-Fna": "Q258348",
  "Bahia Palace quarter": "Q2465115",
  "Koutoubia gardens": "Q1137533",
  "Kasbah des Oudayas": "Q2569036",
  "Hassan Tower esplanade": "Q579331",
  "Essaouira medina and ramparts": "Q11858823",
  "Fishing port and fish market": "Q15921409",
};

export const guideUrl = (guide: VisitGuide) =>
  "https://en.wikivoyage.org/w/index.php?oldid=" + guide.revision;
export const visitorInfo = (guide: VisitGuide | undefined, id: string) =>
  guide?.entries.find((e) => e.wikidata === id);
export function activityFact(item: Item, index?: AttractionIndex) {
  if (item.kind !== "experience") return;
  const records = index?.[item.city];
  const id =
    item.source === "CURATED" ? landmarksByActivity[item.title] : undefined;
  const place = records?.places.find((p) =>
    id ? p.id === id : item.url === wikidataUrl(p),
  );
  if (place)
    return {
      place,
      source: records!.source,
      retrievedAt: records?.retrievedAt,
    };
  if (id && snapshot[id])
    return { place: snapshot[id], source: "Wikidata snapshot" };
}
export const wikidataUrl = (place: Landmark) =>
  "https://www.wikidata.org/wiki/" + place.id;
export const mapUrl = (place: Pick<Landmark, "lat" | "lng">) =>
  "https://www.openstreetmap.org/?mlat=" +
  place.lat +
  "&mlon=" +
  place.lng +
  "#map=17/" +
  place.lat +
  "/" +
  place.lng;
