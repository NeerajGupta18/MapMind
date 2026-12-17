import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { pretty, type Report } from "../lib/api";

/** Leaflet map of the area checked, with flagged places (red) and roads (amber). */
export function IssueMap({ report }: { report: Report }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!el.current) return;
    const b = report.bbox_used;
    const bounds = L.latLngBounds([b.min_lat, b.min_lon], [b.max_lat, b.max_lon]);
    const map = L.map(el.current, { scrollWheelZoom: false, attributionControl: true }).fitBounds(bounds, { padding: [20, 20] });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    L.rectangle(bounds, { color: "#34d399", weight: 1.5, fillOpacity: 0.04, dashArray: "6 6" }).addTo(map);
    for (const p of report.flagged_pois) {
      L.circleMarker([p.lat, p.lon], { radius: 7, color: "#fff", weight: 1.5, fillColor: "#f87171", fillOpacity: 0.95 })
        .bindPopup(`<b>${escape(p.name || "Unnamed place")}</b><br>${p.issues.map(pretty).join(", ")}`).addTo(map);
    }
    for (const r of report.top_road_issues) {
      if (r.lat == null || r.lon == null) continue;
      L.circleMarker([r.lat, r.lon], { radius: 6, color: "#fff", weight: 1.5, fillColor: "#fbbf24", fillOpacity: 0.95 })
        .bindPopup(`<b>${escape(r.road_name || "Unnamed road")}</b> (${escape(r.highway_type ?? "road")})<br>${r.issues.map((i) => pretty(i.type)).join(", ")}`).addTo(map);
    }
    return () => { map.remove(); };
  }, [report]);
  return <div ref={el} className="h-[380px] w-full" role="region" aria-label="Map of flagged issues" />;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
