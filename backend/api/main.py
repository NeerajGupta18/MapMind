"""
MapMind — FastAPI Backend
Exposes the validation agent via REST + SSE streaming.
"""

import asyncio
import json
import os
import sys
import time
import uuid
from pathlib import Path
from typing import AsyncGenerator

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

# Add parent to path for local imports
sys.path.insert(0, str(Path(__file__).parent.parent))
from tools.osm_tools import (
    check_poi_completeness,
    fetch_osm_data,
    generate_report,
    get_city_bbox,
    validate_road_geometry,
)

# ─────────────────────────────────────────────────────────────────────────────
# App setup
# ─────────────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="MapMind API",
    description="Agentic AI map data validation — HERE Technologies Portfolio Project",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory job store
jobs: dict[str, dict] = {}


# ─────────────────────────────────────────────────────────────────────────────
# Schemas
# ─────────────────────────────────────────────────────────────────────────────

class ValidateRequest(BaseModel):
    city: str


class JobStatus(BaseModel):
    job_id: str
    status: str  # queued | running | complete | error
    city: str
    current_step: str | None = None
    report: dict | None = None
    error: str | None = None


# ─────────────────────────────────────────────────────────────────────────────
# Core pipeline runner (sync, run in thread)
# ─────────────────────────────────────────────────────────────────────────────

def _run_pipeline_sync(job_id: str, city: str):
    """Runs the full validation pipeline step-by-step, updating jobs dict."""
    try:
        jobs[job_id].update({"status": "running", "current_step": "Resolving city location…"})

        # Step 1: resolve bbox
        bbox_result = get_city_bbox(city)
        if "error" in bbox_result:
            # Try simplified
            simplified = city.split(",")[0].strip()
            bbox_result = get_city_bbox(simplified)
        if "error" in bbox_result:
            raise ValueError(f"Could not resolve city '{city}': {bbox_result['error']}")
        bbox = bbox_result["bbox"]
        jobs[job_id]["steps_log"].append({
            "step": "resolve_city",
            "message": f"Resolved to {bbox_result.get('display_name', city)}",
            "bbox": bbox,
        })
        jobs[job_id]["current_step"] = "Fetching OSM road & POI data…"

        # Step 2: fetch data
        osm_result = fetch_osm_data(bbox)
        if "error" in osm_result:
            raise ValueError(f"OSM fetch failed: {osm_result['error']}")
        jobs[job_id]["steps_log"].append({
            "step": "fetch_data",
            "message": f"Fetched {osm_result['total_roads']} roads, {osm_result['total_pois']} POIs",
        })
        jobs[job_id]["current_step"] = f"Validating {len(osm_result['roads'])} roads…"

        # Step 3: validate roads
        road_validations = []
        for road in osm_result["roads"]:
            road_validations.append(validate_road_geometry(road))
        invalid_roads = sum(1 for v in road_validations if not v["is_valid"])
        jobs[job_id]["steps_log"].append({
            "step": "validate_roads",
            "message": f"{invalid_roads}/{len(road_validations)} roads have issues",
        })
        jobs[job_id]["current_step"] = f"Checking {len(osm_result['pois'])} POIs…"

        # Step 4: validate POIs
        poi_validations = []
        for poi in osm_result["pois"]:
            poi_validations.append(check_poi_completeness(poi))
        incomplete_pois = sum(1 for v in poi_validations if not v["is_complete"])
        jobs[job_id]["steps_log"].append({
            "step": "validate_pois",
            "message": f"{incomplete_pois}/{len(poi_validations)} POIs have issues",
        })
        jobs[job_id]["current_step"] = "Generating report…"

        # Step 5: generate report
        report = generate_report(
            city=city,
            road_results=road_validations,
            poi_results=poi_validations,
            bbox=bbox,
        )
        jobs[job_id]["steps_log"].append({
            "step": "generate_report",
            "message": f"Score: {report['summary']['overall_score']}/100 (Grade {report['summary']['grade']})",
        })

        # Step 6: Enrich with LLM analysis (optional)
        jobs[job_id]["current_step"] = "Generating AI analysis…"
        try:
            from agents.validation_agent import run_validation
            # Only run LLM step if API key is set
            if os.environ.get("OPENAI_API_KEY") or os.environ.get("GROQ_API_KEY"):
                # Lightweight: just do the LLM summary call
                from agents.validation_agent import get_llm, node_llm_summary, AgentState
                from langchain_core.messages import HumanMessage
                mock_state = {
                    "city": city,
                    "report": report,
                    "messages": [],
                    "status": "complete",
                    "current_step": "llm_summary",
                }
                result = node_llm_summary(mock_state)
                report = result.get("report", report)
                jobs[job_id]["steps_log"].append({
                    "step": "llm_analysis",
                    "message": "AI analysis generated",
                })
        except Exception:
            report["llm_analysis"] = (
                "AI analysis requires an LLM API key (OPENAI_API_KEY or GROQ_API_KEY). "
                "Set one to enable expert commentary on the validation findings."
            )

        jobs[job_id].update({
            "status": "complete",
            "current_step": "Done",
            "report": report,
        })

    except Exception as e:
        jobs[job_id].update({
            "status": "error",
            "error": str(e),
            "current_step": "Error",
        })


