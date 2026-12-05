"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLng, NavRoute } from "@/lib/companion-types";

/** Pulsing blue dot: where the rider is right now. */
const meIcon = L.divIcon({ className: "", iconSize: [22, 22], iconAnchor: [11, 11], html: `<div class="me-dot"></div>` });

/** A crash site: pulsing red dot. */
const crashIcon = L.divIcon({ className: "", iconSize: [24, 24], iconAnchor: [12, 12], html: `<div class="crash-dot"></div>` });

/** Start of a route when it isn't the rider's own position (a chosen pickup point). */
const pickupIcon = L.divIcon({
  className: "",
  iconSize: [20, 20],
  iconAnchor: [10, 10],
  html: `<div style="width:20px;height:20px;border-radius:50%;background:#fff;border:5px solid #0b0b0f;box-shadow:0 2px 6px rgba(0,0,0,.25)"></div>`,
});

/** Destination: a red map pin, the shape everyone reads as "here". */
const destIcon = L.divIcon({
  className: "",
  iconSize: [30, 40],
  iconAnchor: [15, 38],
  html: `<svg width="30" height="40" viewBox="0 0 30 40" style="filter:drop-shadow(0 4px 6px rgba(0,0,0,.28))"><path d="M15 39c-1-6-13-14-13-24a13 13 0 0 1 26 0c0 10-12 18-13 24z" fill="#ff3b30" stroke="#c4170c" stroke-width="1"/><circle cx="15" cy="15" r="5" fill="#fff"/></svg>`,
});

type Props = {
  here: LatLng;
  route: NavRoute | null;
  height: number | string;
  /** A chosen pickup point (start of the route) when it isn't the rider's position. */
  pickup?: LatLng | null;
  /** false: a still picture of the streets around the rider (home screen). */
  interactive?: boolean;
  zoom?: number;
  /** Change this number to fly back to the rider. */
  recenter?: number;
  /** Room taken by panels over the map, so a route is framed in the open part. */
  inset?: { top: number; bottom: number };
  /** What the main dot means: the rider here and now, or a crash site. */
  marker?: "me" | "crash";
};

/** Real street map (OpenStreetMap) with the rider, pickup, route and destination. */
export default function LiveMap({ here, route, height, pickup = null, interactive = true, zoom = 15, recenter = 0, inset = { top: 40, bottom: 40 }, marker = "me" }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const me = useRef<L.Marker | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const follow = useRef(true);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, {
      zoomControl: false,
      attributionControl: interactive,
      dragging: interactive,
      touchZoom: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      boxZoom: false,
      keyboard: interactive,
      zoomSnap: 0.25,
      maxZoom: 19,
    }).setView([here.lat, here.lng], zoom);
    // OpenStreetMap's standard tiles, softened by CSS (.leaflet-tile-pane) to suit the light theme.
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(m);
    me.current = L.marker([here.lat, here.lng], { icon: marker === "crash" ? crashIcon : meIcon, zIndexOffset: 1000, interactive: false }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    // Once the rider drags the map, stop pulling it back to them until they tap "locate".
    m.on("dragstart", () => { follow.current = false; });
    map.current = m;
    // The map often mounts while its tab is still animating in; re-measure whenever the box changes size.
    const ro = new ResizeObserver(() => m.invalidateSize({ pan: false }));
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    me.current?.setLatLng([here.lat, here.lng]);
    if (!route && follow.current) map.current?.setView([here.lat, here.lng], Math.max(map.current.getZoom(), zoom), { animate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here.lat, here.lng, route]);

  useEffect(() => {
    if (!recenter) return;
    follow.current = true;
    map.current?.flyTo([here.lat, here.lng], Math.max(map.current.getZoom(), 16), { duration: 0.8 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenter]);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    if (pickup && !route) L.marker([pickup.lat, pickup.lng], { icon: pickupIcon }).addTo(g);
    if (!route) return;
    // Google-style line: a white casing under a solid blue route.
    L.polyline(route.coords, { color: "#ffffff", weight: 11, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(g);
    L.polyline(route.coords, { color: "#0a72ff", weight: 6.5, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(g);
    const start = route.from;
    if (Math.abs(start.lat - here.lat) + Math.abs(start.lng - here.lng) > 0.0005) L.marker([start.lat, start.lng], { icon: pickupIcon }).addTo(g);
    L.marker([route.to.lat, route.to.lng], { icon: destIcon }).addTo(g);
    m.fitBounds(L.latLngBounds(route.coords), { paddingTopLeft: [40, inset.top], paddingBottomRight: [40, inset.bottom], animate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, pickup]);

  return <div ref={el} style={{ height, width: "100%", position: "relative", zIndex: 0 }} />;
}
