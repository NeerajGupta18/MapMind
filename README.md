<p align="center"><img src="frontend/public/favicon.svg" width="96" alt="MapMind logo" /></p>

<h1 align="center">🗺️ MapMind — Autonomous Map Data Validation Agent</h1>

<p align="center"><em>Tap a city on the globe and watch an AI agent grade its OpenStreetMap data, live.</em></p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.12" />
  <img src="https://img.shields.io/badge/LangGraph-1.x-FF6B35?style=for-the-badge" alt="LangGraph 1.x" />
  <img src="https://img.shields.io/badge/FastAPI-SSE-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI + SSE" />
  <img src="https://img.shields.io/badge/React_18-TypeScript-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 18 + TypeScript" />
  <img src="https://img.shields.io/badge/Three.js-R3F-000000?style=for-the-badge&logo=threedotjs&logoColor=white" alt="Three.js + React Three Fiber" />
  <img src="https://img.shields.io/badge/OpenStreetMap-Overpass-7EBC6F?style=for-the-badge&logo=openstreetmap&logoColor=white" alt="OpenStreetMap Overpass" />
</p>
<p align="center">
  <img src="https://img.shields.io/badge/AI-Groq_gpt--oss--120b-F55036?style=for-the-badge" alt="AI: Groq gpt-oss-120b" />
  <img src="https://img.shields.io/badge/Tests-26_pytest_+_browser-2EA44F?style=for-the-badge&logo=pytest&logoColor=white" alt="26 pytest cases + browser walk-through" />
  <img src="https://img.shields.io/badge/Deploy-Render_+_Docker-46E3B7?style=for-the-badge&logo=render&logoColor=black" alt="Deploy: Render + Docker" />
  <img src="https://img.shields.io/badge/STATUS-LIVE-brightgreen?style=for-the-badge" alt="Status: live" />
</p>

<p align="center">
  🌐 <a href="https://mapmind-mrin.onrender.com">mapmind-mrin.onrender.com</a>
</p>

---

## 📌 Overview

**MapMind** is an autonomous agent that checks the quality of OpenStreetMap data for any city in the world, with no human in the loop.

Most map validation tools are static scripts that run one check at a time. MapMind runs a **LangGraph state machine** that finds the city, fetches live road and place data, checks geometry and completeness, corrects itself when a query fails, and writes an expert analysis with an LLM. You give it a city name; it gives back an **A–F quality grade**, a breakdown of every issue, a map of what it flagged and recommendations.

The live app shows the whole run as it happens: every LangGraph node streams to the browser over Server-Sent Events.

<p align="center"><img src="docs/hero.png" width="800" alt="MapMind landing page with the 3D globe" /></p>

> The live site runs on Render's free plan, so the first visit after a quiet spell can take a minute to wake up.

---

## ✅ What's built

| # | Module | What it does | Code |
|---|---|---|---|
| 1 | 🧠 **LangGraph agent** | Six tool nodes with conditional routing and self-correction: resolve city → fetch data → validate roads → validate places → report → AI summary | `backend/agents/validation_agent.py` |
| 2 | 🗺️ **OSM tools** | Nominatim geocoding, Overpass fetch (roads and places fetched separately), road geometry and place completeness checks, A–F grading | `backend/tools/osm_tools.py` |
| 3 | ⚡ **Streaming API** | FastAPI runs the compiled graph with `graph.stream(...)` and pushes each node update over SSE, with a job store and a results cache | `backend/api/main.py` |
| 4 | 🌍 **3D globe** | Three.js / React Three Fiber globe drawn from Natural Earth land data. Tap one of 15 demo cities or type any city | `frontend/src/scene/Globe.tsx` |
| 5 | 📊 **Live run + report** | Step-by-step agent view (failed steps in red), then a report with the grade, a Leaflet map of flagged roads and places, issue breakdowns, AI analysis and OSM links | `frontend/src/components/` |
| 6 | 🛡️ **Fair use of OpenStreetMap** | 6-hour cache, 6 checks per visitor per 15 minutes, at most 2 checks at once, an identifying User-Agent, and four Overpass servers tried in turn | `backend/api/main.py` · `backend/tools/osm_tools.py` |
| 7 | 🧩 **Works without WebGL** | An error boundary swaps in a flat globe if 3D can't run on the device | `frontend/src/components/SafeBoundary.tsx` |
| 8 | 🐳 **One-container deploy** | The Dockerfile builds the React app and serves it from FastAPI; `render.yaml` deploys it on Render's free plan | `Dockerfile` · `render.yaml` |

