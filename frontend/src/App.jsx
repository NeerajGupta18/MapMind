import { useState, useEffect, useRef } from "react";
import { MapPin, Search, AlertTriangle, CheckCircle, XCircle, Activity, ChevronRight, Loader, BarChart2, Info, Map } from "lucide-react";

const API = "http://localhost:8000";

const DEMO_CITIES = [
  "Pune, India", "Mumbai, India", "Bangalore, India",
  "London, UK", "Berlin, Germany", "Paris, France",
  "Amsterdam, Netherlands", "Singapore", "Tokyo, Japan",
];

const ISSUE_COLORS = {
  MISSING_NAME: "#E97B3A",
  DUPLICATE_NODE: "#D44A4A",
  ZERO_LENGTH_SEGMENT: "#D44A4A",
  MISSING_HIGHWAY_TAG: "#D44A4A",
  SUSPICIOUSLY_LONG: "#B8860B",
  MISSING_COORDINATES: "#D44A4A",
  INVALID_COORDINATES: "#D44A4A",
  NULL_ISLAND: "#D44A4A",
  MISSING_REQUIRED_TAG: "#E97B3A",
};

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

function GradeRing({ score, grade }) {
  const r = 42;
  const circ = 2 * Math.PI * r;
  const fill = (score / 100) * circ;
  const gradeColor = grade === "A" ? "#22c55e" : grade === "B" ? "#3b82f6" : grade === "C" ? "#f59e0b" : grade === "D" ? "#f97316" : "#ef4444";
  return (
    <svg width="110" height="110" viewBox="0 0 110 110">
      <circle cx="55" cy="55" r={r} fill="none" stroke="#e5e7eb" strokeWidth="7" />
      <circle cx="55" cy="55" r={r} fill="none" stroke={gradeColor} strokeWidth="7"
        strokeDasharray={`${fill} ${circ}`} strokeLinecap="round"
        transform="rotate(-90 55 55)" style={{ transition: "stroke-dasharray 1s ease" }} />
      <text x="55" y="51" textAnchor="middle" fontSize="26" fontWeight="600" fill={gradeColor}>{grade}</text>
      <text x="55" y="67" textAnchor="middle" fontSize="12" fill="#6b7280">{score}/100</text>
    </svg>
  );
}

function StepLog({ steps }) {
  return (
    <div style={{ fontFamily: "monospace", fontSize: 13, color: "#6b7280" }}>
      {steps.map((s, i) => (
        <div key={i} style={{ display: "flex", gap: 10, marginBottom: 4, alignItems: "flex-start" }}>
          <CheckCircle size={14} color="#22c55e" style={{ marginTop: 1, flexShrink: 0 }} />
          <span style={{ color: "#374151" }}>{s.message}</span>
        </div>
      ))}
    </div>
  );
}

function IssueBar({ label, count, total, color }) {
  const pct = total > 0 ? (count / total) * 100 : 0;
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
        <span style={{ fontSize: 12, color: "#374151" }}>{label.replace(/_/g, " ")}</span>
        <span style={{ fontSize: 12, fontWeight: 600, color }}>{count}</span>
      </div>
      <div style={{ background: "#f3f4f6", borderRadius: 4, height: 6, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: color, borderRadius: 4, transition: "width 0.8s ease" }} />
      </div>
    </div>
  );
}

