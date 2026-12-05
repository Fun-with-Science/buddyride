import type { CSSProperties, ReactNode } from "react";
import { PersonGlyph } from "./Icon";

/**
 * The city map is one 1200 × 800 image in "world" pixels. A view shows part of it:
 * world x = centerX sits in the middle of the view, world y = topY at its top edge.
 * Markers and SVG overlays use world coordinates, so they always line up with the streets.
 *
 * The live map (Leaflet with dark tiles and real GPS) replaces the image later;
 * the screens only talk to this component.
 */
export type Place = (x: number, y: number) => CSSProperties;

export const WORLD = {
  rider: { x: 600, y: 380 },
  hospital: { x: 790, y: 294 },
  route: "M600 380 C 590 320, 585 285, 600 262 C 650 258, 730 270, 790 294",
  routeBack: "M790 294 C 730 270, 650 258, 600 262 C 585 285, 590 320, 600 380",
};

export function CityMap({
  centerX,
  topY,
  height,
  labels = [],
  overlay,
  children,
}: {
  centerX: number;
  topY: number;
  height: number | string;
  labels?: { x: number; y: number; text: string }[];
  overlay?: ReactNode;
  children?: (place: Place) => ReactNode;
}) {
  const place: Place = (x, y) => ({ position: "absolute", left: `calc(50% + ${x - centerX}px)`, top: y - topY });
  const sheet: CSSProperties = { left: `calc(50% - ${centerX}px)`, top: -topY };

  return (
    <div className="map" style={{ height }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="map-img" src="/map/city.jpg" alt="" style={sheet} />
      {labels.map((l) => (
        <span key={l.text} className="map-label" style={place(l.x, l.y)}>
          {l.text}
        </span>
      ))}
      {overlay && (
        <svg className="map-overlay" viewBox="0 0 1200 800" style={sheet} aria-hidden="true">
          {overlay}
        </svg>
      )}
      {children?.(place)}
    </div>
  );
}

export function RouteLine({ d }: { d: string }) {
  return (
    <>
      <path d={d} stroke="#d4f25a" strokeOpacity={0.18} strokeWidth={12} strokeLinecap="round" fill="none" />
      <path className="route-dash" d={d} stroke="#d4f25a" strokeWidth={3.5} strokeLinecap="round" strokeDasharray="10 4" fill="none" />
    </>
  );
}

/** Round pin with a person inside, anchored at its tip. */
export function PersonPin({ style, tone = "lime", bob = false }: { style: CSSProperties; tone?: "lime" | "red"; bob?: boolean }) {
  const ring = tone === "lime" ? "linear-gradient(180deg,#e4fc80,#c6e647)" : "linear-gradient(180deg,#ff7a7c,#e93537)";
  const tail = tone === "lime" ? "#c6e647" : "#e93537";
  const glow = tone === "lime" ? "rgba(212,242,90,.45)" : "rgba(255,77,79,.5)";
  const glyph = tone === "lime" ? "#d4f25a" : "#ff8a8b";
  const inner = tone === "lime" ? "#11130f" : "#1a0f0f";
  return (
    <div style={{ ...style, transform: "translate(-50%, -100%)", pointerEvents: "none" }}>
      <div className="ping" style={{ position: "absolute", left: -2, bottom: -22, width: 44, height: 44, borderRadius: "50%", background: glow }} />
      <div className={bob ? "bob" : undefined} style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center" }}>
        <span style={{ width: 40, height: 40, borderRadius: "50%", padding: 3, background: ring, boxShadow: `0 8px 20px rgba(0,0,0,.55), 0 0 22px ${glow}` }}>
          <span style={{ display: "flex", width: "100%", height: "100%", borderRadius: "50%", background: inner, alignItems: "center", justifyContent: "center" }}>
            <PersonGlyph size={20} color={glyph} />
          </span>
        </span>
        <svg width="12" height="7" viewBox="0 0 12 7" aria-hidden="true" style={{ marginTop: -1 }}>
          <path d="M0 0 H12 L6 7 Z" fill={tail} />
        </svg>
      </div>
    </div>
  );
}

export function HospitalMarker({ style }: { style: CSSProperties }) {
  return (
    <div
      style={{
        ...style,
        transform: "translate(-50%, -50%)",
        width: 26,
        height: 26,
        borderRadius: 8,
        background: "#f5f6f0",
        boxShadow: "0 0 0 3px #0f110d, 0 6px 16px rgba(0,0,0,.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      aria-label="Hospital"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0b0c0a" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
    </div>
  );
}
