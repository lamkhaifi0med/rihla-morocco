import { act, commandSchema } from "../../../server/actions";
import { store } from "../../../server/store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json(store().view(), {
    headers: { "Cache-Control": "no-store" },
  });
}
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host") ?? new URL(req.url).host;
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== host))
    return Response.json({ error: "Invalid origin." }, { status: 403 });
  try {
    const cmd = commandSchema.safeParse(await req.json());
    if (!cmd.success)
      return Response.json(
        {
          error: cmd.error.issues
            .map((i) => i.path.join(".") + " " + i.message)
            .join(" · "),
        },
        { status: 400 },
      );
    await act(store(), cmd.data);
    return GET();
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Request failed." },
      { status: 409 },
    );
  }
}
