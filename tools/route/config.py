from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache" / "route"
OUT = ROOT / "public" / "route" / "nec-trenton-pj"

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
DEM_URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
PHOTO_URL = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage"

# south, west, north, east
BBOX_LL = (40.195, -74.79, 40.345, -74.585)
CRS = "EPSG:26918"  # NAD83 / UTM 18N, metres

# Station positions from OSM (lat, lon)
TRENTON = (40.2185331, -74.7539009)
HAMILTON = (40.2553663, -74.7040312)
PRINCETON_JN = (40.3159898, -74.6241189)

COARSE_BOUNDS = (517000.0, 4449000.0, 536000.0, 4467000.0)
COARSE_RES = 10.0
