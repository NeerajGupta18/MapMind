"""
MapMind — LangGraph Validation Agent
Orchestrates the map validation pipeline using a state graph.
"""

import json
import os
from typing import Annotated, Any, TypedDict

import httpx
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.graph import END, StateGraph
from langgraph.graph.message import add_messages

from tools.osm_tools import (
    check_poi_completeness,
    fetch_osm_data,
    generate_report,
    get_city_bbox,
    validate_road_geometry,
)


# ─────────────────────────────────────────────────────────────────────────────
# Agent State
# ─────────────────────────────────────────────────────────────────────────────

class AgentState(TypedDict):
    city: str
    messages: Annotated[list, add_messages]
    bbox: dict | None
    osm_data: dict | None
    road_validations: list
    poi_validations: list
    report: dict | None
    status: str  # "running" | "complete" | "error"
    current_step: str
    error: str | None
    retry_count: int


# ─────────────────────────────────────────────────────────────────────────────
# LLM Setup
# ─────────────────────────────────────────────────────────────────────────────

def ask_llm(prompt: str) -> str:
    """One completion through Groq's OpenAI-compatible API. Raises if no key is set."""
    key = os.environ.get("GROQ_API_KEY")
    if not key:
        raise RuntimeError("GROQ_API_KEY is not set")
    model = os.environ.get("LLM_MODEL", "openai/gpt-oss-120b")
    body = {"model": model, "temperature": 0.2, "max_tokens": 900, "messages": [{"role": "user", "content": prompt}]}
    if "gpt-oss" in model:
        body["reasoning_effort"] = "low"
    resp = httpx.post("https://api.groq.com/openai/v1/chat/completions", json=body,
                      headers={"Authorization": f"Bearer {key}"}, timeout=40)
    resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"].strip()


# ─────────────────────────────────────────────────────────────────────────────
# Graph Nodes
# ─────────────────────────────────────────────────────────────────────────────

def node_resolve_city(state: AgentState) -> AgentState:
    """Node 1: Resolve city name to bounding box via Nominatim."""
    city = state["city"]
    result = get_city_bbox(city)

    if "error" in result:
        # Self-correction: try simplified city name
        simplified = city.split(",")[0].strip()
        if simplified != city:
            result = get_city_bbox(simplified)

    if "error" in result:
        return {
            **state,
            "status": "error",
            "error": f"Could not resolve city '{city}': {result['error']}",
            "current_step": "resolve_city",
            "messages": [AIMessage(content=f"Failed to resolve city: {result['error']}")],
        }

    return {
        **state,
        "bbox": result["bbox"],
        "current_step": "resolve_city",
        "messages": [AIMessage(
            content=f"Resolved '{city}' → bbox: "
                    f"[{result['bbox']['min_lat']:.4f}, {result['bbox']['min_lon']:.4f}, "
                    f"{result['bbox']['max_lat']:.4f}, {result['bbox']['max_lon']:.4f}]. "
                    f"({result.get('display_name', city)})"
        )],
    }


def node_fetch_data(state: AgentState) -> AgentState:
    """Node 2: Fetch OSM road + POI data for the resolved bbox."""
    if state.get("status") == "error":
        return state

    result = fetch_osm_data(state["bbox"])

    if "error" in result:
        # Self-correction: retry with wider bbox
        retry = state.get("retry_count", 0)
        if retry < 2:
            bbox = state["bbox"]
            wider = {
                "min_lat": bbox["min_lat"] - 0.01,
                "max_lat": bbox["max_lat"] + 0.01,
                "min_lon": bbox["min_lon"] - 0.01,
                "max_lon": bbox["max_lon"] + 0.01,
            }
            result = fetch_osm_data(wider)

    if "error" in result:
        return {
            **state,
            "status": "error",
            "error": f"Failed to fetch OSM data: {result['error']}",
            "current_step": "fetch_data",
            "messages": [AIMessage(content=f"OSM fetch failed: {result['error']}")],
        }

    return {
        **state,
        "osm_data": result,
        "current_step": "fetch_data",
        "messages": [AIMessage(
            content=f"Fetched {result['total_roads']} roads and {result['total_pois']} POIs. "
                    f"Processing top {min(result['total_roads'], 100)} roads and "
                    f"{min(result['total_pois'], 100)} POIs."
        )],
    }


def node_validate_roads(state: AgentState) -> AgentState:
    """Node 3: Run geometry validation on each road."""
    if state.get("status") == "error":
        return state

    osm_data = state["osm_data"]
    roads = osm_data.get("roads", [])

    validations = []
    for road in roads:
        result = validate_road_geometry(road)
        validations.append(result)

    invalid_count = sum(1 for v in validations if not v["is_valid"])

    return {
        **state,
        "road_validations": validations,
        "current_step": "validate_roads",
        "messages": [AIMessage(
            content=f"Validated {len(validations)} roads. "
                    f"{invalid_count} have issues ({len(validations) - invalid_count} are clean)."
        )],
    }