---

## 📸 Screens

<p align="center">
  <img src="docs/report.png" width="720" alt="A city report with the grade, map and issue breakdown" />
</p>

---

## 🏗️ Architecture

```
City name (typed, or tapped on the globe)
        │
        ▼
┌──────────────────────────────────────────────────────────────┐
│         LangGraph Validation Agent                           │
│                                                              │
│  [resolve_city] ──► [fetch_data] ──► [validate_roads]        │
│       │                 │                    │               │
│  Nominatim          Overpass API       Geometry checks       │
│  geocoding          roads + POIs       missing names,        │
│  + retry logic      4 servers, retry   dup nodes, zero-len   │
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
│                                       via Groq               │
└──────────────────────────────────────────────────────────────┘
        │  graph.stream(...) — one event per node
        ▼
 FastAPI (backend/api/main.py)
  POST /api/validate              →  start a check (or return a cached one)
  GET  /api/jobs/{id}             →  job status, events and report
  GET  /api/jobs/{id}/stream      →  SSE: every node update, then the report
        │
        ▼
 React + TypeScript app (frontend/src/)
  ├── 3D globe city picker (flat fallback without WebGL)
  ├── Live agent run, step by step
  └── Report: grade, Leaflet issue map, breakdowns, AI analysis
```

---

## 🧰 Agent tool nodes

| Node | Tool function | What it does |
|------|--------------|--------------|
| `resolve_city` | `get_city_bbox()` | Nominatim geocoding → lat/lon bounding box. Retries with a simplified name on failure. |
| `fetch_data` | `fetch_osm_data()` | Overpass query for roads and POIs, output separately so roads aren't crowded out. Tries four servers, twice, and skips HTML or error answers. |
| `validate_roads` | `validate_road_geometry()` | Checks for missing names, duplicate nodes, zero-length segments, missing highway tags. |
| `validate_pois` | `check_poi_completeness()` | Checks required tags per amenity type, Null Island coords, invalid lat/lon ranges. |
| `generate_report` | `generate_report()` | Aggregates findings into an A–F grade, issue breakdown, flagged POI list and recommendations. |
| `llm_summary` | Groq (OpenAI-compatible API over HTTP) | Writes a 3-paragraph expert analysis of the findings. |

---

## 🔁 Self-correction loops

MapMind reasons about failure and retries instead of failing silently:

- **City resolution:** if Nominatim can't find `"Pune, India"`, it retries with `"Pune"`
- **Data fetch:** if Overpass fails, it tries the next of four servers, twice round, then retries the agent step with a slightly wider bounding box
- **LLM fallback:** if no API key is set or the call fails, the report still comes back with a short automatic summary

---
## 1. Quick start

### Run locally

```bash
cd backend && pip install -r requirements.txt
cd ../frontend && npm install && npm run build
cd ../backend && GROQ_API_KEY=... uvicorn api.main:app --reload
# open http://localhost:8000
```

For frontend work, also run `npm run dev` in `frontend/`; it forwards `/api` to port 8000.

### Docker

```bash
docker build -t mapmind .
docker run -p 10000:10000 -e GROQ_API_KEY=... mapmind
# open http://localhost:10000
```

### Deploy on Render

Create a Blueprint from this repository. `render.yaml` sets up one free Docker web service with a health check on `/api/health`. Add `GROQ_API_KEY` when Render asks for it.

---

## 2. Environment variables

| Variable | What it is |
|---|---|
| `GROQ_API_KEY` | Groq API key for the AI analysis. Without it, checks still run with a short automatic summary |
| `LLM_MODEL` | `openai/gpt-oss-120b` (default) |
| `RUNS_PER_VISITOR` | Checks each visitor can start per 15 minutes (default `6`) |
| `OVERPASS_URLS` | Overrides the list of Overpass servers |

---

## 3. API reference

| Endpoint | Method | What it does |
|---|---|---|
| `/api/health` | GET | Health check, whether AI is configured, checks running |
| `/api/cities` | GET | The demo cities shown on the globe |
| `/api/recent` | GET | The last 8 cached results with their grades |
| `/api/validate` | POST | Start a check: `{ "city": "Pune, India" }` → `{ "job_id": "…", "cached": false }` |
| `/api/jobs/{job_id}` | GET | Status, step events and the report once complete |
| `/api/jobs/{job_id}/stream` | GET | SSE stream of step events, then a final event with the report |

