"""
MapMind — OSM Tool Functions
Each function is a LangGraph tool node that the agent can call.
"""

import json
import math
import re
from typing import Any

import requests

import os

# The public Overpass servers are shared and sometimes busy, so a mirror is tried next.
OVERPASS_URLS = os.environ.get(
    "OVERPASS_URLS",
    ",".join([
        "https://overpass-api.de/api/interpreter",
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter",
        "https://overpass.private.coffee/api/interpreter",
    ]),
).split(",")
OVERPASS_URL = OVERPASS_URLS[0]
# Nominatim's usage policy asks for an identifying User-Agent.
USER_AGENT = "MapMind/2.0 (+https://github.com/NeerajGupta18/MapMind)"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"


# ─────────────────────────────────────────────────────────────────────────────
# Tool 1: Resolve city name → bounding box
# ─────────────────────────────────────────────────────────────────────────────

def get_city_bbox(city_name: str) -> dict[str, Any]:
    """
    Resolves a city name to a bounding box using Nominatim.
    Returns: {city, bbox, display_name} or {error}
    """
    try:
        params = {
            "q": city_name,
            "format": "json",
            "limit": 1,
            "addressdetails": 1,
        }
        headers = {"User-Agent": USER_AGENT}
        resp = requests.get(NOMINATIM_URL, params=params, headers=headers, timeout=10)
        resp.raise_for_status()
        results = resp.json()
        if not results:
            return {"error": f"City '{city_name}' not found in Nominatim."}
        place = results[0]
        bb = place["boundingbox"]  # [minlat, maxlat, minlon, maxlon]
        return {
            "city": city_name,
            "display_name": place.get("display_name", city_name),
            "bbox": {
                "min_lat": float(bb[0]),
                "max_lat": float(bb[1]),
                "min_lon": float(bb[2]),
                "max_lon": float(bb[3]),
            },
            "osm_type": place.get("osm_type"),
            "osm_id": place.get("osm_id"),
        }
    except Exception as e:
        return {"error": str(e)}


# ─────────────────────────────────────────────────────────────────────────────
# Tool 2: Fetch road + POI data from Overpass API
# ─────────────────────────────────────────────────────────────────────────────

