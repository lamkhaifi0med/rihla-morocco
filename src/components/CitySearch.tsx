"use client";
import { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  MapPin,
  Search,
  X,
} from "lucide-react";
import {
  km,
  maxStops,
  type CityPlace,
  type RouteMeasure,
} from "../domain/geography";

export function CitySearch({
  selected,
  onAdd,
}: {
  selected: CityPlace[];
  onAdd: (p: CityPlace) => void;
}) {
  const [query, setQuery] = useState(""),
    [open, setOpen] = useState(false),
    [results, setResults] = useState<CityPlace[]>([]),
    [status, setStatus] = useState<"idle" | "loading" | "done" | "failed">(
      "idle",
    ),
    [active, setActive] = useState(-1);
  const box = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    id = useId();
  useEffect(() => {
    if (!open || query.trim().length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          "/api/places?q=" + encodeURIComponent(query.trim()),
          { signal: abort.signal },
        );
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!abort.signal.aborted) {
          setResults(data.places);
          setStatus("done");
        }
      } catch {
        if (!abort.signal.aborted) setStatus("failed");
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, open]);
  function choose(p: CityPlace) {
    if (!selected.some((s) => s.id === p.id)) onAdd(p);
    setQuery("");
    setResults([]);
    setOpen(false);
    setActive(-1);
    input.current?.focus();
  }
  const shown = open && query.trim().length >= 2;
  return (
    <div
      className="city-search"
      ref={box}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <div className="city-search-field">
        <Search size={17} />
        <input
          ref={input}
          role="combobox"
          aria-label="Search Moroccan cities and towns"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={id}
          aria-activedescendant={
            shown && active >= 0 ? id + "-" + active : undefined
          }
          placeholder="Search cities and towns…"
          maxLength={80}
          value={query}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setResults([]);
            setStatus("loading");
            setActive(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              if (results.length)
                setActive((i) =>
                  e.key === "ArrowDown"
                    ? (i + 1) % results.length
                    : i <= 0
                      ? results.length - 1
                      : i - 1,
                );
            }
            if (e.key === "Enter" && query) {
              e.preventDefault();
              if (shown && results[active]) choose(results[active]);
            }
          }}
        />
        {shown && status === "loading" && (
          <LoaderCircle className="geo-spin" size={14} />
        )}
      </div>
      {shown && (
        <div className="city-results">
          <div role="listbox" id={id} aria-label="Matching places">
            {results.map((p, i) => (
              <button
                type="button"
                key={p.id}
                id={id + "-" + i}
                className={active === i ? "highlight" : ""}
                role="option"
                aria-selected={selected.some((s) => s.id === p.id)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(p)}
              >
                <MapPin size={16} />
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.region || "Morocco"} · {p.lat.toFixed(3)}°,{" "}
                    {p.lng.toFixed(3)}°
                  </small>
                </span>
                {selected.some((s) => s.id === p.id) && <Check size={14} />}
              </button>
            ))}
          </div>
          {status === "loading" && <p role="status">Searching Morocco…</p>}
          {status === "done" && !results.length && (
            <p role="status">No matching places. Try another spelling.</p>
          )}
          {status === "failed" && (
            <p role="alert">City search is unavailable. Try again.</p>
          )}
        </div>
      )}
    </div>
  );
}
export function StopEditor({
  places,
  onChange,
  activeId,
  onSelect,
  measure,
  compact = false,
}: {
  places: CityPlace[];
  onChange: (p: CityPlace[]) => void;
  activeId?: number;
  onSelect?: (p: CityPlace) => void;
  measure?: RouteMeasure;
  compact?: boolean;
}) {
  function move(i: number, shift: number) {
    const next = [...places];
    [next[i], next[i + shift]] = [next[i + shift], next[i]];
    onChange(next);
  }
  return (
    <div className={"stop-editor" + (compact ? " compact" : "")}>
      {places.length < maxStops && (
        <CitySearch
          selected={places}
          onAdd={(p) => {
            onChange([...places, p]);
            onSelect?.(p);
          }}
        />
      )}
      <ol className="stop-list">
        {places.map((p, i) => (
          <li key={p.id} className={activeId === p.id ? "picked" : ""}>
            <div className="stop-line">
              <span className="stop-no">{i + 1}</span>
              {onSelect ? (
                <button
                  type="button"
                  className="stop-name"
                  aria-pressed={activeId === p.id}
                  onClick={() => onSelect(p)}
                >
                  <strong>{p.name}</strong>
                  <small>{p.region || "Morocco"}</small>
                </button>
              ) : (
                <span className="stop-name">
                  <strong>{p.name}</strong>
                </span>
              )}
              <div className="stop-actions">
                <button
                  type="button"
                  disabled={i === 0}
                  title="Move earlier"
                  aria-label={"Move " + p.name + " earlier"}
                  onClick={() => move(i, -1)}
                >
                  <ChevronUp size={13} />
                </button>
                <button
                  type="button"
                  disabled={i === places.length - 1}
                  title="Move later"
                  aria-label={"Move " + p.name + " later"}
                  onClick={() => move(i, 1)}
                >
                  <ChevronDown size={13} />
                </button>
                <button
                  type="button"
                  aria-label={"Remove " + p.name}
                  title="Remove stop"
                  onClick={() => onChange(places.filter((x) => x.id !== p.id))}
                >
                  <X size={13} />
                </button>
              </div>
            </div>
            {measure && i < places.length - 1 && (
              <div className="stop-leg">
                {km(measure.legsKm[i])}{" "}
                {measure.mode === "road" ? "by road" : "straight-line"}
              </div>
            )}
          </li>
        ))}
      </ol>
      {!places.length && <p className="muted">Choose your first stop.</p>}
    </div>
  );
}