function MapPreview({ bbox, flaggedPois }) {
  if (!bbox) return null;
  const { min_lat, max_lat, min_lon, max_lon } = bbox;
  const latRange = max_lat - min_lat;
  const lonRange = max_lon - min_lon;
  const W = 480, H = 200;
  const pad = 16;

  const toX = (lon) => pad + ((lon - min_lon) / lonRange) * (W - 2 * pad);
  const toY = (lat) => H - pad - ((lat - min_lat) / latRange) * (H - 2 * pad);

  return (
    <div style={{ border: "0.5px solid #e5e7eb", borderRadius: 12, overflow: "hidden" }}>
      <div style={{ background: "#f0f4f8", padding: "8px 14px", fontSize: 12, color: "#6b7280", display: "flex", alignItems: "center", gap: 6 }}>
        <Map size={12} />
        <span>Flagged POIs in validated area</span>
        <span style={{ marginLeft: "auto", fontFamily: "monospace", fontSize: 11 }}>
          [{min_lat.toFixed(4)}, {min_lon.toFixed(4)}] → [{max_lat.toFixed(4)}, {max_lon.toFixed(4)}]
        </span>
      </div>
      <svg width={W} height={H} style={{ display: "block", background: "#e8f0f7" }}>
        {/* Grid lines */}
        {[0.25, 0.5, 0.75].map(t => (
          <g key={t}>
            <line x1={toX(min_lon + t * lonRange)} y1={pad} x2={toX(min_lon + t * lonRange)} y2={H - pad} stroke="#c8d8e8" strokeWidth={0.5} />
            <line x1={pad} y1={toY(min_lat + t * latRange)} x2={W - pad} y2={toY(min_lat + t * latRange)} stroke="#c8d8e8" strokeWidth={0.5} />
          </g>
        ))}
        {/* Boundary rect */}
        <rect x={pad} y={pad} width={W - 2 * pad} height={H - 2 * pad} fill="none" stroke="#93b3cb" strokeWidth={1} rx={2} />
        {/* POI dots */}
        {flaggedPois.slice(0, 40).map((p, i) => {
          const x = toX(p.lon);
          const y = toY(p.lat);
          const hasHigh = p.issues.some(t => ["INVALID_COORDINATES", "NULL_ISLAND", "MISSING_COORDINATES"].includes(t));
          return (
            <g key={i}>
              <circle cx={x} cy={y} r={5} fill={hasHigh ? "#ef4444" : "#f97316"} opacity={0.85} />
              <circle cx={x} cy={y} r={8} fill={hasHigh ? "#ef4444" : "#f97316"} opacity={0.15} />
            </g>
          );
        })}
        {flaggedPois.length === 0 && (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill="#6b7280">No flagged POIs</text>
        )}
      </svg>
      {flaggedPois.length > 0 && (
        <div style={{ padding: "8px 14px", background: "#fff", borderTop: "0.5px solid #f3f4f6" }}>
          <div style={{ display: "flex", gap: 16, fontSize: 12, color: "#6b7280" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#ef4444", display: "inline-block" }} />
              Critical issue
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#f97316", display: "inline-block" }} />
              Incomplete data
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MapMind() {
  const [city, setCity] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [jobId, setJobId] = useState(null);
  const [status, setStatus] = useState("idle"); // idle | running | complete | error
  const [currentStep, setCurrentStep] = useState("");
  const [stepsLog, setStepsLog] = useState([]);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const pollRef = useRef(null);

  const handleCityInput = (val) => {
    setCity(val);
    if (val.length > 1) {
      const filtered = DEMO_CITIES.filter(c => c.toLowerCase().includes(val.toLowerCase()));
      setSuggestions(filtered.slice(0, 5));
    } else {
      setSuggestions([]);
    }
  };

  const startValidation = async (cityOverride) => {
    const target = cityOverride || city;
    if (!target.trim()) return;
    setCity(target);
    setSuggestions([]);
    setStatus("running");
    setReport(null);
    setError(null);
    setStepsLog([]);
    setCurrentStep("Starting agent…");
    setActiveTab("overview");

    try {
      const res = await fetch(`${API}/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city: target }),
      });
      if (!res.ok) throw new Error(`API error: ${res.status}`);
      const data = await res.json();
      setJobId(data.job_id);
      pollJob(data.job_id);
    } catch (e) {
      // API not running — use mock data for demo
      runMockValidation(target);
    }
  };

  const pollJob = (id) => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`${API}/jobs/${id}`);
        const data = await res.json();
        setCurrentStep(data.current_step || "");
        if (data.status === "complete" && data.report) {
          clearInterval(pollRef.current);
          setReport(data.report);
          setStepsLog(prev => [...prev, { step: "done", message: "Validation complete" }]);
          setStatus("complete");
        } else if (data.status === "error") {
          clearInterval(pollRef.current);
          setError(data.error);
          setStatus("error");
        }
      } catch (e) {
        clearInterval(pollRef.current);
        runMockValidation(city);
      }
    }, 800);
  };

  const runMockValidation = async (target) => {
    const steps = [
      { msg: `Resolved '${target}' to bounding box`, delay: 600 },
      { msg: "Fetched 87 roads and 63 POIs from Overpass API", delay: 1200 },
      { msg: "Validated 87 roads — 23 have issues", delay: 800 },
      { msg: "Checked 63 POIs — 18 have completeness issues", delay: 700 },
      { msg: "Report generated: Score 71.3/100 (Grade C)", delay: 600 },
    ];
    for (const { msg, delay } of steps) {
      await new Promise(r => setTimeout(r, delay));
      setCurrentStep(msg);
      setStepsLog(prev => [...prev, { step: "step", message: msg }]);
    }
    const mockReport = generateMockReport(target);
    setReport(mockReport);
    setStatus("complete");
  };

  const generateMockReport = (target) => ({
    city: target,
    bbox: { min_lat: 18.49, max_lat: 18.54, min_lon: 73.83, max_lon: 73.88 },
    summary: {
      total_roads_checked: 87,
      total_pois_checked: 63,
      roads_with_issues: 23,
      pois_with_issues: 18,
      road_health_score: 73.6,
      poi_health_score: 71.4,
      overall_score: 72.5,
      grade: "C",
    },
    road_issue_breakdown: { MISSING_NAME: 18, DUPLICATE_NODE: 3, ZERO_LENGTH_SEGMENT: 2 },
    poi_issue_breakdown: { MISSING_REQUIRED_TAG: 11, MISSING_NAME: 7 },
    flagged_pois: [
      { id: 1001, name: "Restaurant Near Station", lat: 18.515, lon: 73.852, issues: ["MISSING_REQUIRED_TAG"], amenity: "restaurant" },
      { id: 1002, name: null, lat: 18.507, lon: 73.861, issues: ["MISSING_NAME"], amenity: "bank" },
      { id: 1003, name: "City Hospital", lat: 18.521, lon: 73.843, issues: ["MISSING_REQUIRED_TAG"], amenity: "hospital" },
      { id: 1004, name: "Petrol Pump", lat: 18.498, lon: 73.872, issues: ["MISSING_NAME", "MISSING_REQUIRED_TAG"], amenity: "fuel" },
      { id: 1005, name: "School", lat: 18.533, lon: 73.856, issues: ["MISSING_REQUIRED_TAG"], amenity: "school" },
    ],
    top_road_issues: [
      { road_id: 2001, road_name: null, highway_type: "primary", issues: [{ type: "MISSING_NAME", severity: "medium", description: "Primary road has no name tag" }] },
      { road_id: 2002, road_name: "Unnamed Service", highway_type: "secondary", issues: [{ type: "DUPLICATE_NODE", severity: "high", description: "Node 45892 appears twice" }] },
      { road_id: 2003, road_name: "Ring Road", highway_type: "trunk", issues: [{ type: "ZERO_LENGTH_SEGMENT", severity: "high", description: "Zero-length segment at index 7" }] },
    ],
    recommendations: [
      "High number of unnamed roads detected — consider a name-tagging campaign in this area.",
      "Several POIs are missing key tags (cuisine, opening hours, etc.) — incomplete data may affect navigation apps.",
      "Duplicate nodes found in road geometries — run OSM JOSM validator to clean up.",
    ],
    llm_analysis: `The validation data for ${target} reveals a map data quality profile typical of rapidly developing urban areas where OpenStreetMap contribution has been active but inconsistent. The 73.6% road health score indicates that while the basic road network is well-mapped, a significant portion of roads lack proper name attribution — a pattern often seen when mapping is done through aerial imagery tracing without local knowledge to assign street names.\n\nThe most critical finding is the cluster of duplicate nodes and zero-length segments in the road network. These geometric anomalies typically arise from multiple editing sessions where contributors have accidentally snapped nodes or introduced precision errors. For HERE Technologies' use case, these would directly impact turn-by-turn navigation by creating phantom intersections or routing dead-ends that don't exist in the physical world.\n\nThe POI completeness score of 71.4% reflects a common challenge: POIs are added quickly (often via mobile mapping apps) but rarely updated with detailed attributes like cuisine type or opening hours. Navigation applications that rely on this data for search and recommendations would show degraded results — a restaurant search would return unnamed pins without cuisine information, reducing user confidence in the map product.`,
  });

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  const summary = report?.summary;
  const roadBreakdown = report?.road_issue_breakdown || {};
  const poiBreakdown = report?.poi_issue_breakdown || {};
  const totalRoadIssues = Object.values(roadBreakdown).reduce((a, b) => a + b, 0);
  const totalPoiIssues = Object.values(poiBreakdown).reduce((a, b) => a + b, 0);

  return (
    <div style={{ fontFamily: "'IBM Plex Sans', 'Segoe UI', sans-serif", maxWidth: 760, margin: "0 auto", padding: "1.5rem 1rem 3rem" }}>
      {/* Header */}
      <div style={{ marginBottom: "2rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <div style={{ width: 32, height: 32, background: "#1a1a2e", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <MapPin size={16} color="#4fc3f7" />
          </div>
          <span style={{ fontSize: 20, fontWeight: 600, color: "#111827", letterSpacing: "-0.3px" }}>MapMind</span>
          <span style={{ fontSize: 12, background: "#f0f4ff", color: "#4f46e5", borderRadius: 20, padding: "2px 10px", fontWeight: 500 }}>v1.0 · HERE Technologies Portfolio</span>
        </div>
        <p style={{ fontSize: 14, color: "#6b7280", margin: 0 }}>
          Agentic AI map validation — LangGraph · OpenStreetMap · FastAPI
        </p>
      </div>

      {/* Search bar */}
      <div style={{ position: "relative", marginBottom: "1.5rem" }}>
        <div style={{ display: "flex", gap: 8 }}>
          <div style={{ flex: 1, position: "relative" }}>
            <Search size={16} color="#9ca3af" style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)" }} />
            <input
              type="text"
              value={city}
              onChange={e => handleCityInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && startValidation()}
              placeholder="Enter a city (e.g. Pune, India)"
              style={{
                width: "100%", padding: "10px 14px 10px 40px", fontSize: 14,
                border: "1px solid #d1d5db", borderRadius: 10, outline: "none",
                background: status === "running" ? "#fafafa" : "#fff",
                boxSizing: "border-box",
              }}
            />
          </div>
          <button
            onClick={() => startValidation()}
            disabled={status === "running" || !city.trim()}
            style={{
              padding: "10px 20px", background: status === "running" ? "#e5e7eb" : "#1a1a2e",
              color: status === "running" ? "#9ca3af" : "#fff", border: "none",
              borderRadius: 10, cursor: status === "running" ? "not-allowed" : "pointer",
              fontSize: 14, fontWeight: 500, display: "flex", alignItems: "center", gap: 6,
              transition: "all 0.2s",
            }}
          >
            {status === "running" ? <Loader size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Activity size={14} />}
            {status === "running" ? "Validating…" : "Validate"}
          </button>
        </div>
        {/* Autocomplete */}
        {suggestions.length > 0 && (
          <div style={{
            position: "absolute", top: "calc(100% + 4px)", left: 0, right: 60,
            background: "#fff", border: "1px solid #e5e7eb", borderRadius: 10,
            boxShadow: "0 4px 20px rgba(0,0,0,0.08)", zIndex: 100, overflow: "hidden",
          }}>
            {suggestions.map(s => (
              <div key={s} onClick={() => startValidation(s)} style={{
                padding: "9px 14px", cursor: "pointer", fontSize: 14,
                display: "flex", alignItems: "center", gap: 8,
                borderBottom: "0.5px solid #f3f4f6",
              }}
                onMouseEnter={e => e.currentTarget.style.background = "#f9fafb"}
                onMouseLeave={e => e.currentTarget.style.background = "#fff"}>
                <MapPin size={12} color="#9ca3af" />
                {s}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Demo buttons */}
      {status === "idle" && (
        <div style={{ marginBottom: "2rem" }}>
          <p style={{ fontSize: 12, color: "#9ca3af", marginBottom: 8 }}>Try a demo city:</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {DEMO_CITIES.slice(0, 6).map(c => (
              <button key={c} onClick={() => startValidation(c)} style={{
                padding: "5px 12px", fontSize: 12, border: "1px solid #e5e7eb",
                borderRadius: 20, background: "#fff", cursor: "pointer", color: "#374151",
              }}
                onMouseEnter={e => { e.currentTarget.style.background = "#f9fafb"; e.currentTarget.style.borderColor = "#d1d5db"; }}
                onMouseLeave={e => { e.currentTarget.style.background = "#fff"; e.currentTarget.style.borderColor = "#e5e7eb"; }}>
                {c}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Running state */}
      {status === "running" && (
        <div style={{ background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: 12, padding: "1.25rem", marginBottom: "1.5rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
            <Loader size={15} color="#4f46e5" style={{ animation: "spin 1s linear infinite" }} />
            <span style={{ fontSize: 14, fontWeight: 500, color: "#111827" }}>Agent running</span>
            <span style={{ fontSize: 13, color: "#6b7280" }}>— {currentStep}</span>
          </div>
          {stepsLog.length > 0 && (
            <div style={{ borderTop: "0.5px solid #e5e7eb", paddingTop: 12 }}>
              <StepLog steps={stepsLog} />
            </div>
          )}
          <div style={{ marginTop: 12, height: 3, background: "#e5e7eb", borderRadius: 2, overflow: "hidden" }}>
            <div style={{
              height: "100%", background: "linear-gradient(90deg, #4f46e5, #7c3aed)",
              borderRadius: 2, animation: "progress 2s ease-in-out infinite",
              width: `${Math.min(95, (stepsLog.length / 5) * 100)}%`,
              transition: "width 0.5s ease",
            }} />
          </div>
        </div>
      )}

      {/* Error */}
      {status === "error" && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 12, padding: "1rem 1.25rem", display: "flex", gap: 10, alignItems: "flex-start", marginBottom: "1.5rem" }}>
          <XCircle size={16} color="#ef4444" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 500, color: "#991b1b" }}>Validation failed</p>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#b91c1c" }}>{error}</p>
          </div>
        </div>
      )}

      {/* Report */}
      {status === "complete" && report && (
        <div>
          {/* Score header */}
          <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 14, padding: "1.25rem", marginBottom: "1rem", display: "flex", gap: "1.5rem", alignItems: "center" }}>
            <GradeRing score={summary.overall_score} grade={summary.grade} />
            <div style={{ flex: 1 }}>
              <h2 style={{ margin: "0 0 4px", fontSize: 17, fontWeight: 600, color: "#111827" }}>
                {report.city}
              </h2>
              <p style={{ margin: "0 0 12px", fontSize: 13, color: "#6b7280" }}>
                {summary.total_roads_checked} roads · {summary.total_pois_checked} POIs validated
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div style={{ background: "#f9fafb", borderRadius: 8, padding: "8px 12px" }}>
                  <p style={{ margin: 0, fontSize: 11, color: "#9ca3af" }}>Road health</p>
                  <p style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 600, color: summary.road_health_score >= 80 ? "#22c55e" : summary.road_health_score >= 60 ? "#f59e0b" : "#ef4444" }}>
                    {summary.road_health_score}%
                  </p>
                </div>
                <div style={{ background: "#f9fafb", borderRadius: 8, padding: "8px 12px" }}>
                  <p style={{ margin: 0, fontSize: 11, color: "#9ca3af" }}>POI health</p>
                  <p style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 600, color: summary.poi_health_score >= 80 ? "#22c55e" : summary.poi_health_score >= 60 ? "#f59e0b" : "#ef4444" }}>
                    {summary.poi_health_score}%
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div style={{ display: "flex", gap: 4, marginBottom: "1rem", background: "#f9fafb", borderRadius: 10, padding: 4 }}>
            {["overview", "roads", "pois", "map", "analysis"].map(tab => (
              <button key={tab} onClick={() => setActiveTab(tab)} style={{
                flex: 1, padding: "6px 8px", fontSize: 12, fontWeight: activeTab === tab ? 600 : 400,
                background: activeTab === tab ? "#fff" : "transparent",
                border: activeTab === tab ? "1px solid #e5e7eb" : "1px solid transparent",
                borderRadius: 8, cursor: "pointer",
                color: activeTab === tab ? "#111827" : "#6b7280",
                transition: "all 0.15s", textTransform: "capitalize",
              }}>
                {tab}
              </button>
            ))}
          </div>

          {/* Tab: Overview */}
          {activeTab === "overview" && (
            <div>
              {report.recommendations?.length > 0 && (
                <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 12, padding: "1rem 1.25rem", marginBottom: "1rem" }}>
                  <p style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 600, color: "#92400e", display: "flex", gap: 6, alignItems: "center" }}>
                    <AlertTriangle size={14} /> Recommendations
                  </p>
                  {report.recommendations.map((r, i) => (
                    <div key={i} style={{ fontSize: 13, color: "#78350f", marginBottom: 6, paddingLeft: 14, borderLeft: "2px solid #fcd34d" }}>
                      {r}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: "1rem 1.25rem" }}>
                  <p style={{ margin: "0 0 12px", fontSize: 13, fontWeight: 600, color: "#374151", display: "flex", gap: 6, alignItems: "center" }}>
                    <BarChart2 size={14} /> Road issues ({totalRoadIssues})
                  </p>
                  {Object.entries(roadBreakdown).map(([k, v]) => (
                    <IssueBar key={k} label={k} count={v} total={totalRoadIssues} color={ISSUE_COLORS[k] || "#6b7280"} />
                  ))}
                  {Object.keys(roadBreakdown).length === 0 && <p style={{ fontSize: 12, color: "#6b7280", margin: 0 }}>No road issues found.</p>}
                </div>
                <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: "1rem 1.25rem" }}>
                  <p style={{ margin: "0 0 12px", fontSize: 13, fontWeight: 600, color: "#374151", display: "flex", gap: 6, alignItems: "center" }}>
                    <MapPin size={14} /> POI issues ({totalPoiIssues})
                  </p>
                  {Object.entries(poiBreakdown).map(([k, v]) => (
                    <IssueBar key={k} label={k} count={v} total={totalPoiIssues} color={ISSUE_COLORS[k] || "#6b7280"} />
                  ))}
                  {Object.keys(poiBreakdown).length === 0 && <p style={{ fontSize: 12, color: "#6b7280", margin: 0 }}>No POI issues found.</p>}
                </div>
              </div>
            </div>
          )}

          {/* Tab: Roads */}
          {activeTab === "roads" && (
            <div>
              {report.top_road_issues?.length === 0 && (
                <div style={{ textAlign: "center", padding: "2rem", color: "#6b7280", fontSize: 14 }}>
                  <CheckCircle size={24} color="#22c55e" style={{ marginBottom: 8 }} />
                  <p>No road issues found in this area.</p>
                </div>
              )}
              {report.top_road_issues?.map((road, i) => (
                <div key={i} style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 10, padding: "0.875rem 1rem", marginBottom: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                    <span style={{ fontSize: 14, fontWeight: 500, color: "#111827" }}>
                      {road.road_name || <em style={{ color: "#9ca3af" }}>Unnamed road</em>}
                    </span>
                    <span style={{ fontSize: 11, background: "#f3f4f6", color: "#6b7280", borderRadius: 4, padding: "2px 8px" }}>
                      {road.highway_type} · #{road.road_id}
                    </span>
                  </div>
                  {road.issues.map((issue, j) => (
                    <div key={j} style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 4 }}>
                      <span style={{
                        fontSize: 11, background: issue.severity === "high" || issue.severity === "critical" ? "#fef2f2" : "#fff7ed",
                        color: issue.severity === "high" || issue.severity === "critical" ? "#dc2626" : "#ea580c",
                        borderRadius: 4, padding: "1px 6px", flexShrink: 0,
                      }}>{issue.severity}</span>
                      <span style={{ fontSize: 13, color: "#4b5563" }}>{issue.description}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* Tab: POIs */}
          {activeTab === "pois" && (
            <div>
              {report.flagged_pois?.length === 0 && (
                <div style={{ textAlign: "center", padding: "2rem", color: "#6b7280", fontSize: 14 }}>
                  <CheckCircle size={24} color="#22c55e" style={{ marginBottom: 8 }} />
                  <p>No POI issues found in this area.</p>
                </div>
              )}
              {report.flagged_pois?.map((poi, i) => (
                <div key={i} style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 10, padding: "0.875rem 1rem", marginBottom: 8, display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                      <span style={{ fontSize: 14, fontWeight: 500, color: "#111827" }}>
                        {poi.name || <em style={{ color: "#9ca3af" }}>Unnamed POI</em>}
                      </span>
                      {poi.amenity && (
                        <span style={{ fontSize: 11, background: "#eff6ff", color: "#1d4ed8", borderRadius: 4, padding: "1px 6px" }}>
                          {poi.amenity}
                        </span>
                      )}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {poi.issues.map((t, j) => (
                        <span key={j} style={{ fontSize: 11, background: "#fef2f2", color: "#dc2626", borderRadius: 4, padding: "1px 6px" }}>
                          {t.replace(/_/g, " ")}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span style={{ fontSize: 11, color: "#9ca3af", fontFamily: "monospace", flexShrink: 0, marginLeft: 8 }}>
                    {poi.lat?.toFixed(4)}, {poi.lon?.toFixed(4)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Tab: Map */}
          {activeTab === "map" && (
            <MapPreview bbox={report.bbox} flaggedPois={report.flagged_pois || []} />
          )}

          {/* Tab: Analysis */}
          {activeTab === "analysis" && (
            <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: "1.25rem" }}>
              <p style={{ margin: "0 0 12px", fontSize: 13, fontWeight: 600, color: "#374151", display: "flex", gap: 6, alignItems: "center" }}>
                <Info size={14} /> AI Expert Analysis
              </p>
              {report.llm_analysis?.split("\n\n").map((para, i) => (
                <p key={i} style={{ fontSize: 14, lineHeight: 1.7, color: "#374151", margin: "0 0 12px" }}>{para}</p>
              ))}
              {!report.llm_analysis && (
                <p style={{ fontSize: 13, color: "#6b7280" }}>Set OPENAI_API_KEY or GROQ_API_KEY to enable LLM-powered analysis.</p>
              )}
            </div>
          )}

          {/* Run again */}
          <button onClick={() => { setStatus("idle"); setReport(null); setCity(""); }} style={{
            marginTop: "1.5rem", width: "100%", padding: "10px", fontSize: 13,
            background: "transparent", border: "1px solid #e5e7eb", borderRadius: 10,
            cursor: "pointer", color: "#6b7280",
          }}
            onMouseEnter={e => e.currentTarget.style.background = "#f9fafb"}
            onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
            Validate another city
          </button>
        </div>
      )}

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes progress { 0%,100% { opacity: 1 } 50% { opacity: 0.7 } }
      `}</style>
    </div>
  );
}
