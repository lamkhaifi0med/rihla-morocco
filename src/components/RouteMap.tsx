"use client";
import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import { Maximize2 } from "lucide-react";
import type { CityPlace, RouteMeasure } from "../domain/geography";
import "leaflet/dist/leaflet.css";

export default function RouteMap({
  places,
  measure,
  activeId,
  onSelect,
}: {
  places: CityPlace[];
  measure: RouteMeasure;
  activeId?: number;
  onSelect: (id: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [runtime, setRuntime] = useState<{
    L: typeof Leaflet;
    map: Leaflet.Map;
  } | null>(null);
  const [tileIssue, setTileIssue] = useState(false);
  const selected = useRef(onSelect);
  selected.current = onSelect;
  const markers = useRef(new Map<number, Leaflet.Marker>());
  useEffect(() => {
    let closed = false,
      dispose = () => {};
    void import("leaflet")
      .then((L) => {
        if (closed || !container.current) return;
        const map = L.map(container.current, {
          zoomControl: false,
          scrollWheelZoom: false,
        }).setView([31.7, -7.6], 5);
        L.control.zoom({ position: "bottomright" }).addTo(map);
        L.control.scale({ imperial: false, position: "bottomleft" }).addTo(map);
        const tiles = L.tileLayer(
          "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          {
            maxZoom: 19,
            attribution:
              '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          },
        );
        tiles.on("tileerror", () => {
          if (!closed) setTileIssue(true);
        });
        tiles.addTo(map);
        const observer = new ResizeObserver(() => map.invalidateSize());
        observer.observe(container.current);
        dispose = () => {
          observer.disconnect();
          map.remove();
        };
        setRuntime({ L, map });
      })
      .catch(() => {
        if (!closed) setTileIssue(true);
      });
    return () => {
      closed = true;
      dispose();
    };
  }, []);
  function fit(
    map: Leaflet.Map,
    L: typeof Leaflet,
    stops: CityPlace[],
    path: [number, number][] = [],
  ) {
    if (stops.length === 1) map.setView([stops[0].lat, stops[0].lng], 11);
    else if (stops.length)
      map.fitBounds(
        L.latLngBounds(stops.map((p) => [p.lat, p.lng])).extend(
          L.latLngBounds(path),
        ),
        { padding: [42, 30], maxZoom: 13, animate: false },
      );
    else map.setView([31.7, -7.6], 5);
  }
  useEffect(() => {
    if (!runtime) return;
    const { map, L } = runtime,
      layer = L.layerGroup().addTo(map);
    markers.current.clear();
    places.forEach((p, i) => {
      const label = document.createElement("span");
      label.textContent = p.name;
      const marker = L.marker([p.lat, p.lng], {
        title: p.name,
        alt: p.name,
        icon: L.divIcon({
          className: "atlas-pin",
          html: String(i + 1),
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      });
      marker
        .addTo(layer)
        .bindTooltip(label, {
          direction: "auto",
          offset: [10, 0],
          className: "atlas-tip",
        })
        .on("click", () => selected.current(p.id));
      markers.current.set(p.id, marker);
    });
    fit(map, L, places);
    return () => {
      layer.remove();
      markers.current.clear();
    };
  }, [runtime, places]);
  useEffect(() => {
    if (!runtime || measure.path.length < 2) return;
    const { map, L } = runtime,
      layer = L.layerGroup().addTo(map);
    L.polyline(measure.path, {
      color: "#fffcf0",
      weight: 7,
      opacity: 0.85,
      interactive: false,
    }).addTo(layer);
    L.polyline(measure.path, {
      color: "#28674d",
      weight: 3.5,
      opacity: 0.95,
      dashArray: measure.mode === "direct" ? "5 8" : undefined,
      interactive: false,
    }).addTo(layer);
    return () => {
      layer.remove();
    };
  }, [runtime, measure]);
  useEffect(() => {
    if (!runtime) return;
    for (const [id, marker] of markers.current) {
      marker.getElement()?.classList.toggle("current", id === activeId);
      marker.setZIndexOffset(id === activeId ? 1000 : 0);
      if (id === activeId) {
        marker.openTooltip();
        if (!runtime.map.getBounds().contains(marker.getLatLng()))
          runtime.map.panTo(marker.getLatLng());
      } else marker.closeTooltip();
    }
  }, [runtime, places, activeId]);
  return (
    <section className="atlas-map" aria-label="Morocco route map">
      <div className="atlas-surface" ref={container} />
      <button
        type="button"
        className="atlas-fit"
        disabled={!runtime}
        onClick={() =>
          runtime && fit(runtime.map, runtime.L, places, measure.path)
        }
      >
        <Maximize2 size={14} />
        Fit route
      </button>
      {tileIssue && (
        <span className="atlas-tile-note">Some map tiles are unavailable.</span>
      )}
    </section>
  );
}
