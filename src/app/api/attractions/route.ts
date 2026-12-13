import { attractions } from "../../../server/attractions";
import { placesByIds } from "../../../server/geography";

import { visitGuides } from "../../../server/visit-guides";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("place") ?? "";
  if (!/^\d{1,10}$/.test(id))
    return Response.json(
      { error: "Use a GeoNames place ID." },
      { status: 400 },
    );
  try {
    const [place] = placesByIds([Number(id)]);
    const [records, guides] = await Promise.all([
      attractions(place),
      visitGuides([place]),
    ]);
    return Response.json({ ...records, guide: guides[place.id] });
  } catch {
    return Response.json(
      { error: "Choose a Moroccan city from search." },
      { status: 400 },
    );
  }
}
