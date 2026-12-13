import { researchVisit } from "./research";
import { admissionSummary } from "../domain/visit-rules";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { briefSchema, sampleBrief, type Workspace } from "../domain/model";
import { Store } from "./store";
import { PlanningSession } from "./session";
import { outline } from "../domain/catalog";
import { maxStops } from "../domain/geography";

export const commandSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("research"),
    workspace: z.string(),
    itemId: z.string().min(1).max(320),
  }),
  z.object({
    action: z.literal("new"),
    workspace: z.string(),
    brief: briefSchema,
    placeIds: z
      .array(z.number().int().positive())
      .min(1)
      .max(maxStops)
      .optional(),
  }),
  z.object({ action: z.literal("reset"), workspace: z.string() }),
  z.object({
    action: z.literal("message"),
    workspace: z.string(),
    message: z.string().trim().min(1).max(3000),
  }),
  z.object({
    action: z.literal("cancel"),
    workspace: z.string(),
    itemId: z.string(),
  }),
  z.object({ action: z.literal("retry"), workspace: z.string() }),
  z.object({
    action: z.literal("alternative"),
    workspace: z.string(),
    proposal: z.string(),
  }),
  z.object({
    action: z.literal("decision"),
    workspace: z.string(),
    proposal: z.string(),
    approve: z.boolean(),
  }),
]);
type Command = z.infer<typeof commandSchema>;

// Limit the live attempt for a fully specified trip. Keep the original brief
// available to the catalog solver if the model stalls or returns only text.
async function generateInitialPlan(
  session: PlanningSession,
  retryFailedRun: boolean,
) {
  const { db, w, run, reason } = session;
  const context = session.context();
  await session.loadAttractions();
  const online = Boolean(process.env.OPENAI_API_KEY?.trim());
  if (!online && !retryFailedRun)
    return { session, answer: session.local("plan") };
  let detail = "Retrying the interrupted request from the saved trip brief.";
  if (!retryFailedRun) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const attempt = import("./agent").then(({ executeAgent }) => {
        controller.signal.throwIfAborted();
        return executeAgent(session, reason, context, controller.signal, true);
      });
      const timeout = new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => reject(new Error("Model deadline reached.")),
          { once: true },
        );
      });
      const answer = await Promise.race([attempt, timeout]);
      if (
        session.draft &&
        JSON.stringify(session.draft.trip.brief) === JSON.stringify(w.brief)
      )
        return { session, answer };
      detail = "The assistant returned without a validated itinerary.";
    } catch (error) {
      detail = controller.signal.aborted
        ? "The assistant exceeded the 20-second planning deadline."
        : "Live planning failed. " + describeError(error);
    } finally {
      clearTimeout(timer);
    }
  }
  if (db.raw()?.activeRun !== run)
    throw new Error("This run is no longer active.");
  const fallback = new PlanningSession(db, w, run, reason);
  fallback.log("fallback", "Using local planner", detail);
  fallback.local("plan");
  if (fallback.draft) {
    fallback.draft.reason =
      "Rihla’s local planner prepared this itinerary from the retrieved records. " +
      fallback.draft.reason;
  }
  return {
    session: fallback,
    answer: "The local planner prepared your itinerary for review.",
  };
}