Each streamed step looks like this:

```
data: {"type": "step", "node": "fetch_data", "label": "…", "message": "…", "failed": false, "at": 1765980000.0}
data: {"type": "final", "status": "complete", "report": {...}, "error": null, "cached": false}
```

---

## 4. Tests

```bash
cd backend
pytest
```

- **20 tool tests** (`tests/test_osm_tools.py`): road geometry, POI completeness, report grading, haversine distance
- **6 API tests** (`tests/test_api.py`), with OpenStreetMap faked: every LangGraph node streams before the report, the cache, unknown cities, the per-visitor limit, bad input, and falling through to the next Overpass server
- **Browser walk-through:** `e2e/test_browser.py` against `e2e/fake_world_server.py`

The **CI** workflow runs the tests and the frontend build on every push and pull request, then builds the Docker image and checks that the container starts and answers.

---

## 🐛 Issue types detected

### Road issues

| Type | Severity | Description |
|------|----------|-------------|
| `MISSING_NAME` | Medium | Primary/secondary road without a `name` tag |
| `DUPLICATE_NODE` | High | Same node ID appears multiple times in a way |
| `ZERO_LENGTH_SEGMENT` | High | Two adjacent nodes at identical coordinates |
| `MISSING_HIGHWAY_TAG` | High | Way element with no `highway` classification |
| `SUSPICIOUSLY_LONG` | Low | Road exceeds 50 km — likely a merged/aggregated way |

### POI issues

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
| *"Production-ready code"* | Live deployment, SSE streaming, caching, rate limits, server fallback, CI with a Docker check |
| *"LLM integration"* | Groq-hosted LLM for expert analysis with graceful fallback |

---

## 🛠️ Tech stack

| Layer | Technology |
|-------|-----------|
| Agent orchestration | LangGraph 1.x (+ langchain-core messages) |
| LLM | Groq, OpenAI-compatible API over httpx (default `openai/gpt-oss-120b`) |
| Map data | OpenStreetMap via Overpass API (four servers) |
| Geocoding | Nominatim |
| Backend | FastAPI + Uvicorn, Server-Sent Events |
| Frontend | React 18 + TypeScript + Vite + Tailwind 4 |
| 3D and maps | Three.js / React Three Fiber, Natural Earth (world-atlas), Leaflet |
| Geometry math | Haversine formula (pure Python) |
| Tests | pytest · browser walk-through · GitHub Actions |
| Hosting | Docker on Render (free plan) |

---

## 📁 Project structure

```
MapMind/
├── backend/
│   ├── agents/
│   │   └── validation_agent.py   # LangGraph state graph (6 nodes) + Groq call
│   ├── tools/
│   │   └── osm_tools.py          # geocoding, Overpass fetch, checks, grading
│   ├── api/
│   │   └── main.py               # FastAPI: /api routes, SSE, cache, limits; serves the built app
│   ├── tests/
│   │   ├── test_osm_tools.py     # 20 tool tests
│   │   └── test_api.py           # 6 API tests
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── App.tsx               # main screen
│   │   ├── scene/Globe.tsx       # 3D globe
│   │   ├── components/           # AgentRun · ReportView · IssueMap · SafeBoundary
│   │   └── lib/api.ts
│   ├── package.json
│   └── vite.config.ts
├── e2e/                          # browser walk-through + fake world server
├── docs/                         # screenshots
├── Dockerfile                    # builds the app, serves it from FastAPI
├── render.yaml                   # Render Blueprint
├── start.sh · start.bat          # v1 launchers; use the quick start instead
└── README.md
```

---

## 🚦 Project status

**Live (v2.0.0)** at [mapmind-mrin.onrender.com](https://mapmind-mrin.onrender.com).

- ✅ Six-node LangGraph agent with self-correction loops and LLM fallback
- ✅ Real LangGraph streaming over SSE, with caching and fair-use limits
- ✅ React + TypeScript app with a 3D globe, live agent view and map report
- ✅ Docker image deployed on Render, CI with a container check
- ✅ 26 pytest cases and a browser walk-through

---

<p align="center">Built with ☕ and 🧠 by <a href="https://github.com/NeerajGupta18">Neeraj Sudesh Gupta</a> · B.Tech CSE (AI & DS), MIT-WPU</p>
