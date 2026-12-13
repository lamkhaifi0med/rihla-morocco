import { store } from "../../../server/store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) {
  const db = store(),
    encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let previous = "",
    count = 0;
  const stream = new ReadableStream({
    start(controller) {
      function close() {
        if (timer) clearInterval(timer);
        try {
          controller.close();
        } catch {}
      }
      const tick = () => {
        if (request.signal.aborted) {
          close();
          return;
        }
        try {
          const w = db.current(),
            last = db.db
              .prepare("SELECT MAX(seq) AS seq FROM event WHERE workspace=?")
              .get(w.id);
          const signature = w.id + "/" + last?.seq + "/" + w.activeRun;
          if (previous !== signature) {
            controller.enqueue(
              encoder.encode(
                "data: " +
                  JSON.stringify({ id: w.id, seq: last?.seq }) +
                  "\n\n",
              ),
            );
            previous = signature;
          } else if (++count % 30 === 0)
            controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          close();
        }
      };
      timer = setInterval(tick, 500);
      request.signal.addEventListener("abort", close, { once: true });
      tick();
    },
    cancel() {
      if (timer) clearInterval(timer);
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
    },
  });
}
