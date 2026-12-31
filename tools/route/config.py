"""Where things are for the region being built, which is named on the command line."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REGIONS = sorted(p.parent.name for p in (ROOT / "data").glob("*/region.json"))
REGION = sys.argv[1] if len(sys.argv) > 1 else REGIONS[0]
CONF = json.loads((ROOT / "data" / REGION / "region.json").read_text())
_NETWORK = json.loads((ROOT / "data" / REGION / "network.json").read_text())
_BY_ID = {s["id"]: s for s in _NETWORK["stations"]}
# The stations of the region's line, in order: {name: place}, and the id of each name
_STOPS = [_BY_ID[i] for i in _NETWORK["lines"][0]["stops"]]
CONF["stations"] = {s["name"]: s["at"] for s in _STOPS}
COACHES = _NETWORK["coaches"]
IDS = {s["name"]: s["id"] for s in _STOPS}
CACHE = ROOT / ".cache" / "route" / REGION
OUT = ROOT / "public" / "route" / REGION

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
DEM_URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
STRUCTURES_URL = "https://services2.arcgis.com/FiaPA4ga0iQKduv3/ArcGIS/rest/services/USA_Structures_View/FeatureServer/0/query"
PHOTO_URL = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage"

BBOX_LL = CONF["bbox"]  # south, west, north, east
CRS = CONF["crs"]  # a UTM zone, metres
COARSE_BOUNDS = tuple(float(v) for v in CONF["coarse"])
COARSE_RES = 10.0