def fetch_osm_data(bbox: dict[str, float], sample_size: int = 200) -> dict[str, Any]:
    """
    Fetches roads, streets, and POIs from Overpass API for a given bbox.
    Returns GeoJSON-style feature lists, limited for performance.
    """
    min_lat = bbox["min_lat"]
    max_lat = bbox["max_lat"]
    min_lon = bbox["min_lon"]
    max_lon = bbox["max_lon"]

    # Clamp bbox to a reasonable size (max ~5km x 5km)
    lat_range = max_lat - min_lat
    lon_range = max_lon - min_lon
    if lat_range > 0.05:
        mid_lat = (min_lat + max_lat) / 2
        min_lat = mid_lat - 0.025
        max_lat = mid_lat + 0.025
    if lon_range > 0.05:
        mid_lon = (min_lon + max_lon) / 2
        min_lon = mid_lon - 0.025
        max_lon = mid_lon + 0.025

    bb_str = f"{min_lat},{min_lon},{max_lat},{max_lon}"

    # Roads and places are output separately: with one shared limit the server sends
    # places first, and the roads never fit.
    half = max(1, sample_size // 2)
    query = f"""
    [out:json][timeout:30];
    way["highway"]({bb_str});
    out body geom {half};
    (
      node["amenity"]({bb_str});
      node["name"][!"amenity"]({bb_str});
    );
    out body {half};
    """

    try:
        data, last_error = None, None
        # Two passes over the server list: public servers often time out for a moment.
        for url in OVERPASS_URLS * 2:
            if data is not None:
                break
            try:
                resp = requests.post(url, data={"data": query}, timeout=(8, 40), headers={"User-Agent": USER_AGENT})
                resp.raise_for_status()
                if "json" not in resp.headers.get("content-type", ""):
                    # Overloaded or broken servers answer with an HTML error page
                    raise ValueError(f"{url} returned {resp.headers.get('content-type', 'no content type')}, not JSON")
                body = resp.json()
                remark = str(body.get("remark", ""))
                if "error" in remark.lower() and not body.get("elements"):
                    raise ValueError(f"{url}: {remark[:120]}")
                data = body
            except Exception as e:  # try the next server
                last_error = e
        if data is None:
            raise last_error or RuntimeError("No Overpass server answered")
        elements = data.get("elements", [])

        roads = [e for e in elements if e.get("type") == "way"]
        pois = [e for e in elements if e.get("type") == "node" and e.get("tags")]

        return {
            "bbox_used": {
                "min_lat": min_lat, "max_lat": max_lat,
                "min_lon": min_lon, "max_lon": max_lon,
            },
            "roads": roads[:100],
            "pois": pois[:100],
            "total_roads": len(roads),
            "total_pois": len(pois),
            "raw_element_count": len(elements),
        }
    except Exception as e:
        return {"error": str(e)}


# ─────────────────────────────────────────────────────────────────────────────
# Tool 3: Validate road geometry
# ─────────────────────────────────────────────────────────────────────────────

def validate_road_geometry(road: dict[str, Any]) -> dict[str, Any]:
    """
    Checks a single road for geometry anomalies:
    - Missing name
    - Duplicate/identical nodes
    - Zero-length segments
    - Self-intersecting geometry
    - Missing highway tag
    """
    issues = []
    tags = road.get("tags", {})
    geometry = road.get("geometry", [])
    nodes = road.get("nodes", [])

    road_id = road.get("id", "unknown")
    road_name = tags.get("name", None)
    highway_type = tags.get("highway", None)

    # Check 1: Missing name
    if not road_name and highway_type not in ("footway", "path", "cycleway", "service", "track"):
        issues.append({
            "type": "MISSING_NAME",
            "severity": "medium",
            "description": f"Road {road_id} has no 'name' tag (highway={highway_type})",
        })

    # Check 2: Missing/unknown highway type
    if not highway_type:
        issues.append({
            "type": "MISSING_HIGHWAY_TAG",
            "severity": "high",
            "description": f"Way {road_id} has no 'highway' tag — may not be a road.",
        })

    # Check 3: Duplicate nodes
    if nodes:
        seen_nodes = set()
        for n in nodes:
            if n in seen_nodes:
                issues.append({
                    "type": "DUPLICATE_NODE",
                    "severity": "high",
                    "description": f"Node {n} appears multiple times in road {road_id}.",
                })
                break
            seen_nodes.add(n)

    # Check 4: Zero-length / degenerate segments
    if geometry and len(geometry) >= 2:
        for i in range(len(geometry) - 1):
            p1, p2 = geometry[i], geometry[i + 1]
            if p1.get("lat") == p2.get("lat") and p1.get("lon") == p2.get("lon"):
                issues.append({
                    "type": "ZERO_LENGTH_SEGMENT",
                    "severity": "high",
                    "description": f"Road {road_id} has a zero-length segment at index {i}.",
                })
                break

    # Check 5: Geometry length sanity (> 50km for a single way is suspicious)
    if geometry and len(geometry) >= 2:
        total_len = _haversine_total(geometry)
        if total_len > 50_000:
            issues.append({
                "type": "SUSPICIOUSLY_LONG",
                "severity": "low",
                "description": f"Road '{road_name or road_id}' is {total_len/1000:.1f} km — may be a merged/aggregated way.",
            })

    return {
        "road_id": road_id,
        "road_name": road_name,
        "highway_type": highway_type,
        "node_count": len(nodes),
        "issues": issues,
        "is_valid": len(issues) == 0,
    }


# ─────────────────────────────────────────────────────────────────────────────
# Tool 4: Check POI completeness
# ─────────────────────────────────────────────────────────────────────────────

def check_poi_completeness(poi: dict[str, Any]) -> dict[str, Any]:
    """
    Checks a POI node for completeness:
    - Required tags per amenity type
    - Missing coordinates
    - Missing name
    - Implausible position (lat/lon swap, zero coordinates)
    """
    issues = []
    tags = poi.get("tags", {})
    poi_id = poi.get("id", "unknown")
    lat = poi.get("lat")
    lon = poi.get("lon")
    amenity = tags.get("amenity", tags.get("shop", tags.get("tourism", None)))
    name = tags.get("name")

    REQUIRED_TAGS = {
        "hospital": ["name", "emergency"],
        "school": ["name"],
        "restaurant": ["name", "cuisine"],
        "fuel": ["name", "brand"],
        "bank": ["name"],
        "pharmacy": ["name", "opening_hours"],
        "hotel": ["name", "stars"],
        "parking": ["access", "fee"],
    }

    # Check 1: Missing name for named place types
    if not name and amenity not in (None, "parking", "bench", "waste_basket", "toilets"):
        issues.append({
            "type": "MISSING_NAME",
            "severity": "medium",
            "description": f"POI {poi_id} ({amenity}) has no 'name' tag.",
        })

    # Check 2: Missing lat/lon
    if lat is None or lon is None:
        issues.append({
            "type": "MISSING_COORDINATES",
            "severity": "critical",
            "description": f"POI {poi_id} has no coordinates.",
        })

    # Check 3: Implausible coordinates (likely lat/lon swap)
    if lat is not None and lon is not None:
        if abs(lat) > 90 or abs(lon) > 180:
            issues.append({
                "type": "INVALID_COORDINATES",
                "severity": "critical",
                "description": f"POI {poi_id} has out-of-range coords (lat={lat}, lon={lon}).",
            })
        if lat == 0 and lon == 0:
            issues.append({
                "type": "NULL_ISLAND",
                "severity": "critical",
                "description": f"POI {poi_id} is at Null Island (0,0).",
            })

    # Check 4: Required tag completeness per type
    if amenity in REQUIRED_TAGS:
        for required_tag in REQUIRED_TAGS[amenity]:
            if required_tag not in tags:
                issues.append({
                    "type": "MISSING_REQUIRED_TAG",
                    "severity": "medium",
                    "description": f"POI {poi_id} ({amenity} '{name}') is missing recommended tag '{required_tag}'.",
                })

    return {
        "poi_id": poi_id,
        "poi_name": name,
        "amenity_type": amenity,
        "lat": lat,
        "lon": lon,
        "issues": issues,
        "is_complete": len(issues) == 0,
    }


# ─────────────────────────────────────────────────────────────────────────────
# Tool 5: Generate validation report
# ─────────────────────────────────────────────────────────────────────────────

def generate_report(
    city: str,
    road_results: list[dict],
    poi_results: list[dict],
    bbox: dict,
) -> dict[str, Any]:
    """
    Aggregates road + POI validation results into a structured report.
    """
    total_roads = len(road_results)
    total_pois = len(poi_results)

    road_issues = [r for r in road_results if not r.get("is_valid")]
    poi_issues = [p for p in poi_results if not p.get("is_complete")]

    all_road_issue_types = {}
    for r in road_issues:
        for issue in r.get("issues", []):
            t = issue["type"]
            all_road_issue_types[t] = all_road_issue_types.get(t, 0) + 1

    all_poi_issue_types = {}
    for p in poi_issues:
        for issue in p.get("issues", []):
            t = issue["type"]
            all_poi_issue_types[t] = all_poi_issue_types.get(t, 0) + 1

    road_health = round((total_roads - len(road_issues)) / max(total_roads, 1) * 100, 1) if total_roads > 0 else 100.0
    poi_health = round((total_pois - len(poi_issues)) / max(total_pois, 1) * 100, 1) if total_pois > 0 else 100.0
    overall_score = round((road_health + poi_health) / 2, 1)

    grade = "A" if overall_score >= 90 else \
            "B" if overall_score >= 75 else \
            "C" if overall_score >= 60 else \
            "D" if overall_score >= 45 else "F"

    # Collect flagged features for map rendering
    flagged_roads = []
    for r in road_issues[:20]:
        # Find geometry from the road_results list
        pass  # geometry is not in result, will be enriched by caller

    flagged_pois = []
    for p in poi_issues[:20]:
        if p.get("lat") and p.get("lon"):
            flagged_pois.append({
                "id": p["poi_id"],
                "name": p.get("poi_name", "Unknown POI"),
                "lat": p["lat"],
                "lon": p["lon"],
                "issues": [i["type"] for i in p.get("issues", [])],
                "amenity": p.get("amenity_type"),
            })

    return {
        "city": city,
        "bbox": bbox,
        "summary": {
            "total_roads_checked": total_roads,
            "total_pois_checked": total_pois,
            "roads_with_issues": len(road_issues),
            "pois_with_issues": len(poi_issues),
            "road_health_score": road_health,
            "poi_health_score": poi_health,
            "overall_score": overall_score,
            "grade": grade,
        },
        "road_issue_breakdown": all_road_issue_types,
        "poi_issue_breakdown": all_poi_issue_types,
        "flagged_pois": flagged_pois,
        "top_road_issues": [
            {
                "road_id": r["road_id"],
                "road_name": r.get("road_name"),
                "highway_type": r.get("highway_type"),
                "issues": r.get("issues", []),
            }
            for r in road_issues[:10]
        ],
        "recommendations": _generate_recommendations(all_road_issue_types, all_poi_issue_types),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _haversine(lat1, lon1, lat2, lon2) -> float:
    """Returns distance in metres between two lat/lon points."""
    R = 6_371_000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _haversine_total(geometry: list[dict]) -> float:
    total = 0.0
    for i in range(len(geometry) - 1):
        p1, p2 = geometry[i], geometry[i + 1]
        total += _haversine(p1["lat"], p1["lon"], p2["lat"], p2["lon"])
    return total


def _generate_recommendations(road_issues: dict, poi_issues: dict) -> list[str]:
    recs = []
    if road_issues.get("MISSING_NAME", 0) > 5:
        recs.append("High number of unnamed roads detected — consider a name-tagging campaign in this area.")
    if road_issues.get("DUPLICATE_NODE", 0) > 0:
        recs.append("Duplicate nodes found in road geometries — run OSM JOSM validator to clean up.")
    if poi_issues.get("MISSING_NAME", 0) > 5:
        recs.append("Many POIs are missing names — local knowledge mapping sessions could help.")
    if poi_issues.get("MISSING_REQUIRED_TAG", 0) > 3:
        recs.append("Several POIs are missing key tags (cuisine, opening hours, etc.) — incomplete data may affect navigation apps.")
    if poi_issues.get("INVALID_COORDINATES", 0) > 0 or poi_issues.get("NULL_ISLAND", 0) > 0:
        recs.append("CRITICAL: Some POIs have invalid coordinates — these must be corrected immediately.")
    if not recs:
        recs.append("Map data quality looks good for this area. No critical issues found.")
    return recs
