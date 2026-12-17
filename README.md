<h1 align="center">🗺️ MapMind — Autonomous Map Data Validation Agent</h1>
<p align="center"><em>A LangGraph-powered agent that fetches live OpenStreetMap data for any city, checks roads and points of interest, and returns an A–F quality grade with recommendations, no human in the loop.</em></p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.11-3776AB?style=for-the-badge&logo=python&logoColor=white" />
  <img src="https://img.shields.io/badge/LangGraph-0.1.14-FF6B35?style=for-the-badge" />
  <img src="https://img.shields.io/badge/FastAPI-0.111-009688?style=for-the-badge&logo=fastapi&logoColor=white" />
  <img src="https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black" />
  <img src="https://img.shields.io/badge/Vite-5-646CFF?style=for-the-badge&logo=vite&logoColor=white" />
  <img src="https://img.shields.io/badge/OpenStreetMap-Overpass%20API-7EBC6F?style=for-the-badge&logo=openstreetmap&logoColor=white" />
  <img src="https://img.shields.io/badge/LLM-OpenAI%20%7C%20Groq-412991?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Streaming-SSE-0EA5E9?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Tests-20%20pytest-2ea44f?style=for-the-badge&logo=pytest&logoColor=white" />
  <img src="https://img.shields.io/badge/STATUS-COMPLETE-2ea44f?style=for-the-badge" />
</p>

---

## 🚀 Live version (v2)

![MapMind landing page with 3D globe](docs/hero.png)

- **Real LangGraph streaming:** the API runs the compiled graph with `graph.stream(...)` and pushes every node update to the browser over Server-Sent Events.
- **New web app:** React + TypeScript + Tailwind, an interactive **3D globe** (Three.js / React Three Fiber, continents from Natural Earth) where you tap a city to check it, a live agent view, and a report with an A–F grade, a Leaflet map of flagged roads and places, issue breakdowns, AI analysis and OSM links.
- **Fair use of OpenStreetMap:** results are cached for 6 hours, each visitor can start 6 checks per 15 minutes, at most 2 checks run at once, requests carry an identifying User-Agent, and a mirror Overpass server is used when the main one is busy.
- **One Docker container:** the Dockerfile builds the React app and serves it from FastAPI. `render.yaml` deploys it on Render's free plan.

![Report view](docs/report.png)

**Run locally**

    cd backend && pip install -r requirements.txt
    cd ../frontend && npm install && npm run build
    cd ../backend && GROQ_API_KEY=... uvicorn api.main:app --reload    # open http://localhost:8000

Or with Docker: `docker build -t mapmind . && docker run -p 10000:10000 -e GROQ_API_KEY=... mapmind`

**Tests:** `cd backend && pytest` (20 tool tests + 5 API tests with OpenStreetMap faked) and `e2e/test_browser.py` (browser walk-through).

---

## 📌 Overview

**MapMind** is a fully autonomous agentic AI system that validates OpenStreetMap data quality for any city in the world — no human in the loop.

Most map validation tools are static scripts that run one check at a time. MapMind takes a completely different approach: it deploys a **LangGraph state machine** that autonomously fetches live OSM data, runs multi-layer geometric and completeness validation across roads and POIs, self-corrects when queries fail, generates a structured quality report, and produces an LLM-powered expert analysis — all in one pipeline triggered by a single city name.

The output is an **A–F quality grade**, a breakdown of every issue type detected, flagged POI coordinates mapped to a bounding-box preview, and actionable recommendations for map data improvement — all served through a React dashboard backed by a FastAPI + SSE streaming backend.

It combines:

- 🧠 **Agentic reasoning** — LangGraph orchestrates 6 sequential tool nodes with conditional routing and self-correction loops
- 🗺️ **Live map data** — Overpass API queries fetch real road and POI data for any city in real time
- ⚡ **Async streaming** — Server-Sent Events push step-by-step agent progress to the frontend as it happens
- 🧪 **Full test coverage** — 20 pytest unit tests across all tool functions, all passing

---

## 🏗️ Architecture

