# Region data

One folder per region, listed in `src/regions.ts`.

- `network.json`: stations and lines (types in `src/network.ts`). Its ids are permanent.
- `region.json`: what the route build follows. Some of its fields:
  - `canopies`: roofs that the map lacks, as the parts [from, to] of each platform that they cover, from 0 in the south or west to 1. Only where a source says so; the map wins where it has one. One list for all platforms of a station, or one each for trains going `north` and `south`, for islands (`both`) and for other platforms (`none`). Lengths are mostly as people who photographed the stations describe them, so good to about a coach. Trenton: press releases of NJ Transit on its platforms. Elizabeth: NJ Transit's press release on the rebuilt station, which says that there are new ones but not how long, so their length is a guess. Hamilton, Princeton Junction, Edison, Metuchen, Rahway, Linden, North Elizabeth and Newark Airport: their pages on subwaynut.com. Millbrae: seen on the aerial photo, good to about 5 m. Platforms of a railway from `railways` go by its name (`BART`, and for islands `BART, island`).
  - `shelters`: how many a platform has, in the same form. Seabrook and Odenton: subwaynut.com. Hillsdale: Caltrain's page on the opening says "multiple". San Bruno: a report on the opening speaks of shelters, and the number is ours. Edison, Linden and Newark Liberty Airport: subwaynut.com, the number at the airport is ours. Elizabeth: NJ Transit's press release on the rebuilt station, the number is ours.
  - `fittings`: the form of roofs (`gabled`, `butterfly`, `skillion`) where the map does not say, and the colours of roofs and of posts, lamps and shelters, from the same pages. The shades are ours.
  - `railways`: other railways close beside the line, whose tracks are built up to 380 m from it, without trains (`tools/route/railways.py`). `name`; `kind`, as `railway=` on the map; `gauge`, m; `current`, of which only `third rail` can be built so far, not `wires`; `platformHeight` above its rails, m; `platforms` that the map lacks, by a point `at`, `width` and `length`. Heights on the ground are from the survey. Those of viaducts, which it leaves out, are estimated: high enough to clear what they cross. So are the slope into tunnels (3.5%), their roofs, the low walls and the side of the third rail. The tracks come from `railways.json` in the cache, which `fetch.py` asks for once, for the area of this line.
  - `yards`: where a yard is known to be level, as an outline `at` and the height of the `rails` in metres. The land there lies just below the rails.
  - `survey`: outlines where the survey took something else for ground, such as trams at a stop or an open building pit, with a `name` that says what. The land is drawn evenly from edge to edge there. The survey takes trams, shelters, bridges and building pits for ground (#243): mend that place with `survey`, `yards` or `bridges`, not with a rule for the whole region.
  - `bridges`: numbers of ways that are bridges though the map does not say so, such as a ramp up to a freeway.
  - `ownHeight`: main tracks that leave the height all of them share and have one of their own, such as on a flyover: for each by its number, the two points between which it does. A path can be named too (`south`), for where its trains run on a track that is no main one (#299). The heights come from the survey there, and over the first and last 150 m the track eases to those of the others. Only for one that the survey shows well above or below them (#212), and begun and ended where the survey has them level, or the ends are abrupt.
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
