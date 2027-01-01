# Region data

One folder per region, listed in `src/regions.ts`.

- `network.json`: stations and lines (types in `src/network.ts`). Its ids are permanent.
- `region.json`: what the route build follows. Two of its fields are about stations made by rule:
  - `look.board`: colours of the name boards, the ground and the stripes below the name. They are our own, in the spirit of each railroad, and no copy of its signs.
  - `canopies`: roofs that the map lacks, as the part of each platform that they cover, from 0 to 1. Only where a source says so. Trenton: press releases of NJ Transit on its platforms. Linden: its article in Wikipedia.
- `map.json`: the line, streets, side tracks and water for the maps in the game, beside the train and in Career. Made by the route build or by `npm run route:map -- <region>`; never edit it.
- `about.json`: what the Info page says about this region only. Each field is HTML.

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