```
User Query (city name)
        │
        ▼
┌──────────────────────────────────────────────────────────────┐
│         LangGraph Validation Agent                           │
│                                                              │
│  [resolve_city] ──► [fetch_data] ──► [validate_roads]       │
│       │                 │                    │               │
│  Nominatim          Overpass API       Geometry checks       │
│  geocoding          roads + POIs       missing names,        │
│  + retry logic      + bbox clamp       dup nodes, zero-len   │
│                                              │               │
│                                       [validate_pois]        │
│                                       Required tags,         │
│                                       Null Island,           │
│                                       coord validation       │
│                                              │               │
│                                      [generate_report]       │
│                                       A–F grade,             │
│                                       issue breakdown,       │
│                                       recommendations        │
│                                              │               │
│                                       [llm_summary]          │
│                                       Expert analysis        │
│                                       via LangChain          │
└──────────────────────────────────────────────────────────────┘
        │
        ▼
 FastAPI Backend (api/main.py)
  POST /validate     →  kick off async validation job
  GET  /jobs/{id}    →  poll job status + report
  GET  /stream/{id}  →  SSE real-time step updates
        │
        ▼
 React Frontend (frontend/src/App.jsx)
  ├── Live agent step feed (SSE-powered)
  ├── Animated grade ring  (A–F with score)
  ├── Road + POI issue breakdown bars
  ├── SVG bounding-box map of flagged POIs
  └── LLM expert analysis tab
```

---

## ✅ What's built — agent tool nodes

| Node | Tool Function | What It Does |
|------|--------------|--------------|
| `resolve_city` | `get_city_bbox()` | Nominatim geocoding → lat/lon bounding box. Retries with simplified name on failure. |
| `fetch_data` | `fetch_osm_data()` | Overpass API query for roads + POIs. Clamps bbox to ~5km², retries wider on timeout. |
| `validate_roads` | `validate_road_geometry()` | Checks for missing names, duplicate nodes, zero-length segments, missing highway tags. |
| `validate_pois` | `check_poi_completeness()` | Checks required tags per amenity type, Null Island coords, invalid lat/lon ranges. |
| `generate_report` | `generate_report()` | Aggregates findings into A–F grade, issue breakdown, flagged POI list, recommendations. |
| `llm_summary` | LangChain + OpenAI/Groq | Generates a 3-paragraph expert analysis of findings in context of map data quality. |

---

## 🔁 Self-correction loops

MapMind doesn't just fail silently — it reasons about failure and retries intelligently:

- **City resolution**: If Nominatim can't find `"Pune, India"`, retries with `"Pune"` (strips country suffix)
- **Data fetch**: If Overpass API times out on a tight bbox, retries with a slightly wider bounding box
- **LLM fallback**: If no API key is configured, falls back to a structured template analysis so the pipeline never breaks

---

## 🧪 Tests

```bash
cd backend
python -m pytest tests/ -v
```

```
PASSED  TestValidateRoadGeometry::test_clean_named_road
PASSED  TestValidateRoadGeometry::test_missing_name_on_primary
PASSED  TestValidateRoadGeometry::test_footway_no_name_is_valid
PASSED  TestValidateRoadGeometry::test_duplicate_nodes
PASSED  TestValidateRoadGeometry::test_zero_length_segment
PASSED  TestValidateRoadGeometry::test_missing_highway_tag
PASSED  TestCheckPoiCompleteness::test_complete_restaurant
PASSED  TestCheckPoiCompleteness::test_restaurant_missing_cuisine
PASSED  TestCheckPoiCompleteness::test_poi_missing_name
PASSED  TestCheckPoiCompleteness::test_poi_null_island
PASSED  TestCheckPoiCompleteness::test_parking_no_name_is_ok
PASSED  TestCheckPoiCompleteness::test_invalid_coordinates
PASSED  TestGenerateReport::test_perfect_data
PASSED  TestGenerateReport::test_all_bad_data
PASSED  TestGenerateReport::test_mixed_data_grade
PASSED  TestGenerateReport::test_report_has_recommendations
PASSED  TestGenerateReport::test_empty_data
PASSED  TestHaversine::test_same_point
PASSED  TestHaversine::test_known_distance
PASSED  TestHaversine::test_equator_degree

20 passed in 0.14s
```

---

## 🛠️ Tech stack

| Layer | Technology |
|-------|-----------|
| Agent orchestration | LangGraph 0.1.x |
| LLM integration | LangChain + OpenAI / Groq (llama3-8b) |
| Map data | OpenStreetMap via Overpass API |
| Geocoding | Nominatim |
| Backend API | FastAPI 0.111 + uvicorn |
| Async streaming | Server-Sent Events (SSE) |
| Testing | pytest — 20 tests, 100% pass |
| Frontend | React 18 + Vite |
| Geometry math | Haversine formula (pure Python) |

---

## 1. Quick start

### Backend

```bash
cd backend
pip install -r requirements.txt

# Optional: add LLM API key for AI expert analysis
export OPENAI_API_KEY=sk-...
# or (free tier)
export GROQ_API_KEY=gsk_...

# Start the API server
python api/main.py
# → http://localhost:8000
```

### Frontend