# ─────────────────────────────────────────────────────────────────────────────
# Routes
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/")
def root():
    return {
        "project": "MapMind",
        "version": "1.0.0",
        "description": "Agentic AI map validation for HERE Technologies",
        "endpoints": ["/validate", "/jobs/{job_id}", "/stream/{job_id}", "/health"],
    }


@app.get("/health")
def health():
    return {"status": "ok", "jobs_in_memory": len(jobs)}


@app.post("/validate", response_model=JobStatus)
async def validate_city(req: ValidateRequest):
    """
    Kick off a validation job for the given city.
    Returns a job_id to poll or stream.
    """
    if not req.city or len(req.city.strip()) < 2:
        raise HTTPException(status_code=400, detail="city must be at least 2 characters")

    job_id = str(uuid.uuid4())[:8]
    jobs[job_id] = {
        "job_id": job_id,
        "status": "queued",
        "city": req.city,
        "current_step": "Queued",
        "report": None,
        "error": None,
        "steps_log": [],
        "created_at": time.time(),
    }

    # Run in background thread so we don't block the event loop
    loop = asyncio.get_event_loop()
    loop.run_in_executor(None, _run_pipeline_sync, job_id, req.city)

    return JobStatus(**{k: v for k, v in jobs[job_id].items() if k in JobStatus.model_fields})


@app.get("/jobs/{job_id}", response_model=JobStatus)
def get_job(job_id: str):
    """Poll the status of a validation job."""
    if job_id not in jobs:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    job = jobs[job_id]
    return JobStatus(**{k: v for k, v in job.items() if k in JobStatus.model_fields})


@app.get("/stream/{job_id}")
async def stream_job(job_id: str):
    """
    Server-Sent Events stream for real-time step updates.
    Clients connect and receive updates as the agent progresses.
    """
    if job_id not in jobs:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")

    async def event_generator() -> AsyncGenerator[str, None]:
        seen_steps = 0
        while True:
            job = jobs.get(job_id, {})
            steps = job.get("steps_log", [])

            # Send new steps
            while seen_steps < len(steps):
                step = steps[seen_steps]
                data = json.dumps(step)
                yield f"data: {data}\n\n"
                seen_steps += 1

            # Send current step as heartbeat
            current = {
                "step": "progress",
                "status": job.get("status"),
                "current_step": job.get("current_step"),
            }
            yield f"data: {json.dumps(current)}\n\n"

            if job.get("status") in ("complete", "error"):
                # Send final payload
                final = {
                    "step": "final",
                    "status": job.get("status"),
                    "report": job.get("report"),
                    "error": job.get("error"),
                }
                yield f"data: {json.dumps(final)}\n\n"
                break

            await asyncio.sleep(0.5)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/cities/suggest")
def suggest_cities(q: str = ""):
    """Quick autocomplete for demo cities."""
    DEMO_CITIES = [
        "Pune, India", "Mumbai, India", "Bangalore, India",
        "London, UK", "Berlin, Germany", "Paris, France",
        "New York, USA", "Tokyo, Japan", "Singapore",
        "Amsterdam, Netherlands", "Barcelona, Spain", "Sydney, Australia",
    ]
    if not q:
        return {"cities": DEMO_CITIES}
    filtered = [c for c in DEMO_CITIES if q.lower() in c.lower()]
    return {"cities": filtered}


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
