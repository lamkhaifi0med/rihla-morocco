"use client";
import reviewed from "../../data/visitor-references.json";
import type { VisitorReference } from "../domain/model";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Clock3,
  MapPin,
  Ticket,
  Route,
} from "lucide-react";
import { outline, unpricedServices } from "../domain/catalog";
import {
  activityFact,
  visitorInfo,
  wikidataUrl,
  mapUrl,
  guideUrl,
} from "../domain/attractions";
import { directDistance, km } from "../domain/geography";
import {
  mad,
  dayLabel,
  type Trip,
  type View,
  type VisitGuide,
  type VisitGuides,
  type VisitListing,
} from "../domain/model";
import { DayTabs, Timeline } from "./Details";

function Facts({ entry }: { entry: VisitListing }) {
  return (
    <dl className="visit-facts">
      {entry.hours && (
        <div>
          <dt>
            <Clock3 size={14} />
            Hours
          </dt>
          <dd>{entry.hours}</dd>
        </div>
      )}
      {entry.price && (
        <div>
          <dt>
            <Ticket size={14} />
            Entry
          </dt>
          <dd>{entry.price}</dd>
        </div>
      )}
    </dl>
  );
}

function Credit({ guide, entry }: { guide: VisitGuide; entry: VisitListing }) {
  return (
    <span className="visit-credit">
      <a href={guideUrl(guide)} target="_blank" rel="noreferrer">
        {guide.source} ↗
      </a>{" "}
      ·{" "}
      {entry.updated
        ? "Listing updated " + entry.updated
        : "Update date unknown"}
    </span>
  );
}

function Guide({ guide, city }: { guide?: VisitGuide; city: string }) {
  const [both, setBoth] = useState(false);
  const entries = guide?.entries ?? [];
  const complete = entries.filter((e) => e.price && e.hours);
  if (!guide || !entries.length)
    return <p className="guide-note">No visitor listings found for {city}.</p>;
  return (
    <section className="city-book">
      <div className="book-filter">
        <button aria-pressed={!both} onClick={() => setBoth(false)}>
          All {entries.length}
        </button>
        <button
          aria-pressed={both}
          disabled={!complete.length}
          onClick={() => setBoth(true)}
        >
          Price + hours ({complete.length})
        </button>
      </div>
      <p className="guide-note">
        Around {city} · Separate from your plan. Check current rates and hours
        with the venue.
      </p>
      {(both ? complete : entries).map((e, i) => (
        <article key={e.name + i}>
          <h4>
            {e.name}
            {e.lat !== undefined && e.lng !== undefined && (
              <a
                href={mapUrl({ lat: e.lat, lng: e.lng })}
                target="_blank"
                rel="noreferrer"
              >
                Map <ArrowUpRight size={12} />
              </a>
            )}
          </h4>
          <Facts entry={e} />
          <Credit guide={guide} entry={e} />
        </article>
      ))}
    </section>
  );
}

