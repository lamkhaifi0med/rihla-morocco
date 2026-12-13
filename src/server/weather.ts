import { DateTime } from "luxon";
import type { City } from "../domain/model";
import {placesByNames} from "./geography";
export async function forecast(
  city: City,
  date: string,
  fetcher: typeof fetch = fetch,
) {
  const today = DateTime.now().setZone("Africa/Casablanca").startOf("day");
  const offset = DateTime.fromISO(date, { zone: "Africa/Casablanca" }).diff(
    today,
    "days",
  ).days;
  if (offset < 0 || offset > 15)
    return {
      available: false,
      source: "ESTIMATED" as const,
      detail:
        "Forecast unavailable for this date. The live forecast window is up to 16 days.",
    };
  const {lat,lng:lon}=placesByNames([city])[0];
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    daily: "temperature_2m_max,precipitation_probability_max",
    start_date: date,
    end_date: date,
    timezone: "Africa/Casablanca",
  }).toString();
  const res = await fetcher(url, {
    signal: AbortSignal.timeout(4000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Open-Meteo returned HTTP " + res.status + ".");
  const body = await res.json();
  const high = body.daily?.temperature_2m_max?.[0],
    rain = body.daily?.precipitation_probability_max?.[0];
  if (!Number.isFinite(high) || !Number.isFinite(rain))
    throw new Error("Open-Meteo returned incomplete daily data.");
  return {
    available: true,
    source: "LIVE" as const,
    detail:
      city +
      " · " +
      date +
      " · high " +
      high +
      "°C, rain probability " +
      rain +
      "%. Open-Meteo.",
    retrievedAt: new Date().toISOString(),
  };
}
export async function weatherWithFallback(
  city: City,
  date: string,
  log: (type: string, title: string, detail: string, source?: "LIVE") => void,
  fetcher: typeof fetch = fetch,
) {
  try {
    const result = await forecast(city, date, fetcher);
    log(
      "weather",
      "Forecast result",
      result.detail,
      result.available ? "LIVE" : undefined,
    );
    return result;
  } catch {
    log(
      "error",
      "Weather provider unavailable",
      "The provider failed to return a usable forecast.",
    );
    log(
      "fallback",
      "Weather omitted",
      "Planning continues without a weather assumption.",
    );
    return { available: false, detail: "Live weather unavailable." };
  }
}
