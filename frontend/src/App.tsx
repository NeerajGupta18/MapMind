import { ArrowRight, Code2, Hand, Layers, Play, Search, ShieldCheck, Sparkles, Workflow, Zap } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { AgentRun, NODES } from "./components/AgentRun";
import { ReportView } from "./components/ReportView";
import { SafeBoundary, webglAvailable } from "./components/SafeBoundary";
import { getJSON, gradeColor, startCheck, type City, type FinalEvent, type Report, type StepEvent } from "./lib/api";

const Globe = lazy(() => import("./scene/Globe"));
const has3d = webglAvailable();

/** Shown where 3D isn't available: a simple glowing globe outline. */
const FlatGlobe = () => (
  <div className="grid size-full place-items-center">
    <div className="relative size-64 rounded-full border border-emerald-400/30 bg-[radial-gradient(circle_at_35%_30%,rgba(52,211,153,0.25),transparent_60%)] shadow-[0_0_80px_rgba(16,185,129,0.15)]">
      <div className="absolute inset-x-0 top-1/2 h-px bg-emerald-400/20" />
      <div className="absolute inset-y-0 left-1/2 w-px bg-emerald-400/20" />
      <div className="absolute inset-[18%] rounded-full border border-emerald-400/15" />
    </div>
  </div>
);

type Run = { city: string; events: StepEvent[]; status: "running" | "complete" | "error"; report?: Report; error?: string; cached: boolean; started: number; ended?: number };

