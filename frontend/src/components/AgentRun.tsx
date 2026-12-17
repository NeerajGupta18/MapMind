import { Check, Loader2, X } from "lucide-react";
import type { StepEvent } from "../lib/api";

export const NODES = [
  ["resolve_city", "Resolve city", "Nominatim geocoding"],
  ["fetch_data", "Fetch data", "Overpass API: roads + places"],
  ["validate_roads", "Validate roads", "Names, duplicates, zero-length"],
  ["validate_pois", "Validate places", "Tags, coordinates, Null Island"],
  ["generate_report", "Score", "Health scores and A–F grade"],
  ["llm_summary", "AI analysis", "Expert commentary (Groq)"],
] as const;

/** The LangGraph pipeline, lit up node by node as the server streams events. */
export function AgentRun({ events, running, failed, elapsed }: { events: StepEvent[]; running: boolean; failed: boolean; elapsed: number }) {
  const done = new Set(events.map((e) => e.node));
  const current = NODES.findIndex(([id]) => !done.has(id));
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur">
      <div className="mb-4 flex items-center justify-between text-sm">
        <p className="font-medium text-slate-200">LangGraph agent</p>
        <p className="tabular-nums text-slate-400">{elapsed.toFixed(1)} s</p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {NODES.map(([id, label, hint], i) => {
          const ev = events.find((e) => e.node === id);
          const state = ev?.failed ? "failed" : ev ? "done" : running && i === current ? "active" : "waiting";
          return (
            <li key={id} className={`relative rounded-xl border p-3 transition ${state === "done" ? "border-emerald-400/40 bg-emerald-400/10" : state === "active" ? "border-sky-400/60 bg-sky-400/10" : state === "failed" ? "border-red-400/50 bg-red-500/10" : "border-white/10"}`}>
              <div className="flex items-center gap-2">
                <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${state === "done" ? "bg-emerald-400 text-night" : state === "failed" ? "bg-red-400 text-night" : state === "active" ? "bg-sky-400 text-night" : "bg-white/10 text-slate-400"}`}>
                  {state === "failed" ? <X size={14} /> : state === "done" ? <Check size={14} /> : state === "active" ? <Loader2 size={14} className="animate-spin" /> : i + 1}
                </span>
                <span className="text-sm font-medium">{label}</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-400">{ev ? ev.message.slice(0, 110) : hint}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
