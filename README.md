# MapMind 🗺️
**Autonomous Map Data Validation Agent** | Portfolio Project for HERE Technologies (Job ID: 2026-81360)

---

## What This Is

MapMind is an agentic AI system that validates OpenStreetMap data quality for any city in the world. It uses a **LangGraph state machine** to orchestrate a multi-step pipeline: resolving city locations, fetching live OSM data, running geometric and completeness checks on roads and POIs, generating a quality report, and producing an LLM-powered expert analysis.

This project directly targets HERE Technologies' requirement for *"agentic AI concepts"* and *"intelligent agents that analyze map data."*

---

## Architecture

```
User Query (city name)
        │
        ▼
┌─────────────────────────────────────────────────────────┐
│  LangGraph Validation Agent (agents/validation_agent.py) │
│                                                          │
│  [resolve_city] → [fetch_data] → [validate_roads]       │
│                                       ↓                  │
│                   [llm_summary] ← [generate_report]      │
│                                  ← [validate_pois]       │
└─────────────────────────────────────────────────────────┘
        │
        ▼
 FastAPI backend (api/main.py)
  POST /validate     → kicks off async job
  GET  /jobs/{id}    → poll status
  GET  /stream/{id}  → SSE real-time updates
        │
        ▼
 React frontend (frontend/src/App.jsx)
  - Live step progress feed
  - Score dashboard (grade A–F)
  - Issue breakdown charts
  - SVG map preview of flagged POIs
  - LLM expert analysis tab
```

## Agent Tool Nodes

| Node | Tool | Description |
|------|------|-------------|
| `resolve_city` | `get_city_bbox()` | Nominatim geocoding → bounding box |
| `fetch_data` | `fetch_osm_data()` | Overpass API → roads + POIs |
| `validate_roads` | `validate_road_geometry()` | Geometry anomalies, missing names |
| `validate_pois` | `check_poi_completeness()` | Required tag completeness |
| `generate_report` | `generate_report()` | Aggregate scoring + recommendations |
| `llm_summary` | LangChain LLM | Expert analysis of findings |

## Self-Correction Loops

- **City resolution**: If Nominatim fails, retries with simplified name (strips country suffix)
- **Data fetch**: If Overpass times out, retries with a slightly wider bounding box
- **LLM fallback**: If no API key is set, gracefully falls back to a template analysis

---

## Stack

| Layer | Technology |
|-------|-----------|
| Agent orchestration | LangGraph 0.1.x |
| LLM integration | LangChain + OpenAI/Groq |
| Map data | OpenStreetMap via Overpass API |
| Geocoding | Nominatim |
| Backend API | FastAPI + uvicorn |
| Async streaming | Server-Sent Events |
| Testing | pytest (20 tests, 100% pass) |
| Frontend | React 18 + Vite |

---

## Setup

### Backend

```bash
cd backend
pip install -r requirements.txt

# Optional: set LLM API key for AI analysis
export OPENAI_API_KEY=sk-...
# or
export GROQ_API_KEY=gsk_...

# Start the API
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

### Run Tests

```bash
cd backend
python -m pytest tests/ -v
# 20 tests, all passing
```

---

## API Reference

### `POST /validate`
```json
{ "city": "Pune, India" }
```
Returns:
```json
{ "job_id": "a3f8bc12", "status": "queued", "city": "Pune, India" }
```

### `GET /jobs/{job_id}`
```json
{
  "job_id": "a3f8bc12",
  "status": "complete",
  "current_step": "Done",
  "report": {
    "summary": {
      "overall_score": 74.2,
      "grade": "C",
      "road_health_score": 76.5,
      "poi_health_score": 71.9,
      "roads_with_issues": 19,
      "pois_with_issues": 14
    },
    "recommendations": [...],
    "llm_analysis": "..."
  }
}
```

### `GET /stream/{job_id}` (SSE)
Emits step-by-step events as the agent progresses.

---

## Issue Types Detected

### Road Issues
| Type | Severity | Description |
|------|----------|-------------|
| `MISSING_NAME` | Medium | Primary/secondary road without name tag |
| `DUPLICATE_NODE` | High | Node ID appears multiple times in way |
| `ZERO_LENGTH_SEGMENT` | High | Adjacent nodes at identical coordinates |
| `MISSING_HIGHWAY_TAG` | High | Way without highway classification |
| `SUSPICIOUSLY_LONG` | Low | Road > 50km (likely merged way) |

### POI Issues
| Type | Severity | Description |
|------|----------|-------------|
| `MISSING_NAME` | Medium | Named place type without name tag |
| `MISSING_COORDINATES` | Critical | Node with no lat/lon |
| `INVALID_COORDINATES` | Critical | lat > 90 or lon > 180 |
| `NULL_ISLAND` | Critical | Coordinates at (0, 0) |
| `MISSING_REQUIRED_TAG` | Medium | Hospital/restaurant/etc missing key tags |

---

## Why This Matters for HERE Technologies

HERE's core product is map data quality at scale. MapMind demonstrates:

1. **Agentic AI** — multi-step autonomous pipeline with self-correction
2. **Tool calling** — each validation step is a discrete, testable tool
3. **Map domain knowledge** — understanding of OSM schema, geometry validation, POI completeness
4. **Production patterns** — async job queuing, SSE streaming, structured error handling
5. **Test coverage** — 20 unit tests across all tool functions

---

*Built by Neeraj | B.Tech CSE (AI & DS) | MIT-WPU | Portfolio 2026*
