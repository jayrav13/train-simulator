# Asset and data credits

| Item | Source | Author | Licence |
|---|---|---|---|
| ACS-64 model (`source/amtrak_cities_sprinter`) | [Amtrak Cities Sprinter](https://sketchfab.com/3d-models/amtrak-cities-sprinter-0464d9762dd647ff81bec2e1a165fed3) | [Mavis_Ow](https://sketchfab.com/Mavis_Ow) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) |
| Amfleet I model (`source/budd_amfleet_1`) | [Budd Amfleet 1](https://sketchfab.com/3d-models/budd-amfleet-1-d15f8406899b43a4b4e97a8a736b22ee) | [scaxfphi876](https://sketchfab.com/scaxfphi876) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) |
| Track, stations, buildings, streets | [OpenStreetMap](https://www.openstreetmap.org/copyright) | OpenStreetMap contributors | ODbL |
| Buildings between New Brunswick and Newark that the map does not have | [USA Structures](https://services2.arcgis.com/FiaPA4ga0iQKduv3/ArcGIS/rest/services/USA_Structures_View/FeatureServer/0), changed: simplified, left out where they meet a mapped building, a street or a track, and given walls and roofs by rule | Oak Ridge National Laboratory (ORNL); Federal Emergency Management Agency (FEMA) Geospatial Response Office | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) |
| Elevation | [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) | U.S. Geological Survey | Public domain |
| Aerial photos | [NAIP](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) through USGS The National Map, color adjusted; the infrared band is used to find trees | U.S. Department of Agriculture | Public domain |

Both train models are modified for the simulator by `tools/models/build.py` (rescaled, split into moving parts, new coach wheels and materials). The results are in `public/models`.
