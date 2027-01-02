# Region data

One folder per region, listed in `src/regions.ts`.

- `network.json`: stations and lines (types in `src/network.ts`). Its ids are permanent.
- `region.json`: what the route build follows. Some of its fields:
  - `canopies`: roofs that the map lacks, as the part of each platform that they cover, from 0 to 1. Only where a source says so. Trenton: press releases of NJ Transit on its platforms. Linden: its article in Wikipedia.
  - `yards`: where a yard is known to be level, as an outline `at` and the height of the `rails` in metres. The land there lies just below the rails.
  - `survey`: outlines where the survey took something else for ground, such as trams at a stop or an open building pit, with a `name` that says what. The land is drawn evenly from edge to edge there.
  - `bridges`: numbers of ways that are bridges though the map does not say so, such as a ramp up to a freeway.
  - `toBuffers`: the main tracks are drawn to their very last point on the map, where all tracks end in one row of buffers.
- `map.json`: the line, streets, side tracks and water for the maps in the game, beside the train and in Career. Made by the route build or by `npm run route:map -- <region>`; never edit it.
- `about.json`: what the Info page says about this region only. Each field is HTML.

Buildings come from the map, where most are a way of their own. Those around a courtyard are relations: `tools/route/fetch.py` keeps them in `courtyards.json` in the cache, beside `osm.json`, and `tools/route/courtyards.py` makes outlines with courtyards of them. Where a part is also a way with `building`, the way stays, with the courtyards of the relation, and the relation gives only the rest. Where `structures` adds buildings from USA Structures, the map wins, relations too.

| Field in `about.json` | What it says |
| --- | --- |
| `railway` | Completes "from A to B on the ..." |
| `tracks` | Which tracks there are and which you use |
| `invented` | What differs from the real trains and signals here, or `""` if nothing |
| `signals` | Where the signals stand |
| `wires` | What is particular to the overhead wires here |
| `missing` | What is not there yet; completes "Not there yet: ..." |
| `owners` | Railroads this project is not connected with; completes "not connected with ..." |
| `buildings` | Optional; where buildings come from another source than the map, completes "Most building heights are guesses, except that ..." |
| `buildingCredit` | Optional; the credit for those |