def node_validate_pois(state: AgentState) -> AgentState:
    """Node 4: Run completeness checks on each POI."""
    if state.get("status") == "error":
        return state

    osm_data = state["osm_data"]
    pois = osm_data.get("pois", [])

    validations = []
    for poi in pois:
        result = check_poi_completeness(poi)
        validations.append(result)

    incomplete_count = sum(1 for v in validations if not v["is_complete"])

    return {
        **state,
        "poi_validations": validations,
        "current_step": "validate_pois",
        "messages": [AIMessage(
            content=f"Checked {len(validations)} POIs. "
                    f"{incomplete_count} have completeness issues."
        )],
    }


def node_generate_report(state: AgentState) -> AgentState:
    """Node 5: Aggregate results into the final validation report."""
    if state.get("status") == "error":
        return state

    report = generate_report(
        city=state["city"],
        road_results=state["road_validations"],
        poi_results=state["poi_validations"],
        bbox=state["bbox"],
    )

    summary = report["summary"]
    return {
        **state,
        "report": report,
        "status": "complete",
        "current_step": "generate_report",
        "messages": [AIMessage(
            content=f"Validation complete for {state['city']}. "
                    f"Overall score: {summary['overall_score']}/100 (Grade {summary['grade']}). "
                    f"Road health: {summary['road_health_score']}%. "
                    f"POI health: {summary['poi_health_score']}%."
        )],
    }


def node_llm_summary(state: AgentState) -> AgentState:
    """Node 6: LLM generates a human-readable analysis of the findings."""
    if state.get("status") == "error" or not state.get("report"):
        return state

    report = state["report"]
    summary = report["summary"]
    recs = report.get("recommendations", [])
    road_breakdown = report.get("road_issue_breakdown", {})
    poi_breakdown = report.get("poi_issue_breakdown", {})

    prompt = f"""You are a map data quality analyst.

Analyze this OSM validation report for {state["city"]}:

Summary:
- Roads checked: {summary["total_roads_checked"]}
- POIs checked: {summary["total_pois_checked"]}
- Roads with issues: {summary["roads_with_issues"]} ({summary["road_health_score"]}% healthy)
- POIs with issues: {summary["pois_with_issues"]} ({summary["poi_health_score"]}% complete)
- Overall score: {summary["overall_score"]}/100 (Grade {summary["grade"]})

Road issue types: {json.dumps(road_breakdown)}
POI issue types: {json.dumps(poi_breakdown)}
Recommendations: {json.dumps(recs)}

Write a concise 2-3 paragraph expert analysis covering: what the data quality issues indicate about 
community mapping activity in this area, what the most critical issues are, and what practical 
impact these issues would have on navigation/location applications. Keep it professional and factual.
Do not use markdown headers or bullet points."""

    try:
        analysis_text = ask_llm(prompt)
    except Exception:
        analysis_text = (
            f"Automated analysis unavailable (LLM not configured). "
            f"Overall score: {summary['overall_score']}/100. "
            f"Key issues: {', '.join(list(road_breakdown.keys())[:3])}."
        )

    return {
        **state,
        "report": {**report, "llm_analysis": analysis_text},
        "current_step": "llm_summary",
        "messages": [AIMessage(content=analysis_text)],
    }


# ─────────────────────────────────────────────────────────────────────────────
# Routing
# ─────────────────────────────────────────────────────────────────────────────

def should_continue(state: AgentState) -> str:
    if state.get("status") == "error":
        return END
    return "continue"


# ─────────────────────────────────────────────────────────────────────────────
# Build the Graph
# ─────────────────────────────────────────────────────────────────────────────

def build_validation_graph():
    graph = StateGraph(AgentState)

    graph.add_node("resolve_city", node_resolve_city)
    graph.add_node("fetch_data", node_fetch_data)
    graph.add_node("validate_roads", node_validate_roads)
    graph.add_node("validate_pois", node_validate_pois)
    graph.add_node("generate_report", node_generate_report)
    graph.add_node("llm_summary", node_llm_summary)

    graph.set_entry_point("resolve_city")

    graph.add_conditional_edges("resolve_city", should_continue, {"continue": "fetch_data", END: END})
    graph.add_conditional_edges("fetch_data", should_continue, {"continue": "validate_roads", END: END})
    graph.add_edge("validate_roads", "validate_pois")
    graph.add_edge("validate_pois", "generate_report")
    graph.add_edge("generate_report", "llm_summary")
    graph.add_edge("llm_summary", END)

    return graph.compile()


# ─────────────────────────────────────────────────────────────────────────────
# Public entry point
# ─────────────────────────────────────────────────────────────────────────────

def run_validation(city: str) -> dict[str, Any]:
    """Run the full validation pipeline for a given city name."""
    app = build_validation_graph()
    initial_state: AgentState = {
        "city": city,
        "messages": [HumanMessage(content=f"Validate map data for {city}")],
        "bbox": None,
        "osm_data": None,
        "road_validations": [],
        "poi_validations": [],
        "report": None,
        "status": "running",
        "current_step": "start",
        "error": None,
        "retry_count": 0,
    }
    final_state = app.invoke(initial_state)
    return final_state