export async function act(db: Store, c: Command) {
  const original = db.current();
  if (original.id !== c.workspace)
    throw new Error("This workspace has changed. Refresh and retry.");
  if (c.action === "decision") {
    db.decision(c.workspace, c.proposal, c.approve);
    return;
  }
  if (c.action === "reset") {
    if (!original.sample || process.env.RIHLA_DEMO !== "1")
      throw new Error("Simulation is disabled in this workspace.");
    db.transaction(() => db.create(sampleBrief, true));
    return;
  }
  if (c.action === "new") outline(c.brief);
  const retryFailedRun =
    c.action === "retry" && db.rows(original.id).at(-1)?.type === "error";
  if (c.action === "alternative") db.decision(c.workspace, c.proposal, false);
  let id = c.workspace;
  if (c.action === "new") {
    id = db.transaction(() => {
      const current = db.current();
      if (
        current.id !== original.id ||
        current.version !== original.version ||
        current.activeRun
      )
        throw new Error(
          "The trip has changed or is still being planned. Refresh and retry.",
        );
      return db.create(c.brief, false, c.placeIds);
    }).id;
  }
  const run = randomUUID();
  const request =
    c.action === "research"
      ? "Check visitor access, hours and prices for " +
        ((original.approved ?? original.proposal?.trip)?.items.find(
          (x) => x.id === c.itemId,
        )?.title ?? "this visit")
      : c.action === "message"
        ? c.message
        : c.action === "cancel"
          ? "Recover from the canceled journey while preserving protected commitments."
          : c.action === "retry" || c.action === "alternative"
            ? "Find another feasible option using the current trip and unresolved events."
            : "Plan my trip using the travel brief.";
  const w = db.mutate(id, (state) => {
    if (state.activeRun && Date.now() - state.busySince < 105000)
      throw new Error("Another run is already in progress.");
    if (c.action === "cancel") {
      if (!state.sample)
        throw new Error("No simulated services in this journey.");
      const leg = state.approved?.items.find(
        (x) => x.id === c.itemId && x.kind === "transport",
      );
      if (!leg || state.canceled.includes(leg.id))
        throw new Error("Select an available, approved transport leg.");
      if (state.approved?.items.some((x) => state.canceled.includes(x.id)))
        throw new Error(
          "Resolve the current disruption before injecting another.",
        );
      state.canceled.push(leg.id);
      state.proposal = null;
      state.rejected = [];
      db.event(
        id,
        run,
        "disruption",
        "Transport cancellation received",
        leg.title + " · " + leg.from + " → " + leg.city + " · " + leg.date,
        { source: "SIMULATED" },
      );
    }
    state.activeRun = run;
    state.busySince = Date.now();
    state.messages.push({ role: "user", text: request });
    db.event(id, run, "run", "Run started", request);
    return structuredClone(state);
  });
  let session = new PlanningSession(db, w, run, request);
  try {
    const initialPlan =
      (c.action === "new" || c.action === "retry") &&
      !w.approved &&
      !w.proposal;
    let answer: string;
    if (!initialPlan && !w.approved && !w.proposal)
      await session.loadAttractions();
    if (c.action === "research") {
      const note = await researchVisit(session, c.itemId);
      answer = note.text + " " + note.urls.join(" ");
    } else if (initialPlan) {
      ({ session, answer } = await generateInitialPlan(
        session,
        retryFailedRun,
      ));
    } else if (process.env.OPENAI_API_KEY?.trim()) {
      const ctx = session.context();
      const { executeAgent } = await import("./agent");
      answer = await executeAgent(session, request, ctx);
    } else {
      session.context();
      const disrupted = w.approved?.items.some((x) =>
        w.canceled.includes(x.id),
      );
      if (disrupted) answer = session.local("recover");
      else if (
        c.action === "new" ||
        c.action === "retry" ||
        c.action === "alternative"
      )
        answer = session.local("plan");
      else if (
        /cheap|less expensive|lower.cost|save on stays/i.test(request) &&
        w.approved
      )
        answer = session.local("cheaper");
      else if (/plan my trip|plan this trip|create.*itinerary/i.test(request))
        answer = session.local("plan");
      else if (/budget|spend|cost/i.test(request))
        answer =
          "Your budget is " +
          session.brief.budget.toLocaleString("en-US") +
          (w.sample
            ? " MAD. Open Budget to inspect the cost of each item."
            : " MAD. " +
              admissionSummary((w.approved ?? w.proposal?.trip)?.items ?? [])
                .label +
              ". Full trip cost is unknown.");
      else
        answer =
          "Use New journey to enter dates, cities and preferences. Free-form planning uses the server’s OpenAI connection.";
    }
    db.mutate(id, (current) => {
      requireRun(current, run);
      if (w.webNotes) current.webNotes = w.webNotes;
      if (session.draft) {
        if (current.version !== session.draft.base)
          throw new Error("The approved version changed during planning.");
        current.proposal = session.draft;
        current.attractions = w.attractions;

        if (!current.approved) current.brief = session.draft.trip.brief;
        db.event(id, run, "proposal", "Proposal ready", session.draft.reason);
      }
      current.activeRun = null;
      current.messages.push({ role: "assistant", text: answer });
      db.event(
        id,
        run,
        "complete",
        "Run completed",
        session.draft ? "Waiting for human approval." : answer.slice(0, 500),
      );
    });
  } catch (error) {
    const message = describeError(error);
    db.transaction(() => {
      const state = db.raw();
      if (state?.id !== id || state.activeRun !== run) return;
      // A failed new journey must not discard the traveler's approved trip.
      if (c.action === "new" && (original.approved || original.proposal)) {
        db.save(original);
        db.event(original.id, run, "error", "New itinerary failed", message);
        return;
      }
      state.activeRun = null;
      state.messages.push({ role: "assistant", text: message });
      db.event(id, run, "error", "Run stopped", message);
      db.save(state);
    });
    throw new Error(message);
  }
}
function requireRun(w: Workspace, run: string) {
  if (w.activeRun !== run) throw new Error("This run expired.");
}
function describeError(error: unknown) {
  const e = error as { status?: number; message?: string } | null;
  if (e?.status === 401)
    return "OpenAI rejected the server key. Check .env.local and retry.";
  if (e?.status === 429)
    return "OpenAI rate or quota limit reached. Check account usage and retry.";
  if (e?.status) return "OpenAI returned HTTP " + e.status + ". Retry the run.";
  const message = e?.message || "The run could not complete.";
  return message.replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]").slice(0, 450);
}
