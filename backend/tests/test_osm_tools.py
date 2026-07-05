"""
MapMind — Unit Tests
Tests for all OSM tool functions.
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
from tools.osm_tools import (
    _haversine,
    check_poi_completeness,
    generate_report,
    validate_road_geometry,
)


# ─────────────────────────────────────────────────────────────────────────────
# validate_road_geometry
# ─────────────────────────────────────────────────────────────────────────────

class TestValidateRoadGeometry:
    def test_clean_named_road(self):
        road = {
            "id": 1,
            "type": "way",
            "tags": {"name": "MG Road", "highway": "primary"},
            "nodes": [101, 102, 103],
            "geometry": [
                {"lat": 18.5000, "lon": 73.8500},
                {"lat": 18.5010, "lon": 73.8510},
                {"lat": 18.5020, "lon": 73.8520},
            ],
        }
        result = validate_road_geometry(road)
        assert result["is_valid"] is True
        assert result["issues"] == []

    def test_missing_name_on_primary(self):
        road = {
            "id": 2,
            "type": "way",
            "tags": {"highway": "primary"},
            "nodes": [104, 105],
            "geometry": [
                {"lat": 18.5000, "lon": 73.8500},
                {"lat": 18.5010, "lon": 73.8510},
            ],
        }
        result = validate_road_geometry(road)
        assert result["is_valid"] is False
        issue_types = [i["type"] for i in result["issues"]]
        assert "MISSING_NAME" in issue_types

    def test_footway_no_name_is_valid(self):
        road = {
            "id": 3,
            "type": "way",
            "tags": {"highway": "footway"},
            "nodes": [106, 107],
            "geometry": [
                {"lat": 18.5000, "lon": 73.8500},
                {"lat": 18.5001, "lon": 73.8501},
            ],
        }
        result = validate_road_geometry(road)
        assert result["is_valid"] is True

    def test_duplicate_nodes(self):
        road = {
            "id": 4,
            "type": "way",
            "tags": {"name": "Test St", "highway": "residential"},
            "nodes": [200, 201, 200],  # duplicate node 200
            "geometry": [
                {"lat": 18.5000, "lon": 73.8500},
                {"lat": 18.5010, "lon": 73.8510},
                {"lat": 18.5020, "lon": 73.8520},
            ],
        }
        result = validate_road_geometry(road)
        assert result["is_valid"] is False
        issue_types = [i["type"] for i in result["issues"]]
        assert "DUPLICATE_NODE" in issue_types

    def test_zero_length_segment(self):
        road = {
            "id": 5,
            "type": "way",
            "tags": {"name": "Broken Road", "highway": "residential"},
            "nodes": [300, 301, 302],
            "geometry": [
                {"lat": 18.5000, "lon": 73.8500},
                {"lat": 18.5000, "lon": 73.8500},  # identical → zero-length
                {"lat": 18.5010, "lon": 73.8510},
            ],
        }
        result = validate_road_geometry(road)
        assert result["is_valid"] is False
        issue_types = [i["type"] for i in result["issues"]]
        assert "ZERO_LENGTH_SEGMENT" in issue_types

    def test_missing_highway_tag(self):
        road = {
            "id": 6,
            "type": "way",
            "tags": {"name": "Some Way"},  # no highway tag
            "nodes": [400, 401],
            "geometry": [
                {"lat": 18.5, "lon": 73.85},
                {"lat": 18.51, "lon": 73.86},
            ],
        }
        result = validate_road_geometry(road)
        assert result["is_valid"] is False
        issue_types = [i["type"] for i in result["issues"]]
        assert "MISSING_HIGHWAY_TAG" in issue_types


# ─────────────────────────────────────────────────────────────────────────────
# check_poi_completeness
# ─────────────────────────────────────────────────────────────────────────────

class TestCheckPoiCompleteness:
    def test_complete_restaurant(self):
        poi = {
            "id": 1001,
            "type": "node",
            "lat": 18.5200,
            "lon": 73.8560,
            "tags": {"amenity": "restaurant", "name": "Cafe Goodluck", "cuisine": "Indian"},
        }
        result = check_poi_completeness(poi)
        assert result["is_complete"] is True

    def test_restaurant_missing_cuisine(self):
        poi = {
            "id": 1002,
            "type": "node",
            "lat": 18.5210,
            "lon": 73.8570,
            "tags": {"amenity": "restaurant", "name": "Kobe Sushi"},
        }
        result = check_poi_completeness(poi)
        assert result["is_complete"] is False
        issue_types = [i["type"] for i in result["issues"]]
        assert "MISSING_REQUIRED_TAG" in issue_types

    def test_poi_missing_name(self):
        poi = {
            "id": 1003,
            "type": "node",
            "lat": 18.5220,
            "lon": 73.8580,
            "tags": {"amenity": "bank"},
        }
        result = check_poi_completeness(poi)
        assert result["is_complete"] is False
        issue_types = [i["type"] for i in result["issues"]]
        assert "MISSING_NAME" in issue_types

    def test_poi_null_island(self):
        poi = {
            "id": 1004,
            "type": "node",
            "lat": 0.0,
            "lon": 0.0,
            "tags": {"amenity": "hospital", "name": "Mystery Hospital"},
        }
        result = check_poi_completeness(poi)
        assert result["is_complete"] is False
        issue_types = [i["type"] for i in result["issues"]]
        assert "NULL_ISLAND" in issue_types

    def test_parking_no_name_is_ok(self):
        poi = {
            "id": 1005,
            "type": "node",
            "lat": 18.52,
            "lon": 73.85,
            "tags": {"amenity": "parking", "access": "public", "fee": "yes"},
        }
        result = check_poi_completeness(poi)
        # No name required for parking
        issue_types = [i["type"] for i in result["issues"]]
        assert "MISSING_NAME" not in issue_types

    def test_invalid_coordinates(self):
        poi = {
            "id": 1006,
            "type": "node",
            "lat": 200.0,  # > 90
            "lon": 73.85,
            "tags": {"amenity": "school", "name": "Infinity School"},
        }
        result = check_poi_completeness(poi)
        assert result["is_complete"] is False
        issue_types = [i["type"] for i in result["issues"]]
        assert "INVALID_COORDINATES" in issue_types


# ─────────────────────────────────────────────────────────────────────────────
# generate_report
# ─────────────────────────────────────────────────────────────────────────────

class TestGenerateReport:
    def _make_road(self, is_valid: bool, issues=None):
        return {
            "road_id": 999,
            "road_name": "Test Road",
            "highway_type": "primary",
            "node_count": 3,
            "is_valid": is_valid,
            "issues": issues or [],
        }

    def _make_poi(self, is_complete: bool, issues=None):
        return {
            "poi_id": 888,
            "poi_name": "Test POI",
            "amenity_type": "restaurant",
            "lat": 18.52,
            "lon": 73.86,
            "is_complete": is_complete,
            "issues": issues or [],
        }

    def test_perfect_data(self):
        roads = [self._make_road(True) for _ in range(10)]
        pois = [self._make_poi(True) for _ in range(10)]
        report = generate_report("TestCity", roads, pois, {})
        assert report["summary"]["overall_score"] == 100.0
        assert report["summary"]["grade"] == "A"

    def test_all_bad_data(self):
        bad_issue = [{"type": "MISSING_NAME", "severity": "medium", "description": "x"}]
        roads = [self._make_road(False, bad_issue) for _ in range(10)]
        pois = [self._make_poi(False, bad_issue) for _ in range(10)]
        report = generate_report("BadCity", roads, pois, {})
        assert report["summary"]["overall_score"] == 0.0
        assert report["summary"]["grade"] == "F"

    def test_mixed_data_grade(self):
        roads = [self._make_road(True) for _ in range(8)] + [
            self._make_road(False, [{"type": "MISSING_NAME", "severity": "medium", "description": "x"}])
            for _ in range(2)
        ]
        pois = [self._make_poi(True) for _ in range(10)]
        report = generate_report("MixedCity", roads, pois, {})
        assert 80 <= report["summary"]["road_health_score"] <= 100
        assert report["summary"]["grade"] in ("A", "B")

    def test_report_has_recommendations(self):
        bad_issue = [{"type": "MISSING_NAME", "severity": "medium", "description": "x"}]
        roads = [self._make_road(False, bad_issue) for _ in range(10)]
        pois = [self._make_poi(False, bad_issue) for _ in range(10)]
        report = generate_report("PuneCity", roads, pois, {})
        assert len(report["recommendations"]) > 0

    def test_empty_data(self):
        report = generate_report("EmptyCity", [], [], {})
        assert report["summary"]["total_roads_checked"] == 0
        assert report["summary"]["total_pois_checked"] == 0
        assert report["summary"]["grade"] == "A"  # 100/100 with no data


# ─────────────────────────────────────────────────────────────────────────────
# Haversine helper
# ─────────────────────────────────────────────────────────────────────────────

class TestHaversine:
    def test_same_point(self):
        assert _haversine(18.52, 73.85, 18.52, 73.85) == pytest.approx(0.0)

    def test_known_distance(self):
        # Pune to Mumbai ~120 km by haversine straight line
        d = _haversine(18.5204, 73.8567, 19.0760, 72.8777)
        assert 110_000 < d < 135_000

    def test_equator_degree(self):
        # 1 degree of longitude at equator ≈ 111,195 m
        d = _haversine(0, 0, 0, 1)
        assert 111_000 < d < 111_500


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
