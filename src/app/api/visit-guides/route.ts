import { placesByIds } from "../../../server/geography";
import { visitGuides } from "../../../server/visit-guides";
export const runtime = "nodejs";
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("stops") ?? "").split(",");
  if (!ids.every((s) => /^\d{1,10}$/.test(s)))
    return Response.json({ error: "Use GeoNames place IDs." }, { status: 400 });
  try {
    return Response.json(await visitGuides(placesByIds(ids.map(Number))));
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Invalid route." },
      { status: 400 },
    );
  }
}
