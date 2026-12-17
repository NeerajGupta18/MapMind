export type City = { name: string; lat: number; lon: number };
export type Bbox = { min_lat: number; max_lat: number; min_lon: number; max_lon: number };
export type Issue = { type: string; severity?: string; description?: string };
export type Report = {
  city: string; display_name?: string | null; bbox_used: Bbox;
  summary: { total_roads_checked: number; total_pois_checked: number; roads_with_issues: number; pois_with_issues: number; road_health_score: number; poi_health_score: number; overall_score: number; grade: string };
  road_issue_breakdown: Record<string, number>; poi_issue_breakdown: Record<string, number>;
  flagged_pois: { id: number; name: string; lat: number; lon: number; issues: string[]; amenity?: string }[];
  top_road_issues: { road_id: number; road_name: string | null; highway_type: string | null; issues: Issue[]; lat?: number; lon?: number }[];
  recommendations: string[]; llm_analysis?: string;
};
export type StepEvent = { type: "step"; node: string; label: string; message: string; failed?: boolean; at: number };
export type FinalEvent = { type: "final"; status: "complete" | "error"; report: Report | null; error: string | null; cached: boolean };

async function detail(res: Response) {
  try {
    const b = await res.json();
    if (typeof b.detail === "string") return b.detail;
    if (Array.isArray(b.detail)) return String(b.detail[0]?.msg ?? "Check the city name").replace(/^Value error, /, "");
  } catch { /* fall through */ }
  return "Something went wrong. Please try again.";
}

export async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`);
  if (!res.ok) throw new Error(await detail(res));
  return res.json();
}

export async function startCheck(city: string): Promise<{ job_id: string; cached: boolean }> {
  const res = await fetch("/api/validate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ city }) });
  if (!res.ok) throw new Error(await detail(res));
  return res.json();
}

export const pretty = (s: string) => s.toLowerCase().replace(/_/g, " ");
export const gradeColor = (g: string) => ({ A: "#34d399", B: "#a3e635", C: "#facc15", D: "#fb923c", F: "#f87171" })[g] ?? "#94a3b8";
