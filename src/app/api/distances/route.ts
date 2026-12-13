import { measureRoute, placesByIds } from "../../../server/geography";
export const runtime = "nodejs";
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("stops") ?? "").split(",");
  if (!ids.every((s) => /^\d{1,10}$/.test(s)))
    return Response.json({ error: "Use GeoNames place IDs." }, { status: 400 });
  try {
    return Response.json(await measureRoute(placesByIds(ids.map(Number))));
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Invalid route." },
      { status: 400 },
    );
  }
}
