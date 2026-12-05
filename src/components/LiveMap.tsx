"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLng, NavRoute } from "@/lib/companion-types";

const personIcon = (tone: "lime" | "red") =>
  L.divIcon({
    className: "",
    iconSize: [40, 47],
    iconAnchor: [20, 47],
    html: `<div style="display:flex;flex-direction:column;align-items:center;filter:drop-shadow(0 8px 14px rgba(0,0,0,.55))">
      <span style="width:40px;height:40px;border-radius:50%;padding:3px;box-sizing:border-box;background:${tone === "lime" ? "linear-gradient(180deg,#e4fc80,#c6e647)" : "linear-gradient(180deg,#ff7a7c,#e93537)"};box-shadow:0 0 22px ${tone === "lime" ? "rgba(212,242,90,.5)" : "rgba(255,77,79,.5)"}">
        <span style="display:flex;width:100%;height:100%;border-radius:50%;background:#11130f;align-items:center;justify-content:center">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="${tone === "lime" ? "#d4f25a" : "#ff8a8b"}"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0z"/></svg>
        </span>
      </span>
      <svg width="12" height="7" viewBox="0 0 12 7" style="margin-top:-1px"><path d="M0 0 H12 L6 7 Z" fill="${tone === "lime" ? "#c6e647" : "#e93537"}"/></svg>
    </div>`,
  });

const flagIcon = L.divIcon({
  className: "",
  iconSize: [30, 30],
  iconAnchor: [15, 15],
  html: `<div style="width:30px;height:30px;border-radius:10px;background:#f5f6f0;box-shadow:0 0 0 3px #0f110d,0 6px 16px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0b0c0a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4h11l-2 4 2 4H5"/></svg></div>`,
});

/** Real street map (OpenStreetMap tiles, darkened to match the app) with the rider and the active route. */
export default function LiveMap({ here, route, height }: { here: LatLng; route: NavRoute | null; height: number | string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const me = useRef<L.Marker | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: false, attributionControl: true }).setView([here.lat, here.lng], 15);
    // Standard OpenStreetMap tiles, turned dark by the CSS filter on .leaflet-tile-pane.
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(m);
    me.current = L.marker([here.lat, here.lng], { icon: personIcon("lime"), zIndexOffset: 1000 }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    me.current?.setLatLng([here.lat, here.lng]);
    if (!route) map.current?.panTo([here.lat, here.lng], { animate: true });
  }, [here, route]);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    if (!route) return;
    L.polyline(route.coords, { color: "#d4f25a", weight: 14, opacity: 0.18, lineCap: "round" }).addTo(g);
    L.polyline(route.coords, { color: "#d4f25a", weight: 5, opacity: 1, lineCap: "round", dashArray: "12 6" }).addTo(g);
    L.marker([route.to.lat, route.to.lng], { icon: flagIcon }).addTo(g);
    m.fitBounds(L.latLngBounds(route.coords), { padding: [50, 50], animate: true });
  }, [route]);

  return <div ref={el} style={{ height, width: "100%", position: "relative", zIndex: 0 }} />;
}
