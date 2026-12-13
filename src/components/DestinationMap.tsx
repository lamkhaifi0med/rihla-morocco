"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, MapPin, Route, Undo2 } from "lucide-react";
import type { AttractionSet } from "../domain/model";
import { wikidataUrl } from "../domain/attractions";
import { guide } from "../domain/guide";
import {
  directRoute,
  guideIds,
  km,
  type CityPlace,
  type RouteMeasure,
} from "../domain/geography";
import { StopEditor } from "./CitySearch";
import RouteMap from "./RouteMap";

export default function DestinationMap({
  initial,
  onPlan,
}: {
  initial: CityPlace[];
  onPlan: (stops: CityPlace[]) => void;
}) {
  const [places, setPlaces] = useState(initial),
    [activeId, setActiveId] = useState<number | null>(null);
  const key = places.map((p) => p.id).join(",");
  const direct = useMemo(() => directRoute(places), [places]);
  const [resolved, setResolved] = useState<{
    key: string;
    value: RouteMeasure;
  } | null>(null);
  const measure = resolved?.key === key ? resolved.value : direct;
  const loading = places.length > 1 && resolved?.key !== key;
  useEffect(() => {
    if (!key.includes(",")) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/distances?stops=" + key, {
          signal: abort.signal,
        });
        if (!res.ok) throw Error();
        const value: RouteMeasure = await res.json();
        if (!abort.signal.aborted) setResolved({ key, value });
      } catch {
        if (!abort.signal.aborted) setResolved({ key, value: direct });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [key, direct]);
  const active = places.find((p) => p.id === activeId) ?? places[0];
  const [results, setResults] = useState<{ id: number; data: AttractionSet }>();
  const id = active?.id;
  useEffect(() => {
    if (!id) return;
    const abort = new AbortController();
    fetch("/api/attractions?place=" + id, { signal: abort.signal })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data: AttractionSet = await res.json();
        if (!abort.signal.aborted) setResults({ id, data });
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setResults({ id, data: { source: "Unavailable", places: [] } });
      });
    return () => abort.abort();
  }, [id]);
  const result = results?.id === id ? results?.data : undefined;
  const cityGuide =
    active && guideIds[active.name] === active.id ? guide[active.name] : null;
  const changed = key !== initial.map((p) => p.id).join(",");
  return (
    <div className="atlas">
      <div className="atlas-planner">
        <header>
          <Route size={17} />
          <h2>Route planner</h2>
        </header>
        <StopEditor
          places={places}
          onChange={setPlaces}
          activeId={active?.id}
          onSelect={(p) => setActiveId(p.id)}
          measure={measure}
        />
        <div className="atlas-total">
          <span>
            {measure.mode === "road"
              ? "Road distance"
              : "Straight-line distance"}
          </span>
          <strong>{places.length > 1 ? km(measure.totalKm) : "—"}</strong>
        </div>
        <button
          className="primary"
          disabled={!places.length}
          onClick={() => onPlan(places)}
        >
          Plan this route <ArrowRight size={14} />
        </button>
        {changed && (
          <button
            className="atlas-restore"
            onClick={() => {
              setPlaces(initial);
              setActiveId(null);
            }}
          >
            <Undo2 size={13} />
            Restore journey stops
          </button>
        )}
      </div>
      <div className="atlas-main">
        <RouteMap
          places={places}
          measure={measure}
          activeId={active?.id}
          onSelect={setActiveId}
        />
        <div className="atlas-status" role="status">
          <span>
            {places.length} {places.length === 1 ? "stop" : "stops"}
          </span>
          <span>
            {loading
              ? "Checking road distances…"
              : places.length < 2
                ? "Add a second stop to measure distance."
                : measure.mode === "road"
                  ? "Driving route · OSRM / OpenStreetMap"
                  : "Road route unavailable · straight-line distances"}
          </span>
        </div>
        {active && (
          <section className="atlas-place">
            <div className="place-title">
              <span className="place-icon">
                <MapPin size={21} />
              </span>
              <div>
                <h2>{active.name}</h2>
                <p>
                  {active.region || "Morocco"} · {active.lat.toFixed(4)}°,{" "}
                  {active.lng.toFixed(4)}°
                </p>
              </div>
              <a
                href={"https://www.geonames.org/" + active.id + "/"}
                target="_blank"
                rel="noreferrer"
              >
                GeoNames <ArrowUpRight size={12} />
              </a>
            </div>
            {cityGuide && (
              <div className="atlas-guide">
                <p>{cityGuide.intro}</p>
                <a href={cityGuide.url} target="_blank" rel="noreferrer">
                  City guide <ArrowUpRight size={12} />
                </a>
              </div>
            )}
            <div className="atlas-guide">
              {!result ? (
                <p>Looking up nearby places…</p>
              ) : result.places.length ? (
                <details>
                  <summary>
                    Nearby places ({result.places.length}) · {result.source}
                  </summary>
                  {result.places.map((place) => (
                    <p key={place.id}>
                      <a
                        href={wikidataUrl(place)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {place.name} ↗
                      </a>{" "}
                      {place.description}
                    </p>
                  ))}
                </details>
              ) : (
                <p>No sourced places found near this stop.</p>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