export default function DayBook({
  research,
  view,
  trip,
  date,
  setDate,
}: {
  research: (id: string) => Promise<void>;
  view: View;
  trip: Trip;
  date: string;
  setDate: (date: string) => void;
}) {
  const [searching, setSearching] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [data, setData] = useState<{ key: string; guides: VisitGuides }>();
  const key = trip.demo ? "" : view.routePlaces.map((p) => p.id).join(",");
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    fetch("/api/visit-guides?stops=" + key, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const guides: VisitGuides = await res.json();
        if (!controller.signal.aborted) setData({ key, guides });
      })
      .catch(() => {
        if (!controller.signal.aborted) setData({ key, guides: {} });
      });
    return () => controller.abort();
  }, [key]);
  if (trip.demo)
    return (
      <>
        <DayTabs trip={trip} date={date} setDate={setDate} />
        <Timeline
          trip={trip}
          date={date}
          canceled={view.canceled}
          attractions={view.attractions}
        />
      </>
    );
  const days = outline(trip.brief);
  const day = days.find((d) => d.date === date) ?? days[0];
  const city = day.city;
  const id = view.routePlaces[trip.brief.cities.indexOf(city)]?.id;
  const guide =
    view.attractions?.[city]?.guide ??
    (data?.key === key ? data.guides[id] : undefined);
  const items = trip.items
    .filter((i) => i.date === day.date)
    .sort((a, b) => a.start.localeCompare(b.start));
  const gaps = unpricedServices(trip.brief).filter((g) => g.date === date);
  const visits = items.filter((i) => i.kind === "experience");
  const stops = items.map((item) => activityFact(item, view.attractions));
  const loading = !guide && data?.key !== key;
  const changeDay = (d: string) => {
    setExpanded(false);
    setDate(d);
  };
  return (
    <div className="travel-book">
      <DayTabs trip={trip} date={date} setDate={changeDay} />
      <header className="book-title">
        <div>
          <small>
            {dayLabel(day.date, {
              weekday: "long",
              day: "numeric",
              month: "short",
            })}
          </small>
          <h3>{city}</h3>
        </div>
        <button aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Route size={15} /> : <BookOpen size={15} />}{" "}
          {expanded
            ? "Day plan"
            : loading
              ? "Loading guide…"
              : "City guide · " + (guide?.entries.length ?? 0)}
        </button>
      </header>
      {expanded ? (
        loading ? (
          <p role="status">Looking up visitor details…</p>
        ) : (
          <Guide key={city} city={city} guide={guide} />
        )
      ) : (
        <>
          <p className="book-key">
            {visits.length} {visits.length === 1 ? "visit" : "visits"} ·
            Suggested times · Confirm access before travel
          </p>
          {gaps
            .filter((g) => g.kind === "transport")
            .map((g) => (
              <p className="book-transfer" key={g.kind}>
                {g.title} · Arrange transfer
              </p>
            ))}
          {!visits.length && (
            <p className="guide-note">
              No additional sourced visits for this day.
            </p>
          )}
          {items.map((item, i) => {
            const fact = stops[i];
            const prev = stops[i - 1];
            const entry = fact && visitorInfo(guide, fact.place.id);
            const ref =
              fact &&
              (view.attractions?.[city]?.references?.[fact.place.id] ??
                (reviewed as Record<string, VisitorReference>)[fact.place.id]);
            const note = fact && view.webNotes?.[fact.place.id];
            if (!fact)
              return (
                <div key={item.id} className="book-transfer">
                  {item.start} · {item.title} · {item.description}
                </div>
              );
            return (
              <article className="visit-stop item experience" key={item.id}>
                <div className="visit-time">
                  {item.start}
                  <small>{item.end}</small>
                </div>
                <div className="visit-body">
                  {prev && (
                    <span className="visit-distance">
                      {km(directDistance(prev.place, fact.place))} direct from
                      previous stop
                    </span>
                  )}
                  <h4>
                    <strong>{item.title}</strong>
                  </h4>
                  <p>{fact.place.description}</p>
                  {item.visit && (
                    <div className="visit-decision">
                      <div className="visit-verdict">
                        <span>
                          {item.visit.hours === "listed"
                            ? "Fits listed hours"
                            : item.visit.hours === "tour"
                              ? "Listed tour start"
                              : item.visit.hours === "conditional"
                                ? "Check seasonal exceptions"
                                : ref?.hours
                                  ? "Check listed hours"
                                  : "Hours unverified"}
                        </span>
                        <b>
                          {item.cents === null
                            ? ref?.price
                              ? "Outside estimate"
                              : "Entry unknown"
                            : item.cents === 0
                              ? "Listed free"
                              : mad(item.cents) + " MAD est."}
                        </b>
                      </div>
                      <details>
                        <summary>Why this visit?</summary>
                        <p>
                          {item.visit.interests.length
                            ? "Matches your interests in " +
                              item.visit.interests.join(" and ") +
                              "."
                            : "Adds a distinct stop to your time in " +
                              city +
                              "."}{" "}
                          {item.visit.hours === "listed"
                            ? "Your full visit fits the published window."
                            : item.visit.hours === "tour"
                              ? "The guide lists this departure. Confirm tour duration."
                              : item.visit.hours === "conditional"
                                ? "This time fits the listed hours, but special closures may apply."
                                : "The guide has no usable schedule. Confirm access before going."}
                        </p>
                        {item.cents !== null && item.visit.unit !== null && (
                          <p>
                            {item.basis} · {mad(item.visit.unit)} MAD ×{" "}
                            {trip.brief.travelers} = {mad(item.cents)} MAD
                          </p>
                        )}
                        {trip.comparisons?.[item.id] && (
                          <p>{trip.comparisons[item.id]}</p>
                        )}
                      </details>
                    </div>
                  )}
                  {entry && guide ? (
                    <>
                      <Facts entry={entry} />
                      <Credit entry={entry} guide={guide} />
                    </>
                  ) : null}
                  {ref && (
                    <div className="source-note">
                      {(ref.hours || ref.price) && (
                        <b>
                          {[ref.hours, ref.price].filter(Boolean).join(" · ")}
                        </b>
                      )}
                      <p>{ref.note}</p>
                      <a href={ref.url} target="_blank" rel="noreferrer">
                        {ref.publisher} ↗
                      </a>{" "}
                      · Checked {ref.checked}
                    </div>
                  )}
                  {note && (
                    <div className="source-note web-note" role="status">
                      <b>Web check · {note.checked.slice(0, 10)}</b>
                      <p>{note.text}</p>
                      {note.urls.map((url) => (
                        <a
                          href={url}
                          key={url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {new URL(url).hostname} ↗{" "}
                        </a>
                      ))}
                      <small>
                        For reference only. Schedule and budget unchanged.
                      </small>
                    </div>
                  )}
                  <div className="visit-links">
                    {view.online && (
                      <button
                        className="check-web"
                        type="button"
                        disabled={!!view.activeRun || !!searching}
                        onClick={async () => {
                          setSearching(item.id);
                          try {
                            await research(item.id);
                          } finally {
                            setSearching("");
                          }
                        }}
                      >
                        {searching === item.id
                          ? "Checking…"
                          : note
                            ? "Recheck web"
                            : "Check the web"}
                      </button>
                    )}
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
                    >
                      <MapPin size={12} /> Map
                    </a>
                    {!item.visit &&
                      !loading &&
                      (!entry?.price || !entry.hours) && (
                        <span>
                          {!entry
                            ? "Hours & entry unknown"
                            : entry.price
                              ? "Hours unknown"
                              : "Entry unknown"}
                        </span>
                      )}
                  </div>
                </div>
              </article>
            );
          })}
          {gaps
            .filter((g) => g.kind === "stay")
            .map((g) => (
              <p className="book-transfer" key={g.kind}>
                {g.title} · Arrange separately
              </p>
            ))}
        </>
      )}
      {guide?.entries.length ? (
        <footer className="book-credit">
          Visitor details adapted from{" "}
          <a href={guideUrl(guide)} target="_blank" rel="noreferrer">
            Wikivoyage contributors
          </a>{" "}
          ·{" "}
          <a
            href="https://creativecommons.org/licenses/by-sa/4.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC BY-SA 4.0
          </a>
        </footer>
      ) : null}
    </div>
  );
}
