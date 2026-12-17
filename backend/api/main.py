"""
MapMind API: runs the LangGraph validation agent and streams each node's progress over SSE.
Single process by design (Render, one container): jobs, cache and limits live in memory.
"""
import asyncio
import json
import os
import re
import sys
import threading
import time
import uuid
from collections import deque
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, field_validator

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from agents.validation_agent import build_validation_graph  # noqa: E402
from langchain_core.messages import HumanMessage  # noqa: E402

CACHE_SECONDS = 6 * 3600
JOB_SECONDS = 30 * 60
RUNS_PER_VISITOR = int(os.environ.get("RUNS_PER_VISITOR", "6"))  # per 15 minutes
MAX_PARALLEL = 2  # protects the shared OpenStreetMap servers

app = FastAPI(title="MapMind API", version="2.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)
graph = build_validation_graph()
lock = threading.Lock()
slots = threading.Semaphore(MAX_PARALLEL)
jobs: dict[str, dict] = {}
cache: dict[str, dict] = {}
visits: dict[str, deque] = {}

NODE_LABELS = {
    "resolve_city": "Resolving the city",
    "fetch_data": "Fetching roads and places from OpenStreetMap",
    "validate_roads": "Checking road geometry",
    "validate_pois": "Checking places (POIs)",
    "generate_report": "Scoring and writing the report",
    "llm_summary": "Writing the AI analysis",
}

DEMO_CITIES = [
    ("Pune, India", 18.52, 73.86), ("Mumbai, India", 19.08, 72.88), ("Bengaluru, India", 12.97, 77.59),
    ("New Delhi, India", 28.61, 77.21), ("London, UK", 51.51, -0.13), ("Berlin, Germany", 52.52, 13.40),
    ("Paris, France", 48.86, 2.35), ("New York, USA", 40.71, -74.01), ("San Francisco, USA", 37.77, -122.42),
    ("Tokyo, Japan", 35.68, 139.69), ("Singapore", 1.35, 103.82), ("Sydney, Australia", -33.87, 151.21),
    ("Nairobi, Kenya", -1.29, 36.82), ("São Paulo, Brazil", -23.55, -46.63), ("Dubai, UAE", 25.20, 55.27),
]


class ValidateIn(BaseModel):
    city: str

    @field_validator("city")
    @classmethod
    def clean(cls, v: str) -> str:
        v = " ".join(v.split())
        if not re.fullmatch(r"[\w\s,.'()\-]{2,80}", v):
            raise ValueError("Enter a city name (2 to 80 letters)")
        return v


def _key(city: str) -> str:
    return city.lower().strip()


def _visitor(request: Request) -> str:
    # The last address is the one added by the hosting proxy; earlier ones can be set by the visitor.
    fwd = request.headers.get("x-forwarded-for")
    return (fwd.split(",")[-1] if fwd else (request.client.host if request.client else "?")).strip()


def _cleanup(now: float) -> None:
    for jid in [j for j, v in jobs.items() if now - v["created"] > JOB_SECONDS]:
        jobs.pop(jid, None)
    for k in [k for k, v in cache.items() if now - v["at"] > CACHE_SECONDS]:
        cache.pop(k, None)


def _enrich(report: dict, osm: dict | None, display_name: str | None) -> dict:
    """Adds what the map view needs: the area actually checked and where flagged roads are."""
    roads = {r.get("id"): r for r in (osm or {}).get("roads", [])}
    for issue in report.get("top_road_issues", []):
        geom = roads.get(issue["road_id"], {}).get("geometry") or []
        if geom:
            mid = geom[len(geom) // 2]
            issue["lat"], issue["lon"] = mid.get("lat"), mid.get("lon")
    report["bbox_used"] = (osm or {}).get("bbox_used", report.get("bbox"))
    report["display_name"] = display_name
    report["generated_at"] = time.time()
    return report


def _run(job_id: str, city: str) -> None:
    job = jobs[job_id]
    with slots:  # waits here while two other checks are running
        job["status"] = "running"
        state = {
            "city": city, "messages": [HumanMessage(content=f"Validate map data for {city}")], "bbox": None, "osm_data": None,
            "road_validations": [], "poi_validations": [], "report": None, "status": "running",
            "current_step": "start", "error": None, "retry_count": 0,
        }
        osm, display = None, None
        try:
            for update in graph.stream(state, stream_mode="updates"):
                node, delta = next(iter(update.items()))
                if delta.get("osm_data"):
                    osm = delta["osm_data"]
                msgs = delta.get("messages") or []
                text = msgs[-1].content if msgs else ""
                if node == "resolve_city" and "(" in text:
                    display = text.rsplit("(", 1)[-1].rstrip(").")
                if node == "llm_summary":
                    text = "AI analysis written" if "unavailable" not in text else "AI analysis skipped (no AI key configured)"
                failed = delta.get("status") == "error" or text.lower().startswith(("osm fetch failed", "could not", "failed"))
                job["events"].append({"type": "step", "node": node, "label": NODE_LABELS.get(node, node), "message": text, "failed": failed, "at": time.time()})
                state = {**state, **{k: v for k, v in delta.items() if k != "messages"}}
            if state.get("status") == "error" or not state.get("report"):
                raise RuntimeError(state.get("error") or "The agent stopped early")
            report = _enrich(state["report"], osm, display)
            job.update(status="complete", report=report)
            with lock:
                cache[_key(city)] = {"at": time.time(), "report": report, "events": list(job["events"])}
        except Exception as exc:  # noqa: BLE001
            msg = str(exc)
            if "resolve city" in msg:
                msg = f"Couldn't find “{city}”. Try adding the country, e.g. “Pune, India”."
            elif "OSM" in msg or "Overpass" in msg or "fetch" in msg:
                msg = "OpenStreetMap's servers are busy right now. Please try again in a minute."
            job.update(status="error", error=msg)


@app.get("/api/health")
def health():
    return {"status": "ok", "ai_configured": bool(os.environ.get("GROQ_API_KEY")), "running": sum(j["status"] == "running" for j in jobs.values())}


@app.get("/api/cities")
def cities():
    return [{"name": n, "lat": lat, "lon": lon} for n, lat, lon in DEMO_CITIES]


@app.get("/api/recent")
def recent():
    items = sorted(cache.values(), key=lambda c: c["at"], reverse=True)[:8]
    return [{"city": c["report"]["city"], "grade": c["report"]["summary"]["grade"], "score": c["report"]["summary"]["overall_score"]} for c in items]


@app.post("/api/validate")
def validate(body: ValidateIn, request: Request):
    now = time.time()
    with lock:
        _cleanup(now)
        job_id = uuid.uuid4().hex[:12]
        hit = cache.get(_key(body.city))
        if hit:
            jobs[job_id] = {"city": body.city, "status": "complete", "events": list(hit["events"]), "report": hit["report"], "error": None, "created": now, "cached": True}
            return {"job_id": job_id, "cached": True}
        q = visits.setdefault(_visitor(request), deque())
        while q and now - q[0] > 900:
            q.popleft()
        if len(q) >= RUNS_PER_VISITOR:
            raise HTTPException(429, "You've run several checks in a short time. Please wait a few minutes, or pick a city that was already checked.")
        q.append(now)
        if len(jobs) > 300:
            raise HTTPException(503, "MapMind is busy right now. Please try again shortly.")
        jobs[job_id] = {"city": body.city, "status": "queued", "events": [], "report": None, "error": None, "created": now, "cached": False}
    threading.Thread(target=_run, args=(job_id, body.city), daemon=True).start()
    return {"job_id": job_id, "cached": False}


@app.get("/api/jobs/{job_id}")
def job(job_id: str):
    j = jobs.get(job_id)
    if not j:
        raise HTTPException(404, "This check has expired. Please run it again.")
    return {k: j[k] for k in ("city", "status", "events", "report", "error", "cached")}


@app.get("/api/jobs/{job_id}/stream")
async def stream(job_id: str):
    if job_id not in jobs:
        raise HTTPException(404, "This check has expired. Please run it again.")

    async def events():
        sent, last_beat = 0, 0.0
        while True:
            j = jobs.get(job_id)
            if not j:
                break
            while sent < len(j["events"]):
                yield f"data: {json.dumps(j['events'][sent])}\n\n"
                sent += 1
            if j["status"] in ("complete", "error"):
                yield f"data: {json.dumps({'type': 'final', 'status': j['status'], 'report': j['report'], 'error': j['error'], 'cached': j['cached']})}\n\n"
                break
            if time.time() - last_beat > 5:  # keeps proxies from closing a quiet connection
                yield f"data: {json.dumps({'type': 'status', 'status': j['status']})}\n\n"
                last_beat = time.time()
            await asyncio.sleep(0.4)

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


_dist = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if _dist.is_dir():
    app.frontend("/", directory=str(_dist), fallback="index.html")
