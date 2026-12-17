"""API tests with OpenStreetMap and the AI replaced by fixed data."""
import json
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).parent.parent))
import agents.validation_agent as agent  # noqa: E402
from api import main  # noqa: E402

BBOX = {"min_lat": 18.50, "max_lat": 18.54, "min_lon": 73.84, "max_lon": 73.88}
OSM = {
    "bbox_used": BBOX,
    "roads": [
        {"id": 1, "type": "way", "tags": {"highway": "residential"}, "nodes": [1, 2, 2], "geometry": [{"lat": 18.51, "lon": 73.85}, {"lat": 18.52, "lon": 73.86}, {"lat": 18.52, "lon": 73.86}]},
        {"id": 2, "type": "way", "tags": {"highway": "primary", "name": "FC Road"}, "nodes": [3, 4], "geometry": [{"lat": 18.52, "lon": 73.84}, {"lat": 18.53, "lon": 73.84}]},
    ],
    "pois": [
        {"id": 10, "type": "node", "lat": 18.52, "lon": 73.85, "tags": {"amenity": "restaurant"}},
        {"id": 11, "type": "node", "lat": 18.53, "lon": 73.86, "tags": {"amenity": "cafe", "name": "Good Cafe", "cuisine": "coffee_shop"}},
    ],
    "total_roads": 2, "total_pois": 2, "raw_element_count": 4,
}
calls = {"bbox": 0}


@pytest.fixture(autouse=True)
def fake_world(monkeypatch):
    def bbox(city):
        calls["bbox"] += 1
        if "nowhere" in city.lower():
            return {"error": "not found"}
        return {"city": city, "display_name": "Pune, Maharashtra, India", "bbox": BBOX}
    monkeypatch.setattr(agent, "get_city_bbox", bbox)
    monkeypatch.setattr(agent, "fetch_osm_data", lambda b: OSM)
    monkeypatch.setattr(agent, "ask_llm", lambda p: "The area is mapped well overall.")
    main.cache.clear(); main.jobs.clear(); main.visits.clear()
    yield


def run(client, city, ip="1.1.1.1"):
    r = client.post("/api/validate", json={"city": city}, headers={"x-forwarded-for": ip})
    return r


def events(client, job_id):
    with client.stream("GET", f"/api/jobs/{job_id}/stream") as s:
        return [json.loads(line[6:]) for line in s.iter_lines() if line.startswith("data: ")]


def test_streams_every_langgraph_node_then_the_report():
    c = TestClient(main.app)
    r = run(c, "Pune, India")
    assert r.status_code == 200 and r.json()["cached"] is False
    ev = events(c, r.json()["job_id"])
    nodes = [e["node"] for e in ev if e["type"] == "step"]
    assert nodes == ["resolve_city", "fetch_data", "validate_roads", "validate_pois", "generate_report", "llm_summary"]
    final = ev[-1]
    assert final["type"] == "final" and final["status"] == "complete"
    rep = final["report"]
    assert rep["summary"]["grade"] in "ABCDF" and rep["llm_analysis"].startswith("The area")
    assert rep["bbox_used"] == BBOX and rep["display_name"].startswith("Pune")
    assert any("lat" in i for i in rep["top_road_issues"])


def test_second_request_uses_the_cache():
    c = TestClient(main.app)
    events(c, run(c, "Pune, India").json()["job_id"])
    before = calls["bbox"]
    r = run(c, "  pune,   INDIA ")
    assert r.json()["cached"] is True and calls["bbox"] == before
    assert events(c, r.json()["job_id"])[-1]["status"] == "complete"
    assert c.get("/api/recent").json()[0]["city"] == "Pune, India"


def test_unknown_city_gives_a_helpful_error():
    c = TestClient(main.app)
    final = events(c, run(c, "Nowhere Land").json()["job_id"])[-1]
    assert final["status"] == "error" and "Couldn't find" in final["error"]


def test_rate_limit_per_visitor():
    c = TestClient(main.app)
    for i in range(main.RUNS_PER_VISITOR):
        assert run(c, f"City {i}", ip="9.9.9.9").status_code == 200
    assert run(c, "One more", ip="9.9.9.9").status_code == 429
    assert run(c, "Other visitor", ip="8.8.8.8").status_code == 200
    time.sleep(0.5)


def test_rejects_bad_input_and_unknown_jobs():
    c = TestClient(main.app)
    assert run(c, "<script>").status_code == 422
    assert run(c, "x").status_code == 422
    assert c.get("/api/jobs/nope").status_code == 404
    assert len(c.get("/api/cities").json()) >= 10


def test_html_error_page_falls_through_to_next_server(monkeypatch):
    from tools import osm_tools

    class Resp:
        def __init__(self, ctype, body):
            self.headers, self._body = {"content-type": ctype}, body
        def raise_for_status(self):
            pass
        def json(self):
            if self._body is None:
                raise ValueError("Expecting value")
            return self._body

    answers = iter([Resp("text/html", None), Resp("application/json", {"remark": "runtime error: open64", "elements": []}),
                    Resp("application/json", {"elements": [{"type": "node", "id": 1, "lat": 18.5, "lon": 73.8, "tags": {"amenity": "cafe"}}]})])
    used = []
    monkeypatch.setattr(osm_tools.requests, "post", lambda url, **kw: (used.append(url), next(answers))[1])
    out = osm_tools.fetch_osm_data(BBOX)
    assert out["total_pois"] == 1 and len(used) == 3  # stops at the first good answer
