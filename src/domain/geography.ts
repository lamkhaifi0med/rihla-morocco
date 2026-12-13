export interface CityPlace {
  id: number;
  name: string;
  region: string;
  lat: number;
  lng: number;
}
export interface RouteMeasure {
  mode: "road" | "direct";
  legsKm: number[];
  totalKm: number;
  path: [number, number][];
}
export const hubIds: Record<string, number> = {
  Marrakech: 2542997,
  Casablanca: 2553604,
  Rabat: 2538475,
  Tangier: 2530335,
};
export const guideIds: Record<string, number> = {
  ...hubIds,
  Essaouira: 2549263,
};
export const maxStops = 14;
export const isHub = (city: string) => Object.hasOwn(hubIds, city);
export const hasCatalog = (names: string[]) => names.every(isHub);
export const placeLabels = (places: CityPlace[]) =>
  places.map((p) =>
    places.filter((x) => x.name === p.name).length > 1 ||
    (Object.hasOwn(guideIds, p.name) && guideIds[p.name] !== p.id)
      ? p.name + " (" + p.id + ")"
      : p.name,
  );
export const km = (value: number) =>
  new Intl.NumberFormat("en-GB", {
    maximumFractionDigits: value < 10 ? 1 : 0,
  }).format(value) + " km";
export function directDistance(
  a: Pick<CityPlace, "lat" | "lng">,
  b: Pick<CityPlace, "lat" | "lng">,
) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function directRoute(places: CityPlace[]): RouteMeasure {
  const legsKm = places.slice(1).map((p, i) => directDistance(places[i], p));
  return {
    mode: "direct",
    legsKm,
    totalKm: legsKm.reduce((a, b) => a + b, 0),
    path: places.map((p) => [p.lat, p.lng]),
  };
}
