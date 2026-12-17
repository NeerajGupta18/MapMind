import { Bot, Download, Lightbulb, MapPin, Route } from "lucide-react";
import { gradeColor, pretty, type Report } from "../lib/api";
import { IssueMap } from "./IssueMap";

const Panel = ({ title, icon, children, className = "" }: { title: string; icon?: React.ReactNode; children: React.ReactNode; className?: string }) => (
  <section className={`rounded-2xl border border-white/10 bg-white/[0.03] p-5 ${className}`}>
    <h3 className="mb-3 flex items-center gap-2 font-semibold">{icon}{title}</h3>
    {children}
  </section>
);

function Bars({ data, color }: { data: Record<string, number>; color: string }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map(([, v]) => v));
  if (!entries.length) return <p className="text-sm text-slate-400">No issues found.</p>;
  return (
    <ul className="space-y-2">
      {entries.map(([k, v]) => (
        <li key={k} className="text-sm">
          <div className="flex justify-between"><span className="capitalize">{pretty(k)}</span><span className="tabular-nums text-slate-400">{v}</span></div>
          <div className="mt-1 h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${(v / max) * 100}%`, background: color }} /></div>
        </li>
      ))}
    </ul>
  );
}

function Health({ label, value }: { label: string; value: number }) {
  const color = value >= 75 ? "#34d399" : value >= 50 ? "#facc15" : "#f87171";
  return (
    <div>
      <div className="flex justify-between text-sm"><span className="text-slate-300">{label}</span><span className="font-semibold tabular-nums">{value}%</span></div>
      <div className="mt-1.5 h-2 rounded-full bg-white/10"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${value}%`, background: color }} /></div>
    </div>
  );
}

export function ReportView({ report, cached }: { report: Report; cached: boolean }) {
  const s = report.summary;
  const color = gradeColor(s.grade);
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: `mapmind-${report.city.replace(/\W+/g, "-").toLowerCase()}.json` }).click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="motion-safe:animate-fade-up space-y-4">
      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <section className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
          <p className="text-sm text-slate-400">Map quality grade</p>
          <div className="motion-safe:animate-pop mt-2 grid size-32 place-items-center rounded-full border-8 text-6xl font-black" style={{ borderColor: color, color }} aria-label={`Grade ${s.grade}`}>{s.grade}</div>
          <p className="mt-3 text-2xl font-bold tabular-nums">{s.overall_score}<span className="text-base text-slate-400">/100</span></p>
          <p className="mt-1 max-w-[16rem] text-xs text-slate-400">{report.display_name || report.city}</p>
          {cached && <p className="mt-2 rounded-full bg-sky-400/10 px-2.5 py-0.5 text-xs text-sky-300">From a recent check</p>}
        </section>
        <section className="space-y-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <div className="grid gap-4 sm:grid-cols-4">
            {([["Roads checked", s.total_roads_checked], ["Roads with issues", s.roads_with_issues], ["Places checked", s.total_pois_checked], ["Places with issues", s.pois_with_issues]] as const).map(([l, v]) => (
              <div key={l}><p className="text-xs text-slate-400">{l}</p><p className="text-2xl font-bold tabular-nums">{v}</p></div>
            ))}
          </div>
          <Health label="Road health" value={s.road_health_score} />
          <Health label="Place (POI) completeness" value={s.poi_health_score} />
          <button onClick={download} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-sm hover:bg-white/5"><Download size={14} /> Download report (JSON)</button>
        </section>
      </div>

      <Panel title="Where the issues are" icon={<MapPin size={18} className="text-emerald-300" />}>
        <IssueMap report={report} />
        <p className="mt-2 flex flex-wrap gap-4 text-xs text-slate-400">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-red-400" /> Place with issues</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-amber-400" /> Road with issues</span>
          <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-emerald-400" /> Area checked (about 5 × 5 km)</span>
        </p>
      </Panel>

      {report.llm_analysis && (
        <Panel title="AI analysis" icon={<Bot size={18} className="text-sky-300" />}>
          <div className="space-y-3 text-sm leading-relaxed text-slate-300">{report.llm_analysis.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>
        </Panel>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Road issues" icon={<Route size={18} className="text-amber-300" />}><Bars data={report.road_issue_breakdown} color="#fbbf24" /></Panel>
        <Panel title="Place issues" icon={<MapPin size={18} className="text-red-300" />}><Bars data={report.poi_issue_breakdown} color="#f87171" /></Panel>
      </div>

      <Panel title="Recommendations" icon={<Lightbulb size={18} className="text-emerald-300" />}>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-300">{report.recommendations.map((r) => <li key={r}>{r}</li>)}</ul>
      </Panel>

      {report.top_road_issues.length > 0 && (
        <Panel title="Roads to fix first">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-400"><tr><th className="pb-2 font-medium">Road</th><th className="pb-2 font-medium">Type</th><th className="pb-2 font-medium">Issues</th><th className="pb-2 font-medium">OSM</th></tr></thead>
              <tbody className="divide-y divide-white/5">
                {report.top_road_issues.map((r) => (
                  <tr key={r.road_id}>
                    <td className="py-2 pr-3">{r.road_name || <span className="text-slate-500">Unnamed</span>}</td>
                    <td className="py-2 pr-3 text-slate-400">{r.highway_type ?? "–"}</td>
                    <td className="py-2 pr-3">{r.issues.map((i) => pretty(i.type)).join(", ")}</td>
                    <td className="py-2"><a className="text-emerald-300 hover:underline" href={`https://www.openstreetmap.org/way/${r.road_id}`} target="_blank" rel="noreferrer">way/{r.road_id}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
