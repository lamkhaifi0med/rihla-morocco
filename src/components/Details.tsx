"use client";
import { useState } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Flag,
  Landmark,
  ShieldCheck,
  TrainFront,
  Utensils,
  Wallet,
  X,
  BedDouble,
  Compass,
} from "lucide-react";
import {
  allDates,
  budget,
  changes,
  dayLabel,
  mad,
  type EventRow,
  type Item,
  type AttractionIndex,
  type Trip,
  type View,
} from "../domain/model";
import { admissionSummary } from "../domain/visit-rules";
import { minutes } from "../domain/time";
import { outline, unpricedServices } from "../domain/catalog";
import { activityFact, mapUrl, wikidataUrl } from "../domain/attractions";

export const icons = {
  stay: BedDouble,
  transport: TrainFront,
  experience: Compass,
  food: Utensils,
  commitment: Flag,
};
export const categoryNames = {
  stay: "Accommodation",
  transport: "Transport",
  experience: "Experiences",
  food: "Meals",
  commitment: "Commitments",
};
export function Timeline({
  trip,
  date,
  canceled,
  attractions,
}: {
  trip: Trip;
  date: string;
  canceled: string[];
  attractions?: AttractionIndex;
}) {
  const day =
    outline(trip.brief).find((d) => d.date === date) ?? outline(trip.brief)[0];
  const items = trip.items.filter((x) => x.date === day.date);
  const gaps = unpricedServices(trip.brief, trip.demo).filter(
    (g) => g.date === day.date,
  );
  const rank = (x: Item) =>
    x.kind === "food" ? 1500 : x.kind === "stay" ? 1439 : minutes(x.start);
  const sorted = [...items].sort((a, b) => rank(a) - rank(b));
  return (
    <div className="timeline">
      <div className="day-intro">
        <div className="city-emblem">
          <Landmark size={22} />
        </div>
        <div>
          <h3>{day.city}</h3>
          <span>
            {dayLabel(day.date, {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </span>
        </div>
        <span className="count">{items.length} items</span>
      </div>
      {gaps.map((g) => (
        <p key={g.kind} className="service-gap">
          {g.title} ·{" "}
          {g.kind === "transport"
            ? "Confirm travel time and fare"
            : "Arrange accommodation"}
        </p>
      ))}
      {!trip.demo && !items.some((x) => x.kind === "experience") && (
        <p className="service-gap">
          {attractions?.[day.city]?.places.length
            ? "No additional distinct visits fit this day."
            : "No sourced places were found in " +
              day.city +
              ". This day is open."}
        </p>
      )}
      {sorted.map((item) => {
        const Icon = icons[item.kind];
        const fact = activityFact(item, attractions);
        return (
          <div key={item.id} className="timeline-entry">
            <details className={"item " + item.kind}>
              <summary>
                <span className="time">
                  {item.kind === "stay"
                    ? "Night"
                    : item.kind === "food"
                      ? "Daily"
                      : item.start}
                </span>
                <i className="timeline-icon">
                  <Icon size={15} />
                </i>
                <span className="item-main">
                  <strong>{item.title}</strong>
                  <small>
                    {canceled.includes(item.id)
                      ? "Canceled · requires replanning"
                      : item.kind === "experience" &&
                          item.source === "ESTIMATED"
                        ? "Self-guided suggestion · " + item.city
                        : item.kind === "commitment"
                          ? item.description
                          : categoryNames[item.kind] + " · " + item.city}
                  </small>
                </span>
                <span className="item-cost">
                  {item.cents === null ? (
                    <small>Unpriced</small>
                  ) : (
                    <>
                      {mad(item.cents)} <small>MAD</small>
                    </>
                  )}
                </span>
                <ChevronDown size={12} />
              </summary>
              <div className="item-detail">
                {item.description.replace(/\.$/, "")}. {item.basis}.{" "}
                {item.cents === null
                  ? ""
                  : item.kind === "experience"
                    ? "Visit times and spending are estimates."
                    : item.source.toLowerCase() + "."}{" "}
                {item.url && !fact && (
                  <a href={item.url} target="_blank" rel="noreferrer">
                    Destination source ↗
                  </a>
                )}
              </div>
            </details>
            {fact && (
              <div className="landmark-info">
                <span>
                  {item.cents === null
                    ? fact.place.description || item.city
                    : fact.place.name}
                </span>
                <div>
                  <a
                    href={wikidataUrl(fact.place)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {fact.source} ↗
                  </a>
                  <a
                    href={mapUrl(fact.place)}
                    target="_blank"
                    rel="noreferrer"
                    title={
                      fact.place.lat.toFixed(5) +
                      ", " +
                      fact.place.lng.toFixed(5)
                    }
                  >
                    View on map ↗
                  </a>
                  <span>
                    {item.cents === null
                      ? "Suggested time · hours unconfirmed"
                      : "Time & cost estimated"}
                  </span>
                  {fact.retrievedAt && (
                    <span>
                      Retrieved{" "}
                      {dayLabel(fact.retrievedAt.slice(0, 10), {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function DayTabs({
  trip,
  date,
  setDate,
}: {
  trip: Trip;
  date: string;
  setDate: (s: string) => void;
}) {
  const activities = trip.items
    .filter((item) => item.kind === "experience")
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  return (
    <>
      <div className="daytabs">
        {allDates(trip.brief).map((d, i) => (
          <button
            key={d}
            aria-pressed={d === date}
            className={d === date ? "selected" : ""}
            onClick={() => setDate(d)}
          >
            <small>{dayLabel(d, { weekday: "short" })}</small>
            <b>{d.slice(-2)}</b>
            <span>Day {i + 1}</span>
          </button>
        ))}
      </div>
      {activities.length > 0 && (
        <details className="activity-index">
          <summary>All activities ({activities.length})</summary>
          {activities.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={(e) => {
                setDate(item.date);
                e.currentTarget.closest("details")?.removeAttribute("open");
              }}
            >
              <span>
                {dayLabel(item.date, { day: "numeric", month: "short" })}
              </span>
              <strong>{item.title}</strong>
              <span>{item.city}</span>
            </button>
          ))}
        </details>
      )}
    </>
  );
}
export function ProposalView({
  view,
  act,
  busy,
}: {
  view: View;
  act: (cmd: Record<string, unknown>) => void;
  busy: boolean;
}) {
  const p = view.proposal;
  if (!p)
    return (
      <div className="empty">
        <ShieldCheck />
        <h3>No pending proposal</h3>
        <p>Your next proposed change will appear here.</p>
      </div>
    );
  const initial = !view.approved,
    old = budget(view.approved?.items ?? []).total,
    next = budget(p.trip.items).total,
    delta = next - old;
  const diff = changes(view.approved, p.trip);
  const partial = unpricedServices(p.trip.brief, p.trip.demo).length > 0;
  return (
    <div className="proposal">
      <div className="notice">
        <ShieldCheck size={21} />
        <div>
          <strong>Traveler approval required</strong>
          <p>{p.reason}</p>
        </div>
      </div>
      <div className="proposal-route">
        <strong>{p.trip.brief.cities.join(" → ")}</strong>
        <p>
          {p.trip.brief.start} – {p.trip.brief.end} · {p.trip.brief.travelers}{" "}
          traveler(s) · {p.trip.brief.budget.toLocaleString("en-US")} MAD{" "}
          {p.trip.brief.strict ? "maximum" : "target"}
        </p>
        {view.approved &&
          view.approved.brief.budget !== p.trip.brief.budget && (
            <p>
              Previous budget:{" "}
              {view.approved.brief.budget.toLocaleString("en-US")} MAD.
            </p>
          )}
        {p.trip.brief.commitments.map((c, i) => (
          <p key={i}>
            {c.title} · {c.city} · arrive by {c.arriveBy} on {c.date}
          </p>
        ))}
      </div>
      {!p.trip.demo ? (
        <p className="service-gap">
          {admissionSummary(p.trip.items).label}. Tiered rates assume foreign
          adults. The full trip cost is unknown.
        </p>
      ) : (
        <div className="compare">
          <div>
            <small>{initial ? "CURRENT ITINERARY" : "PREVIOUS ESTIMATE"}</small>
            <h3>{initial ? "No approved trip" : mad(old) + " MAD"}</h3>
          </div>
          <ArrowRight size={18} />
          <div>
            <small>{partial ? "PARTIAL ESTIMATE" : "PROPOSED ESTIMATE"}</small>
            <h3>{mad(next)} MAD</h3>
          </div>
        </div>
      )}
      {!initial && p.trip.demo && (
        <p className="delta">
          Budget impact{" "}
          <b>
            {delta > 0 ? "+" : ""}
            {mad(delta)} MAD
          </b>
        </p>
      )}
      {!initial && (
        <div className="diff">
          {diff.removed.map((x) => (
            <p key={x.id}>
              <span>Remove</span>
              {x.title} · {x.date} · {x.start}–{x.end}
            </p>
          ))}
          {diff.added.map((x) => (
            <p key={x.id}>
              <span>Add</span>
              {x.title} · {x.date} · {x.start}–{x.end}
            </p>
          ))}
        </div>
      )}
      {p.options.length > 0 && (
        <div className="options">
          <h4>Alternatives considered</h4>
          <p className="fine">
            Simulated services · estimated arrival including the onward
            transfer.
          </p>
          {p.options.map((o) => (
            <div key={o.id}>
              <strong>
                {o.title} · {mad(o.cents)} MAD
              </strong>
              <small>
                Arrival {o.arrival} ·{" "}
                {o.checks.find((c) => !c.ok)?.detail ?? "Feasible"}
              </small>
            </div>
          ))}
        </div>
      )}
      <ul className="checks">
        {p.checks.map((c, i) => (
          <li key={i}>
            <Check size={14} />
            {c.detail}
          </li>
        ))}
      </ul>
      <div className="actions">
        <button
          disabled={busy}
          className="primary"
          onClick={() =>
            act({ action: "decision", proposal: p.id, approve: true })
          }
        >
          <Check size={15} />
          {initial ? "Approve itinerary" : "Approve changes"}
        </button>
        <button
          disabled={busy}
          className="secondary"
          onClick={() =>
            act({ action: "decision", proposal: p.id, approve: false })
          }
        >
          <X size={14} />
          Reject
        </button>
        {!initial && (
          <button
            disabled={busy}
            className="text-btn"
            onClick={() => act({ action: "alternative", proposal: p.id })}
          >
            Find another option <ArrowRight size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
export function BudgetView({ trip }: { trip: Trip }) {
  const { categories, total } = budget(trip.items),
    cap = trip.brief.budget * 100;
  const gaps = unpricedServices(trip.brief, trip.demo);
  if (!trip.demo)
    return (
      <>
        <div className="budget-banner">
          <Wallet size={27} />
          <div>
            <small>
              {trip.brief.strict ? "YOUR BUDGET LIMIT" : "YOUR BUDGET TARGET"}
            </small>
            <h2>
              {mad(cap)} <em>MAD</em>
            </h2>
          </div>
        </div>
        <h3>Estimated admission</h3>
        <p>{admissionSummary(trip.items).label}.</p>
        <p className="muted">
          Tiered prices use foreign adult rates for everyone. Confirm current
          rates before visiting. The full trip cost is unknown.
        </p>
        {trip.items
          .filter((i) => i.kind === "experience" && i.cents !== null)
          .map((x) => (
            <div className="admission-row" key={x.id}>
              <div>
                {x.title}
                <span>
                  {x.city} · {x.basis}
                  {x.visit?.unit !== null && x.visit?.unit !== undefined
                    ? " · " +
                      mad(x.visit.unit) +
                      " MAD × " +
                      trip.brief.travelers
                    : ""}
                </span>
              </div>
              <b>{mad(x.cents!)} MAD</b>
            </div>
          ))}
        <p className="service-gap">
          {admissionSummary(trip.items).unknown} visits without known admission
          prices. Travel, accommodation and meals are excluded.
        </p>
        {gaps.map((g) => (
          <p className="service-gap" key={g.date + g.kind}>
            {g.title} · {g.date} · No quote
          </p>
        ))}
      </>
    );
  return (
    <>
      <div className="budget-banner">
        <Wallet size={27} />
        <div>
          <small>
            {gaps.length ? "PARTIAL ESTIMATE" : "ESTIMATED TRIP COST"}
          </small>
          <h2>
            {mad(total)} <em>MAD</em>
          </h2>
        </div>
      </div>
      <div className="budget-meter">
        <i style={{ width: Math.min(100, (100 * total) / cap) + "%" }} />
      </div>
      <p className="muted">
        {mad(cap - total)} MAD remaining of your {mad(cap)} MAD{" "}
        {trip.brief.strict ? "maximum" : "target"}.
      </p>
      {gaps.length > 0 && (
        <p className="service-gap">
          Excluded from this estimate ·{" "}
          {gaps.map((g) => g.title + " (" + g.date + ")").join(", ")}
        </p>
      )}
      <div className="breakdown">
        {(Object.keys(categories) as (keyof typeof categories)[]).map((k) => {
          const Icon = icons[k];
          return (
            <details key={k}>
              <summary>
                <Icon size={17} />
                <strong>{categoryNames[k]}</strong>
                <b>{mad(categories[k])} MAD</b>
                <ChevronDown size={14} />
              </summary>
              {trip.items
                .filter((x) => x.kind === k)
                .map((x) => (
                  <p key={x.id}>
                    {x.date} · {x.title}{" "}
                    <b>{x.cents === null ? "Unpriced" : mad(x.cents)}</b>
                  </p>
                ))}
            </details>
          );
        })}
      </div>
    </>
  );
}
export function Inspector({ view }: { view: View }) {
  const [filter, setFilter] = useState("all"),
    [recording, setRecording] = useState<{
      recordedAt: string;
      model: string;
      events: EventRow[];
    } | null>(null),
    [loadError, setLoadError] = useState("");
  const source = recording?.events ?? view.events;
  const events = [...source]
    .reverse()
    .filter(
      (e) =>
        filter === "all" ||
        (filter === "checks" &&
          ["violation", "validation", "repair"].includes(e.type)) ||
        (filter === "tools" &&
          ["start", "tool", "error", "fallback"].includes(e.type)),
    );
  async function toggleRecording() {
    if (recording) {
      setRecording(null);
      return;
    }
    try {
      const response = await fetch("/demo/rehearsal.json");
      if (!response.ok) throw new Error();
      setRecording(await response.json());
      setLoadError("");
    } catch {
      setLoadError("The recorded rehearsal could not be loaded.");
    }
  }
  return (
    <>
      <div className="inspect-head">
        <Activity size={18} />
        <b>
          {recording
            ? "Recorded rehearsal"
            : view.activeRun
              ? "Run in progress"
              : "Execution history"}
        </b>
        <span>
          {source.filter((x) => x.type === "tool").length} tool results
        </span>
      </div>
      {view.sample && (
        <button className="text-btn" onClick={toggleRecording}>
          {recording
            ? "Return to current workspace"
            : "Open recorded rehearsal"}{" "}
          <ArrowUpRight size={13} />
        </button>
      )}
      {recording && (
        <p className="muted">
          Saved live run · {recording.model} ·{" "}
          {new Date(recording.recordedAt).toLocaleString("en-GB", {
            timeZone: "Africa/Casablanca",
          })}{" "}
          Morocco time.
        </p>
      )}
      {loadError && <p role="alert">{loadError}</p>}
      <div className="chips">
        {["all", "tools", "checks"].map((f) => (
          <button
            key={f}
            className={f === filter ? "on" : ""}
            onClick={() => setFilter(f)}
          >
            {f === "all"
              ? "All events"
              : f === "tools"
                ? "Tool calls"
                : "Validation"}
          </button>
        ))}
      </div>
      <div className="event-list">
        {events.map((e) => (
          <details
            key={e.seq}
            className={
              ["error", "violation", "disruption"].includes(e.type)
                ? "warn"
                : ""
            }
          >
            <summary>
              <i />
              <div>
                <strong>{e.title}</strong>
                <small>
                  {e.type.toUpperCase()} ·{" "}
                  {new Date(e.at).toLocaleTimeString("en-GB", {
                    timeZone: "Africa/Casablanca",
                  })}{" "}
                  {e.ms !== undefined ? " · " + e.ms + " ms" : ""}
                </small>
              </div>
              <ChevronDown size={13} />
            </summary>
            <p>{e.detail}</p>
            <code>
              #{e.seq} · run {e.run.slice(0, 8)}{" "}
              {e.source ? "· " + e.source : ""}
            </code>
          </details>
        ))}
        {!events.length && (
          <p className="muted">No matching events in this workspace.</p>
        )}
      </div>
    </>
  );
}
