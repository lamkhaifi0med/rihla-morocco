"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Flag, LoaderCircle, X } from "lucide-react";
import { type Brief } from "../domain/model";
import { placeLabels, type CityPlace } from "../domain/geography";
import { StopEditor } from "./CitySearch";
export default function TripForm({
  close,
  submit,
  initialPlaces,
  initialBrief,
  pending,
  requestError,
}: {
  close: () => void;
  initialPlaces: CityPlace[];
  initialBrief: Brief;
  pending: boolean;
  requestError: string;
  submit: (brief: Brief, ids: number[]) => void;
}) {
  const [places, setPlaces] = useState(initialPlaces);
  const names = placeLabels(places);
  const [b, set] = useState<Brief>({
      ...initialBrief,
      cities: names,
      commitments: [],
    }),
    [match, setMatch] = useState(false),
    [c, setC] = useState<Brief["commitments"][number]>({
      kind: "match",
      title: "Football match",
      city: names[0] ?? "",
      date: b.start,
      start: "19:00",
      end: "21:00",
      arriveBy: "17:00",
      simulated: false,
      venue: "",
    }),
    [error, setError] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const update = <K extends keyof Brief>(key: K, val: Brief[K]) =>
    set((prev) => ({ ...prev, [key]: val }));
  function changePlaces(next: CityPlace[]) {
    setPlaces(next);
    setError("");
  }
  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={close}
      aria-labelledby="new-heading"
    >
      <form
        aria-busy={pending}
        onSubmit={(e) => {
          e.preventDefault();
          if (pending) return;
          if (!places.length) {
            setError("Choose at least one city.");
            return;
          }
          const days = (Date.parse(b.end) - Date.parse(b.start)) / 86400000 + 1;
          if (days < places.length || days > 14) {
            setError("Choose 1–14 days and allow one day per stop.");
            return;
          }
          setError("");
          submit(
            {
              ...b,
              cities: names,
              interests: b.interests.map((i) => i.trim()).filter(Boolean),
              commitments: match
                ? [{ ...c, city: names.includes(c.city) ? c.city : names[0] }]
                : [],
            },
            places.map((p) => p.id),
          );
        }}
      >
        <header>
          <div>
            <span className="eyebrow">TRIP PLANNER</span>
            <h2 id="new-heading">New journey</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={close}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </header>
        <fieldset disabled={pending} className="journey-fields">
          <fieldset>
            <legend>Destinations in travel order</legend>
            <StopEditor places={places} onChange={changePlaces} compact />
            <p className="form-coverage">
              Visits use nearby Wikidata places where available. Times are
              suggestions. Guide prices are indicative. Travel, lodging and
              meals have no quotes.
            </p>
          </fieldset>
          <div className="form-grid">
            <label>
              Arrival date
              <input
                type="date"
                required
                value={b.start}
                onChange={(e) => update("start", e.target.value)}
              />
            </label>
            <label>
              Departure date
              <input
                type="date"
                required
                min={b.start}
                value={b.end}
                onChange={(e) => update("end", e.target.value)}
              />
            </label>
            <label>
              Travelers
              <input
                type="number"
                min={1}
                max={8}
                required
                value={b.travelers}
                onChange={(e) => update("travelers", +e.target.value)}
              />
            </label>
            <label>
              Budget in MAD
              <input
                type="number"
                min={1}
                max={1000000}
                required
                value={b.budget}
                onChange={(e) => update("budget", +e.target.value)}
              />
            </label>
          </div>
          <label className="checkline">
            <input
              type="checkbox"
              checked={b.strict}
              onChange={(e) => update("strict", e.target.checked)}
            />{" "}
            Treat budget as a strict maximum
          </label>
          <label>
            Interests
            <input
              value={b.interests.join(", ")}
              onChange={(e) =>
                update(
                  "interests",
                  e.target.value.split(",").map((v) => v.trimStart()),
                )
              }
              placeholder="Culture, local food, gardens"
            />
          </label>
          <label className="checkline">
            <input
              type="checkbox"
              checked={match}
              onChange={(e) => setMatch(e.target.checked)}
            />
            <Flag size={15} /> Protect a match or reservation
          </label>
          {match && (
            <div className="form-grid">
              <label>
                Commitment
                <select
                  value={c.kind}
                  onChange={(e) => {
                    const kind = e.target.value as typeof c.kind;
                    setC({
                      ...c,
                      kind,
                      title:
                        kind === "match"
                          ? "Football match"
                          : "Fixed reservation",
                    });
                  }}
                >
                  <option value="match">Football match</option>
                  <option value="reservation">Fixed reservation</option>
                </select>
              </label>
              <label>
                City
                <select
                  value={names.includes(c.city) ? c.city : (names[0] ?? "")}
                  onChange={(e) => setC({ ...c, city: e.target.value })}
                >
                  {names.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                Venue
                <input
                  required
                  value={c.venue}
                  onChange={(e) => setC({ ...c, venue: e.target.value })}
                />
              </label>
              <label>
                Date
                <input
                  type="date"
                  min={b.start}
                  max={b.end}
                  required
                  value={c.date}
                  onChange={(e) => setC({ ...c, date: e.target.value })}
                />
              </label>
              {(["arriveBy", "start", "end"] as const).map((k, i) => (
                <label key={k}>
                  {["Arrive by", "Starts", "Ends"][i]}
                  <input
                    type="time"
                    required
                    value={c[k]}
                    onChange={(e) => setC({ ...c, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
          )}
          <p className="fine">
            Starting a new journey replaces the active journey.
          </p>
        </fieldset>
        {!pending && (error || requestError) && (
          <p className="error" role="alert">
            {error || requestError}
          </p>
        )}
        <button className="primary" type="submit" disabled={pending}>
          {pending ? (
            <>
              <LoaderCircle className="geo-spin" size={15} />
              <span role="status">Generating itinerary…</span>
            </>
          ) : (
            <>
              Generate itinerary <ArrowRight size={15} />
            </>
          )}
        </button>
      </form>
    </dialog>
  );
}
