"""Runs the real app with OpenStreetMap and the AI replaced by fixed data, for browser tests offline."""
import sys
import time
from pathlib import Path

import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
import agents.validation_agent as agent  # noqa: E402
from tests.test_api import BBOX, OSM  # noqa: E402

agent.get_city_bbox = lambda city: {"error": "not found"} if "nowhere" in city.lower() else {"city": city, "display_name": f"{city} (test data)", "bbox": BBOX}
agent.fetch_osm_data = lambda b: (time.sleep(1.2), OSM)[1]
agent.ask_llm = lambda p: "Road coverage is good, but several places lack names and key tags.\n\nFixing these would help navigation apps."
from api.main import app  # noqa: E402

uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), log_level="warning")