```bash
cd frontend
npm install
npm run dev
# → http://localhost:5173
```

### One-click start (Windows)

```bash
start.bat
```

### One-click start (Mac/Linux)

```bash
chmod +x start.sh && ./start.sh
```

---

## 2. API reference

### `POST /validate`

Kick off a validation job for a city.

```json
// Request
{ "city": "Pune, India" }

// Response
{ "job_id": "a3f8bc12", "status": "queued", "city": "Pune, India" }
```

### `GET /jobs/{job_id}`

Poll the status and retrieve the full report once complete.

```json
{
  "job_id": "a3f8bc12",
  "status": "complete",
  "report": {
    "summary": {
      "overall_score": 74.2,
      "grade": "C",
      "road_health_score": 76.5,
      "poi_health_score": 71.9,
      "roads_with_issues": 19,
      "pois_with_issues": 14
    },
    "road_issue_breakdown": { "MISSING_NAME": 14, "DUPLICATE_NODE": 3, "ZERO_LENGTH_SEGMENT": 2 },
    "poi_issue_breakdown": { "MISSING_REQUIRED_TAG": 9, "MISSING_NAME": 5 },
    "recommendations": ["..."],
    "llm_analysis": "..."
  }
}
```

### `GET /stream/{job_id}` — SSE

Real-time agent step updates as the pipeline runs. Each event is a JSON object:

```
data: {"step": "resolve_city", "message": "Resolved to Pune, Maharashtra, India"}
data: {"step": "fetch_data", "message": "Fetched 87 roads and 63 POIs"}
data: {"step": "validate_roads", "message": "23/87 roads have issues"}
data: {"step": "final", "status": "complete", "report": {...}}
```

---

## 🐛 Issue types detected

### Road Issues

| Type | Severity | Description |
|------|----------|-------------|
| `MISSING_NAME` | Medium | Primary/secondary road without a `name` tag |
| `DUPLICATE_NODE` | High | Same node ID appears multiple times in a way |
| `ZERO_LENGTH_SEGMENT` | High | Two adjacent nodes at identical coordinates |
| `MISSING_HIGHWAY_TAG` | High | Way element with no `highway` classification |
| `SUSPICIOUSLY_LONG` | Low | Road exceeds 50 km — likely a merged/aggregated way |

### POI Issues

| Type | Severity | Description |
|------|----------|-------------|
| `MISSING_NAME` | Medium | Named place type (bank, hospital, etc.) with no `name` tag |
| `MISSING_COORDINATES` | Critical | Node with no `lat`/`lon` |
| `INVALID_COORDINATES` | Critical | `lat > 90` or `lon > 180` |
| `NULL_ISLAND` | Critical | Coordinates at exactly `(0, 0)` |
| `MISSING_REQUIRED_TAG` | Medium | Restaurant/hospital/etc. missing type-specific required tags |

---

## 💡 Why this matters for HERE Technologies

HERE's core product is map data quality at scale. MapMind directly demonstrates the skills listed in Job ID 2026-81360:

| JD Requirement | MapMind Implementation |
|---|---|
| *"Agentic AI concepts"* | LangGraph state machine with 6 tool nodes and conditional routing |
| *"Intelligent agents that analyze map data"* | Autonomous OSM validation pipeline with no human intervention |
| *"Tool calling and orchestration"* | Each validation step is a discrete, testable, independently callable tool |
| *"Production-ready code"* | Async job queue, SSE streaming, structured error handling, test coverage |
| *"LLM integration"* | LangChain + OpenAI/Groq for expert analysis with graceful fallback |

---

## 📁 Project structure

```
MapMind/
├── backend/
│   ├── agents/
│   │   └── validation_agent.py   # LangGraph state graph (6 nodes)
│   ├── tools/
│   │   └── osm_tools.py          # 5 standalone tool functions
│   ├── api/
│   │   └── main.py               # FastAPI + SSE endpoints
│   ├── tests/
│   │   └── test_osm_tools.py     # 20 pytest unit tests
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── App.jsx               # Main React dashboard
│   │   └── main.jsx
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── start.bat                     # Windows one-click launcher
├── start.sh                      # Mac/Linux one-click launcher
└── README.md
```

---

## 📍 Project status

- ✅ Six-node LangGraph agent with self-correction loops and LLM fallback
- ✅ FastAPI job queue with SSE streaming and React dashboard
- ✅ 20 pytest unit tests across the tool functions

---

<p align="center">Built with ☕ and 🧠 by <a href="https://github.com/NeerajGupta18">Neeraj Sudesh Gupta</a> · B.Tech CSE (AI & DS), MIT-WPU</p>
