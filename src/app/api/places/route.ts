import { searchCities } from "../../../server/geography";
export const runtime = "nodejs";
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2 || q.length > 80)
    return Response.json({ error: "Enter 2–80 characters." }, { status: 400 });
  return Response.json(await searchCities(q));
}
