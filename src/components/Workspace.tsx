"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Compass,
  Flag,
  FlaskConical,
  Globe2,
  LayoutDashboard,
  Map,
  MapPin,
  Menu,
  Plus,
  Route,
  ShieldCheck,
  Sparkles,
  TrainFront,
  UsersRound,
  Wallet,
  X,
} from "lucide-react";
import {
  allDates,
  budget,
  dayLabel,
  mad,
  type Trip,
  type View,
} from "../domain/model";
import { BudgetView, Inspector, ProposalView } from "./Details";
import TripForm from "./TripForm";
import DayBook from "./DayBook";
import DestinationMap from "./DestinationMap";
import { type CityPlace } from "../domain/geography";
import { admissionSummary } from "../domain/visit-rules";
import { unpricedServices } from "../domain/catalog";

const pages = [
  ["Overview", LayoutDashboard],
  ["Itinerary", Route],
  ["Destinations", Map],
  ["Budget", Wallet],
  ["World Cup", Flag],
  ["Harness inspector", Activity],
  ["Demo controls", FlaskConical],
] as const;
type Page = (typeof pages)[number][0] | "Review proposal";
function Mark() {
  return (
    <span className="mark" aria-hidden="true">
      <Compass size={27} strokeWidth={1.65} />
    </span>
  );
}
export default function Workspace({
  initial,
  initialView,
  initialDay,
}: {
  initial: View;
  initialView?: string;
  initialDay?: string;
}) {
  const [v, setV] = useState(initial),
    [page, setPage] = useState<Page>(
      initialView === "itinerary"
        ? "Itinerary"
        : initialView === "destinations"
          ? "Destinations"
          : "Overview",
    ),
    [newTrip, setNew] = useState<CityPlace[] | null>(null),
    [nav, setNav] = useState(false),
    [sending, setSending] = useState(false),
    [error, setError] = useState(""),
    [text, setText] = useState(""),
    [resetting, setResetting] = useState(false),
    [selectedDay, setDay] = useState(
      initialDay && allDates(initial.brief).includes(initialDay)
        ? initialDay
        : initial.brief.start,
    );
  const [chatOpen, setChatOpen] = useState(false);
  const latest = useRef(0),
    composer = useRef<HTMLTextAreaElement>(null),
    chatBottom = useRef<HTMLDivElement>(null);
  const busy = sending || !!v.activeRun;
  useEffect(() => {
    const url = new URL(window.location.href);
    if (page === "Destinations") url.searchParams.set("view", "destinations");
    else if (page === "Itinerary") url.searchParams.set("view", "itinerary");
    else url.searchParams.delete("view");
    if (page === "Itinerary") url.searchParams.set("day", selectedDay);
    else url.searchParams.delete("day");
    window.history.replaceState(window.history.state, "", url);
  }, [page, selectedDay]);
  const refresh = useCallback(async () => {
    const token = ++latest.current;
    const res = await fetch("/api/workspace", { cache: "no-store" });
    if (res.ok) {
      const next = (await res.json()) as View;
      if (token === latest.current) setV(next);
    }
  }, []);
  useEffect(() => {
    const stream = new EventSource("/api/activity");
    let fallback: ReturnType<typeof setInterval> | undefined;
    stream.onmessage = () => {
      if (fallback) {
        clearInterval(fallback);
        fallback = undefined;
      }
      void refresh().catch(() => {});
    };
    stream.onerror = () => {
      if (!fallback)
        fallback = setInterval(() => void refresh().catch(() => {}), 1500);
    };
    return () => {
      stream.close();
      clearInterval(fallback);
    };
  }, [refresh]);
  useEffect(() => {
    if (!v.activeRun) return;
    // An interrupted server can leave a saved run without a completion event.
    const remaining = Math.max(1000, v.busySince + 106000 - Date.now());
    const timer = setTimeout(() => void refresh().catch(() => {}), remaining);
    return () => clearTimeout(timer);
  }, [refresh, v.activeRun, v.busySince]);
  useEffect(() => {
    if (chatOpen) chatBottom.current?.scrollIntoView({ block: "nearest" });
  }, [v.messages.length, chatOpen]);
  const trip: Trip = v.approved ??
      v.proposal?.trip ?? { brief: v.brief, items: [] },
    b = trip.brief,
    dates = allDates(b),
    date = dates.includes(selectedDay) ? selectedDay : b.start;
  const total = budget(trip.items).total,
    openLeg = v.approved?.items.find((x) => v.canceled.includes(x.id)),
    prot = b.commitments.length;
  const generating = busy && !trip.items.length;
  const partial = unpricedServices(b, v.sample).length > 0;
  const lastEvent = v.events.at(-1);
  const planningError =
    !busy && !trip.items.length && lastEvent?.type === "error"
      ? lastEvent.detail
      : "";
  const navigate = (p: Page) => {
    setPage(p);
    setNav(false);
    setResetting(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  async function act(cmd: Record<string, unknown>) {
    if (sending) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace: v.id, ...cmd }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed.");
      ++latest.current;
      setV(data);
      if (cmd.action === "new" || cmd.action === "reset") {
        setDay(data.brief.start);
        setNew(null);
        navigate("Overview");
      }
      if (
        (cmd.action === "new" || cmd.action === "retry") &&
        !data.approved &&
        data.proposal
      ) {
        setDay(data.proposal.trip.brief.start);
        navigate("Itinerary");
      }
      if (cmd.action === "decision") setPage("Overview");
      if (cmd.action === "cancel" && data.proposal) setPage("Review proposal");
      if (
        ((cmd.action === "retry" && data.approved) ||
          cmd.action === "alternative") &&
        data.proposal
      )
        setPage("Review proposal");
    } catch (e) {
      setError(
        e instanceof TypeError || e instanceof SyntaxError
          ? "Couldn’t reach the trip planner. Check the local server and try again."
          : e instanceof Error
            ? e.message
            : "Connection interrupted.",
      );
      await refresh().catch(() => {});
    } finally {
      setSending(false);
    }
  }
  function send(message: string) {
    if (!message.trim() || busy) return;
    setText("");
    setChatOpen(true);
    void act({ action: "message", message: message.trim() });
  }
  const panelTitle = page === "Overview" ? "Journey overview" : page;
  const emptyItinerary = (
    <div className="empty">
      <Route />
      {generating ? (
        <p role="status">Generating your itinerary…</p>
      ) : (
        <>
          <p role={planningError ? "alert" : undefined}>
            {planningError || "Generate daily activities for your saved stops."}
          </p>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void act({ action: "retry" })}
          >
            Generate itinerary
          </button>
        </>
      )}
    </div>
  );
  const meta = [
    { Icon: CalendarDays, label: "Duration", value: dates.length + " days" },
    {
      Icon: MapPin,
      label: "Destinations",
      value:
        b.cities.length + " " + (b.cities.length === 1 ? "city" : "cities"),
    },
    {
      Icon: Wallet,
      label: !v.sample
        ? "Admission est."
        : partial
          ? "Partial estimate"
          : "Estimated cost",
      value:
        (v.sample && trip.items.length) || admissionSummary(trip.items).priced
          ? mad(total) + " MAD"
          : "Unpriced",
    },
    { Icon: ShieldCheck, label: "Commitments", value: prot + " protected" },
  ];
  const chat = (
    <section className="copilot panel">
      <div className="copilot-head">
        <span className="agent-mark">
          <Sparkles size={21} />
        </span>
        <div>
          <h3>Rihla assistant</h3>
          <p>
            <i className={busy ? "pulse" : ""} />
            {busy
              ? "Working on your trip"
              : v.online
                ? v.model === "gpt-6.3-astra"
                  ? "GPT-6.3 Astra"
                  : v.model
                : "Local planner"}
          </p>
        </div>
        {chatOpen && (
          <button
            className="icon-btn"
            onClick={() => setChatOpen(false)}
            aria-label="Collapse conversation"
          >
            <X size={15} />
          </button>
        )}
      </div>
      <div className="copilot-body">
        {chatOpen ? (
          <div className="chat-log" aria-live="polite">
            {v.messages.slice(-8).map((m, i) => (
              <p key={i} className={"bubble " + m.role}>
                {m.text}
              </p>
            ))}
            {busy && (
              <p className="working">
                <Activity size={14} /> Execution in progress
              </p>
            )}
            <div ref={chatBottom} />
          </div>
        ) : (
          <div className="welcome">
            {v.messages.length ? (
              <button className="text-btn" onClick={() => setChatOpen(true)}>
                Show conversation <ChevronRight size={13} />
              </button>
            ) : (
              <p>What would you like to plan?</p>
            )}
          </div>
        )}
        <div className="suggestions">
          {(page === "Destinations"
            ? ["How far is Tangier from Asilah?", "Where is Chefchaouen?"]
            : [
                v.sample && v.approved
                  ? "Find cheaper stays"
                  : "Review my budget",
                openLeg ? "Find another option" : "Explain my route",
              ]
          ).map((s) => (
            <button key={s} disabled={busy} onClick={() => send(s)}>
              {s}
              <ArrowUpRight size={12} />
            </button>
          ))}
        </div>
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <textarea
            ref={composer}
            rows={2}
            maxLength={3000}
            aria-label="Message Rihla"
            placeholder="Ask about your journey…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(text);
              }
            }}
          />
          <div>
            <span>Enter to send</span>
            <button aria-label="Send message" disabled={busy || !text.trim()}>
              <ArrowUp size={15} />
            </button>
          </div>
        </form>
      </div>
    </section>
  );
  return (
    <div className="shell">
      {nav && (
        <button
          className="veil"
          aria-label="Close navigation"
          onClick={() => setNav(false)}
        />
      )}
      <aside className={"rail " + (nav ? "open" : "")}>
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate("Overview");
          }}
        >
          <Mark />
          <strong>
            Rihla<span>.</span>
          </strong>
        </a>
        <div className="rail-content">
          <p className="nav-label">WORKSPACE</p>
          <nav aria-label="Workspace">
            {pages.slice(0, 5).map(([p, Icon]) => (
              <button
                key={p}
                className={page === p ? "active" : ""}
                aria-current={page === p ? "page" : undefined}
                onClick={() => navigate(p)}
              >
                <Icon size={17} />
                {p === "Overview" ? "Journey overview" : p}
              </button>
            ))}
          </nav>
          <p className="nav-label second">AGENT TOOLS</p>
          <nav aria-label="Agent tools">
            {pages
              .slice(5)
              .filter(([p]) => p !== "Demo controls" || v.sample)
              .map(([p, Icon]) => (
                <button
                  key={p}
                  className={page === p ? "active" : ""}
                  onClick={() => navigate(p)}
                >
                  <Icon size={17} />
                  {p}
                </button>
              ))}
          </nav>
        </div>
        <div className="rail-bottom">
          <div className="rail-location">
            <Globe2 size={16} />
            <span>Morocco workspace</span>
          </div>
          <div className="profile">
            <span className="avatar">T</span>
            <div>
              <strong>Traveler</strong>
              <small>Local workspace</small>
            </div>
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="crumb">
            <button
              className="icon-btn mobile-menu"
              onClick={() => setNav(true)}
              aria-label="Open navigation"
            >
              <Menu size={20} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <b>{panelTitle}</b>
          </div>
          <button
            className="new-btn"
            disabled={busy}
            onClick={() => {
              setError("");
              setNew(v.routePlaces);
            }}
          >
            <Plus size={15} />
            New journey
          </button>
        </header>
        <div className="canvas">
          {error && !newTrip && error !== planningError && (
            <div className="error" role="alert">
              <span>{error}</span>
              <button
                className="icon-btn"
                aria-label="Dismiss error"
                onClick={() => setError("")}
              >
                <X size={14} />
              </button>
            </div>
          )}
          {page === "Overview" ? (
            <>
              <div className="page-heading">
                <h1>Journey overview</h1>
                <div className="heading-actions">
                  <button
                    className="subtle"
                    onClick={() => navigate("Destinations")}
                  >
                    <Map size={15} />
                    Explore the map
                  </button>
                  <button
                    className="subtle"
                    onClick={() => navigate("Harness inspector")}
                  >
                    <Activity size={14} />
                    Agent activity
                    <ChevronRight size={13} />
                  </button>
                </div>
              </div>
              <div
                className="hero"
                role="group"
                aria-label="Morocco journey summary"
              >
                <div className="hero-copy">
                  <span className="hero-tag">
                    <span />{" "}
                    {v.approved
                      ? "APPROVED ITINERARY"
                      : v.sample
                        ? "SAMPLE ITINERARY"
                        : "TRIP PREVIEW"}
                  </span>
                  <h2>
                    {v.sample ? "The Moroccan Circuit" : "Your Morocco Journey"}
                  </h2>
                  <div className="hero-route">
                    {b.cities.map((c, i) => (
                      <span key={c}>
                        {i > 0 && <i>→</i>}
                        {c}
                      </span>
                    ))}
                  </div>
                  <div className="hero-meta">
                    <span>
                      <CalendarDays size={14} />
                      {dayLabel(b.start, {
                        day: "numeric",
                        month: "short",
                      })}{" "}
                      –{" "}
                      {dayLabel(b.end, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                    <i />
                    <span>
                      <UsersRound size={14} />
                      {b.travelers}{" "}
                      {b.travelers === 1 ? "traveler" : "travelers"}
                    </span>
                  </div>
                </div>
                <span
                  className="hero-caption"
                  title="AI-generated destination illustration"
                >
                  <MapPin size={12} />
                  Marrakech, Morocco
                </span>
              </div>
              <div className="stats">
                {meta.map(({ Icon, label, value }, i) => (
                  <div className={"stat stat-" + i} key={label}>
                    <span className="stat-icon">
                      <Icon size={19} />
                    </span>
                    <div>
                      <small>{label}</small>
                      <strong>{value}</strong>
                    </div>
                  </div>
                ))}
              </div>
              {openLeg && (
                <div className="disrupt-banner">
                  <Flag size={17} />
                  <span>
                    {openLeg.title} canceled · {openLeg.from} → {openLeg.city}
                  </span>
                  <button
                    disabled={busy}
                    onClick={() =>
                      v.proposal
                        ? navigate("Review proposal")
                        : void act({ action: "retry" })
                    }
                  >
                    {v.proposal ? "Review change" : "Find replacement"}
                    <ArrowRight size={14} />
                  </button>
                </div>
              )}
              <div className="dashboard">
                <div className="panel itinerary-panel">
                  <div className="panel-heading">
                    <div className="section-label">
                      <span className="pin-dot" />{" "}
                      {v.approved
                        ? "APPROVED · VERSION " + v.version
                        : "PROPOSED ROUTE"}
                    </div>
                    <button
                      className="text-btn"
                      onClick={() => navigate("Itinerary")}
                    >
                      View itinerary <ArrowUpRight size={13} />
                    </button>
                  </div>
                  <h2>Your itinerary</h2>
                  {trip.items.length ? (
                    <>
                      <DayBook
                        research={(id) =>
                          act({ action: "research", itemId: id })
                        }
                        view={v}
                        trip={trip}
                        date={date}
                        setDate={setDay}
                      />
                    </>
                  ) : (
                    emptyItinerary
                  )}
                </div>
                <div className="right-stack">
                  {v.proposal && (
                    <section className="review-nudge">
                      <div className="nudge-top">
                        <span className="approval-icon">
                          <ShieldCheck size={17} />
                        </span>
                        <span>APPROVAL NEEDED</span>
                      </div>
                      <h3>
                        {v.approved
                          ? "Review proposed changes"
                          : "Review your itinerary"}
                      </h3>
                      <p>
                        {v.approved
                          ? "Compare the new plan with your approved trip."
                          : "Your proposed route is ready for your approval."}
                      </p>
                      <button onClick={() => navigate("Review proposal")}>
                        Review proposal <ArrowRight size={14} />
                      </button>
                    </section>
                  )}
                  {chat}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="page-kicker">
                <span className="line" />
                {["Demo controls", "Harness inspector"].includes(page)
                  ? "AGENT TOOLS"
                  : "MY JOURNEY"}
              </div>
              <div className="page-heading">
                <h1>{panelTitle}</h1>
                {page === "Destinations" && (
                  <button
                    className="subtle"
                    aria-expanded={chatOpen}
                    onClick={() => setChatOpen(!chatOpen)}
                  >
                    <Sparkles size={15} />
                    Ask Rihla
                  </button>
                )}
                {v.proposal &&
                  page !== "Review proposal" &&
                  page !== "Destinations" && (
                    <button
                      className="subtle"
                      onClick={() => navigate("Review proposal")}
                    >
                      <ShieldCheck size={15} />
                      Review proposal
                    </button>
                  )}
              </div>
              {page === "Destinations" && chatOpen && (
                <div className="atlas-chat">{chat}</div>
              )}
              {page === "Destinations" ? (
                <DestinationMap
                  key={v.id + v.routePlaces.map((p) => p.id).join(",")}
                  initial={v.routePlaces}
                  onPlan={(places) => {
                    setError("");
                    setNew(places);
                  }}
                />
              ) : (
                <div className="detail-grid">
                  <section className="panel detail-panel">
                    {page === "Itinerary" && (
                      <>
                        <div className="section-label">
                          <Route size={13} />
                          {v.approved ? "APPROVED ROUTE" : "PROPOSED ROUTE"}
                        </div>
                        <h2>{b.cities.join(" → ")}</h2>
                        {trip.items.length ? (
                          <>
                            {!v.approved && v.proposal && (
                              <div className="plan-ready" role="status">
                                <strong>
                                  Ready for review ·{" "}
                                  {v.sample
                                    ? mad(total) + " MAD estimated"
                                    : trip.items.filter(
                                        (i) => i.kind === "experience",
                                      ).length + " suggested visits"}
                                </strong>
                                <p>{v.proposal.reason}</p>
                              </div>
                            )}
                            <DayBook
                              research={(id) =>
                                act({ action: "research", itemId: id })
                              }
                              view={v}
                              trip={trip}
                              date={date}
                              setDate={setDay}
                            />
                          </>
                        ) : (
                          emptyItinerary
                        )}
                      </>
                    )}
                    {page === "Budget" &&
                      (trip.items.length ? (
                        <BudgetView trip={trip} />
                      ) : (
                        <p className="muted">
                          This route has no priced itinerary yet.
                        </p>
                      ))}
                    {page === "Review proposal" && (
                      <ProposalView view={v} act={act} busy={busy} />
                    )}
                    {page === "Harness inspector" && <Inspector view={v} />}
                    {page === "World Cup" && (
                      <>
                        <div className="world-icon">
                          <Flag size={27} />
                        </div>
                        <h2>Protected commitments</h2>
                        <p className="muted">
                          Your arrival deadline is checked against every
                          proposed journey.
                        </p>
                        {b.commitments.map((c, i) => (
                          <div key={i} className="match-card">
                            <span className="section-label">
                              <ShieldCheck size={14} />
                              {c.simulated
                                ? "SIMULATED FIXTURE"
                                : "TRAVELER COMMITMENT"}
                            </span>
                            <h3>{c.title}</h3>
                            <p>
                              <MapPin size={15} />
                              {c.venue} · {c.city}
                            </p>
                            <p>
                              <CalendarDays size={15} />
                              {dayLabel(c.date, {
                                day: "numeric",
                                month: "long",
                                year: "numeric",
                              })}
                            </p>
                            <div>
                              <b>Arrive by {c.arriveBy}</b>
                              <span>Starts {c.start}</span>
                            </div>
                          </div>
                        ))}
                        {!prot && (
                          <p className="muted">
                            This trip has no protected commitments.
                          </p>
                        )}
                        <button
                          className="secondary"
                          onClick={() => setNew(v.routePlaces)}
                        >
                          <Plus size={15} />
                          Plan a trip with a commitment
                        </button>
                      </>
                    )}
                    {v.sample && page === "Demo controls" && (
                      <>
                        <div className="section-label">
                          <FlaskConical size={14} /> SIMULATED EVENTS
                        </div>
                        <h2>Disrupt a journey</h2>
                        <p className="muted">
                          Cancel an approved service to start replanning. Each
                          event changes availability in the local catalog.
                        </p>
                        {v.approved ? (
                          v.approved.items
                            .filter((x) => x.kind === "transport")
                            .map((x) => (
                              <div className="demo-leg" key={x.id}>
                                <TrainFront size={18} />
                                <div>
                                  <strong>
                                    {x.from} → {x.city}
                                  </strong>
                                  <small>
                                    {x.date} · {x.title}
                                  </small>
                                </div>
                                <button
                                  className="secondary"
                                  disabled={busy || !!openLeg}
                                  onClick={() =>
                                    act({ action: "cancel", itemId: x.id })
                                  }
                                >
                                  Cancel service
                                </button>
                              </div>
                            ))
                        ) : (
                          <div className="notice">
                            <ShieldCheck size={19} />
                            <div>
                              Approve an itinerary to enable cancellation
                              controls.
                              {v.proposal && (
                                <button
                                  className="text-btn"
                                  onClick={() => navigate("Review proposal")}
                                >
                                  Review itinerary <ArrowRight size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                        {openLeg && (
                          <button
                            className="secondary"
                            disabled={busy}
                            onClick={() => act({ action: "retry" })}
                          >
                            Find another option
                          </button>
                        )}
                        <div className="reset">
                          <h3>Reset demonstration</h3>
                          <p>
                            Start a fresh four-city preview and clear the active
                            proposal and disruption.
                          </p>
                          {resetting ? (
                            <div className="actions">
                              <button
                                className="primary"
                                onClick={() => act({ action: "reset" })}
                              >
                                Confirm reset
                              </button>
                              <button
                                className="secondary"
                                onClick={() => setResetting(false)}
                              >
                                Keep trip
                              </button>
                            </div>
                          ) : (
                            <button
                              className="secondary"
                              onClick={() => setResetting(true)}
                            >
                              Reset demo
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </section>
                  <div className="right-stack">
                    {chat}
                    {page !== "Harness inspector" && (
                      <button
                        className="inspector-link"
                        onClick={() => navigate("Harness inspector")}
                      >
                        <Activity size={16} />
                        <span>Inspect execution</span>
                        <ArrowUpRight size={14} />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
          <footer>
            <span>
              <Compass size={13} /> Rihla workspace
            </span>
            <span>Budget in MAD · Morocco local time</span>
          </footer>
        </div>
      </main>
      {newTrip && (
        <TripForm
          close={() => setNew(null)}
          pending={busy}
          requestError={error}
          initialPlaces={newTrip}
          initialBrief={b}
          submit={(brief, placeIds) => {
            void act({ action: "new", brief, placeIds });
          }}
        />
      )}
    </div>
  );
}