export default function App() {
  const [cities, setCities] = useState<City[]>([]);
  const [recent, setRecent] = useState<{ city: string; grade: string; score: number }[]>([]);
  const [query, setQuery] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const source = useRef<EventSource | null>(null);
  const results = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getJSON<City[]>("/cities").then(setCities).catch(() => {});
    getJSON<typeof recent>("/recent").then(setRecent).catch(() => {});
    return () => source.current?.close();
  }, []);
  useEffect(() => {
    if (run?.status !== "running") return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [run?.status]);

  async function check(city: string) {
    const name = city.trim();
    if (!name || run?.status === "running") return;
    setQuery(name); setError("");
    source.current?.close();
    try {
      const { job_id, cached } = await startCheck(name);
      setRun({ city: name, events: [], status: "running", cached, started: Date.now() });
      setTimeout(() => results.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
      const es = new EventSource(`/api/jobs/${job_id}/stream`);
      source.current = es;
      es.onmessage = (m) => {
        const ev = JSON.parse(m.data) as StepEvent | FinalEvent | { type: "status" };
        if (ev.type === "step") setRun((r) => r && { ...r, events: [...r.events, ev] });
        if (ev.type === "final") {
          es.close();
          setRun((r) => r && { ...r, status: ev.status, report: ev.report ?? undefined, error: ev.error ?? undefined, cached: ev.cached, ended: Date.now() });
          getJSON<typeof recent>("/recent").then(setRecent).catch(() => {});
        }
      };
      es.onerror = () => { es.close(); setRun((r) => r && r.status === "running" ? { ...r, status: "error", error: "Lost connection to the agent. Please try again.", ended: Date.now() } : r); };
    } catch (e) { setError((e as Error).message); }
  }

  const submit = (e: FormEvent) => { e.preventDefault(); check(query); };
  const busy = run?.status === "running";
  const suggestions = query.length > 0 ? cities.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()) && c.name !== query).slice(0, 5) : [];
  const elapsed = run ? ((run.ended ?? now) - run.started) / 1000 : 0;

  return (
    <div>
      <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-night/70 backdrop-blur-lg">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
          <a href="#" className="flex items-center gap-2 text-lg font-bold"><img src="/favicon.svg" alt="" className="size-8" /> MapMind</a>
          <nav className="hidden gap-6 text-sm text-slate-300 md:flex">
            <a href="#agent" className="hover:text-white">The agent</a>
            <a href="#checks" className="hover:text-white">What it checks</a>
          </nav>
          <a href="https://github.com/NeerajGupta18/MapMind" className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-sm hover:bg-white/5"><Code2 size={15} /> GitHub</a>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
        <div className="absolute -top-40 left-1/4 h-[500px] w-[800px] rounded-full bg-emerald-600/15 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-6 px-4 pt-24 pb-10 lg:grid-cols-[1fr_1.05fr] lg:pt-28">
          <div className="min-w-0 space-y-6">
            <p className="motion-safe:animate-fade-up inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-sm text-emerald-200"><Sparkles size={14} /> LangGraph agent · live OpenStreetMap data</p>
            <h1 className="motion-safe:animate-fade-up text-4xl font-bold tracking-tight [animation-delay:80ms] sm:text-6xl">Is your city&apos;s map <span className="text-gradient">telling the truth?</span></h1>
            <p className="motion-safe:animate-fade-up max-w-lg text-lg text-slate-300 [animation-delay:160ms]">Name a city. An AI agent pulls live map data, checks every road and place for errors, and grades the map from A to F with a report you can act on.</p>
            <form onSubmit={submit} className="motion-safe:animate-fade-up relative max-w-lg [animation-delay:240ms]">
              <div className="flex gap-2 rounded-2xl border border-white/15 bg-white/5 p-2 backdrop-blur focus-within:border-emerald-400/60">
                <Search size={20} className="ml-2 self-center text-slate-400" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Try “Pune, India”" aria-label="City" maxLength={80} autoComplete="off"
                  className="min-w-0 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-slate-500" />
                <button disabled={busy || query.trim().length < 2} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-night transition hover:bg-emerald-300 disabled:opacity-50">
                  {busy ? "Running…" : <>Check map <ArrowRight size={16} /></>}
                </button>
              </div>
              {suggestions.length > 0 && !busy && (
                <ul className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-white/10 bg-slate-900/95 backdrop-blur">
                  {suggestions.map((c) => <li key={c.name}><button type="button" onClick={() => check(c.name)} className="w-full px-4 py-2 text-left text-sm hover:bg-white/5">{c.name}</button></li>)}
                </ul>
              )}
            </form>
            {error && <p role="alert" className="max-w-lg rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
            {recent.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-slate-400">Recently checked:</span>
                {recent.map((r) => (
                  <button key={r.city} onClick={() => check(r.city)} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 hover:bg-white/5">
                    <b style={{ color: gradeColor(r.grade) }}>{r.grade}</b>{r.city}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="relative h-[360px] sm:h-[480px]" aria-label="3D globe. Select a city to check its map.">
            {has3d ? (
              <SafeBoundary fallback={<FlatGlobe />}>
                <Suspense fallback={<div className="grid size-full place-items-center"><div className="size-56 animate-pulse rounded-full bg-emerald-400/10" /></div>}>
                  <Globe cities={cities} active={run?.city ?? null} busy={!!busy} onPick={(c) => check(c.name)} />
                </Suspense>
              </SafeBoundary>
            ) : <FlatGlobe />}
            <p className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs text-slate-300 backdrop-blur">
              <Hand size={13} /> {has3d ? <><span className="pointer-coarse:hidden">Drag to spin · </span>tap a city to check it</> : "Type a city to check it"}
            </p>
          </div>
        </div>
      </section>

      <div ref={results} className="mx-auto max-w-6xl scroll-mt-20 space-y-4 px-4">
        {run && (<>
          <h2 className="pt-4 text-2xl font-bold tracking-tight">{run.status === "complete" ? "Report for " : "Checking "}{run.city}</h2>
          <AgentRun events={run.events} running={busy} failed={run.status === "error"} elapsed={elapsed} />
          {run.status === "running" && run.events.length < 2 && <p className="text-sm text-slate-400">Fetching live map data usually takes 10–40 seconds.</p>}
          {run.status === "error" && <p role="alert" className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">{run.error}</p>}
          {run.report && <ReportView report={run.report} cached={run.cached} />}
        </>)}
      </div>

      <section id="agent" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20">
        <p className="text-sm font-semibold tracking-wide text-emerald-300 uppercase">The agent</p>
        <h2 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">A six-node LangGraph state machine, streamed live.</h2>
        <p className="mt-3 max-w-2xl text-slate-400">Each node reads and updates a shared state. If the city can't be found it retries with a simpler name; if the data fetch fails it widens the area and falls back to a mirror server. Every step is pushed to your browser with Server-Sent Events as it happens.</p>
        <ol className="mt-10 grid gap-3 md:grid-cols-6">
          {NODES.map(([id, label, hint], i) => (
            <li key={id} className="relative rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <span className="text-xs font-semibold text-emerald-300">0{i + 1}</span>
              <p className="mt-1 font-semibold">{label}</p>
              <p className="mt-1 text-xs text-slate-400">{hint}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="checks" className="border-y border-white/10 bg-white/[0.02]">
        <div className="mx-auto grid max-w-6xl gap-4 px-4 py-20 sm:grid-cols-2 lg:grid-cols-4">
          {[
            [Layers, "Road geometry", "Duplicate nodes, zero-length segments, missing highway type and suspiciously long ways."],
            [Workflow, "Names and tags", "Roads without names, and places missing the tags navigation apps rely on."],
            [ShieldCheck, "Coordinates", "Invalid positions and the classic “Null Island” error at 0°, 0°."],
            [Zap, "Actionable output", "An A–F grade, issue breakdowns, a map of problems, OSM links and AI commentary."],
          ].map(([Icon, title, text]) => {
            const I = Icon as typeof Layers;
            return (
              <div key={title as string} className="rounded-2xl border border-white/10 bg-night p-6 transition hover:-translate-y-1 hover:border-emerald-400/40">
                <I size={22} className="text-emerald-300" />
                <h3 className="mt-3 font-semibold">{title as string}</h3>
                <p className="mt-1 text-sm text-slate-400">{text as string}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20 text-center">
        <h2 className="text-3xl font-bold tracking-tight">Check a city now</h2>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {cities.slice(0, 8).map((c) => (
            <button key={c.name} disabled={busy} onClick={() => { scrollTo({ top: 0, behavior: "smooth" }); check(c.name); }}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-sm hover:border-emerald-400/50 hover:bg-white/5 disabled:opacity-50"><Play size={13} /> {c.name}</button>
          ))}
        </div>
      </section>

      <footer className="border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-8 text-sm text-slate-400">
          <span className="font-semibold text-slate-200">MapMind</span>
          <span>Built by Neeraj Gupta. Map data © OpenStreetMap contributors, available under the ODbL.</span>
          <a href="/api/docs" className="ml-auto hover:text-white">API docs</a>
        </div>
      </footer>
    </div>
  );
}
