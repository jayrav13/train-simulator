# Train Simulator

Drive an Amtrak ACS-64 and Amfleet coaches on real track, in the browser. There are three regions:

- **Northeast Corridor: Trenton to New York:** 15 stations over 57 miles, across the Raritan and the new Portal North Bridge, through Newark and the tunnels under the Hudson
- **Northeast Corridor: Maryland:** New Carrollton, Seabrook, Bowie State and Odenton, at up to 125 mph
- **Caltrain:** 24 stations in the Bay Area, from Tamien in San Jose to San Francisco, with its four tunnels, 22nd Street below its freeway and the brick depot of San Jose Diridon

Play it at **https://jayravaliya.com/train-simulator/**, best on a desktop computer.

## Run

Needs Node 22+, and [uv](https://docs.astral.sh/uv/) to build route data.

```sh
npm install
npm run route:download   # ready-made route data, about 400 MB; needs the GitHub CLI
npm run dev
```

To build the route data yourself instead of downloading it:

```sh
npm run route   # downloads and builds every region; several minutes and about 3 GB the first time, two to three minutes after
```

To try a change to the build, build only the land around a place, in about a minute, and see what it does to the roads and the tests there:

```sh
npm run route:try -- bay-area --near "22nd Street"   # or "0.5 mi before Palo Alto south", or x,y as `npm run roads` prints them
TRIAL=bay-area npx vite                              # the same in the game
```

Quicker still, and for the land only, `npm run route:probe -- bay-area "22nd Street"` draws its heights by the last commit's rules and by yours. After a full build, `npm run route:compare` says what changed since the one that is published.

- `/` is the simulator. Choose a region, where to start and where to go. The address then names the trip, such as `/?region=new-jersey&from=hamilton&to=trenton&pattern=express`, and opening it skips the choice; adding `&auto` starts it with the autopilot (`L`) driving. Older addresses with station names still work.
- `/profile.html` shows the route map, grade, curvature and speed limits. Add `?region=bay-area` for Caltrain or `?region=maryland`.

A region's world loads around the train as it runs: about 4 km each way, in squares of 1 km, with sharp aerial photos close by. Only one region is in memory at a time. `src/regions.ts` lists the regions; each has a folder under `data` and `public/route`. In `data`, `network.json` lists the stations and lines, `about.json` holds what the Info page says about the region ([its fields](data/README.md)), `map.json` is the small map (made, not edited), and `region.json` tells the route build which track to follow. To build one region, name it: `npm run route -- bay-area`.

## Controls

| Key | Action |
|---|---|
| W / S | More / less power |
| D / A | Apply / release brakes |
| E / Q | Apply / release the locomotive-only brake |
| X (hold) | Sand, for grip on slippery rail |
| Z | Acknowledge cab signals (moving the brake up does too) and the alerter; reset a penalty brake once stopped |
| F (hold) | Horn |
| B | Bell on / off |
| T | Show or hide the track strip and train ahead |
| O | Rail condition and weather: dry, wet, leaves |
| Space | Emergency brake (press again to reset once stopped, then wait for the pipe to recharge) |
| R | Reverser (stopped only) |
| 1 / 2 / 3 / 4 | Chase camera, engineer's seat in the cab, trackside camera, front of the train without the cab |
| Mouse drag, wheel | Orbit and zoom the chase camera. It moves by itself if a building or bridge hides the locomotive |
| Mouse drag in the cab and at the front | Look around. The view turns back ahead when the train moves off, a few seconds after you let go while it moves, or with 2 or 4 again |
| L | Autopilot on / off, also from the menu. Any driving key takes over. Career trips it drives are not saved |
| Esc | Menu (pauses the run): autopilot, speed of the trip (1x, 1.5x or 2x), Career, other trips, Settings with volumes and weather, and Help with the debug log. Inside Settings or Help it goes back a page |
| G | Details: motors, air pressures, rail and direction |
| V | Show or hide the map of the line |
| + / - | Zoom the map, as the wheel over it does |
| 0 | Let the map zoom by itself again, to keep the next stop in sight |
| N | Main menu: start another trip |
| C | Career: a map of the line with your best stop at each station both ways, and every finished trip with its score, with export and import. On its map, + and - zoom, 0 shows the whole line, and the up and down arrows go from station to station |
| P | Pause |
| M / K | Mute system / train sounds, also from the menu under Settings, where each has a volume |
| H | Help: show or hide the controls |
| I | Info: how everything works (pauses the run) |

## Signals

The desk along the bottom shows power and brakes, speed and limits, and the next signal, with why it shows what it does, the train ahead and the grade. A floating arrow marks where to stop, with light along the track for how far off still counts: 50 m in Career, 10 m in open mode. The next stop is at the top left with the map of the line below it, the score and the menu at the top right, and alarms in between. Windows of 900 × 600 or larger work; phones do not yet. You have two limits, Signal and Track; the lower one applies and is shown larger. Acknowledge every drop with Z within 8 seconds (a countdown shows the time left) and brake below the new speed, or the train stops itself. It also enforces speed limits ahead and signals at stop; a panel at the top says how much to brake, to what speed, and how long is left (`src/sim/advice.ts`). Trips from Trenton and San Jose Diridon start with the signal at stop for 20 seconds.

## Map

The map at the left (`src/ui/map`) is drawn on a canvas, only when something on it moved by half a pixel. Its line is the track being driven; streets, side tracks and water come from one small file per region, `data/<region>/map.json`, fetched when a trip there starts. The route build writes it, and so does `npm run route:map` alone, from the map data in the cache and the finished region in `public/route`. Whether it is shown is saved in local storage under `train-simulator.map.v1`.

## Sound

Short cues for alarms, countdown ticks, lever clicks, signal changes and arrival: `src/audio/cues.ts` decides when each one is due, and `src/audio/sounds.ts` makes them. The train itself runs on in the background: motors, wheels, wind, brake air, horn, bells and more. `src/audio/mix.ts` works out how loud and how high each is from the simulation and the camera, and `src/audio/engine.ts` makes them. All of it is Web Audio, so there are no sound files. Browsers allow sound only after the first click or key press. System sounds (signals, warnings, arrival) and train sounds (levers and everything the train makes) are muted separately and each has a volume in the menu under Settings, applied in the group's own gain. 100% is the loudest. These choices are saved in local storage.

## Trips

The main menu has two modes. Open is just driving, from any station towards either end of the line, with no timetable or score; its addresses have `pattern=open`. Somebody without saved trips, who never started one of their own choice, is offered a short first trip, from the first station to the next (`src/ui/newcomer.ts`). In Career you can run between any two stations of a region, either way: `local` stops at each station between, `express` runs past them. Nothing about a trip is written by hand. `src/sim/plan.ts` works out the timetable from the track, limits and train (with more time where you drive on leaves), plus the train ahead and signals held at stop; `PLAN` in `src/sim/config.ts` holds the rules. Stations and lines are in each region's `network.json`, with permanent ids. In New Jersey northbound trains use track 1 and southbound trains track 4; in the Bay Area they use tracks 1 and 2. The route build works out signals, stop marks and limits for each direction.

## Trip speed

The menu runs a trip at 1x, 1.5x or 2x, at any moment. `src/sim/clock.ts` hands the simulation more of the same fixed steps, so the same controls at the same steps give exactly the same trip. Levers, messages, countdowns and cues keep real time. Such trips are scored and saved like any other; a new trip starts at 1x.

## Score

Each trip scores up to 100: time 40, ride 30, stop 30. It ends when the train stands within 50 m of the mark with the brake fully on; stop points run out at 10 m. While it stands there with less brake, the score shows what finishing right there gives, and a note how many points rolling up to the mark could add. A train that stands anywhere else with the way clear is told how to go on (`src/ui/coach.ts`), and a rough ride why it costs points (`src/ui/ride-notes.ts`). `SCORE` in `src/sim/config.ts` holds the rules, `src/sim/score.ts` applies them, and `src/sim/pace.ts` estimates the arrival time for the live score. Local trips average time and stop points over their stops. Finished trips are saved in the browser's local storage under `train-simulator.career.v2`, and can be exported to a file and imported from the Career page. That page (`src/ui/career-page.ts`) shows them on a map drawn from `data/<region>/map.json`, so it needs no region to be loaded. The screen after arriving draws the trip as the line it ran over, with its place among earlier ones: `src/ui/arrival.ts` works out what it says and `src/ui/arrival-view.ts` draws it. Trips from the first version (`.v1`) are converted once and left in place; trips driven by the scripted driver are not.

## Debug log

Menu → Help → Debug log writes down what the screen says, limits, keys, stutters and errors, with the time, place, speed and levers (`src/ui/log.ts`). It is off until switched on, holds 3,000 lines in local storage under `train-simulator.log.v1`, forgets what is older than 30 days when the page opens, and can be copied or saved there. Attach it to an issue when asking for help.

## Scenery

The route build places trees from infrared aerial photos, bridges, side tracks and level crossings from OpenStreetMap, and wire supports and fences by rule (`tools/route/scenery.py`). Platforms get the roofs, shelters, stairs and ramps of the map, and lamps, benches, bins, ticket machines and railings by rule (`tools/route/stations.py`). It stops with an error if anything would block a track. `src/render` draws them; all surface textures are made at start-up in `src/render/textures.ts`.

## Sky and light

`src/render/sky.ts` holds the weather for each rail condition: clouds, sun, haze and wetness. The same sky lights the scene and appears in reflections. `src/render/picture.ts` draws the final image with contact shadows and glow. Screens above 6 million pixels are drawn slightly less finely to hold 60 fps.

## Publishing

Every push to `main` runs `.github/workflows/publish.yml`: it fetches the route data, runs all checks, builds, and publishes to GitHub Pages. A failed check leaves the site as it was.

Route data is too large for git. `npm run route:upload` puts each changed region on the [`route-data` release](https://github.com/jayrav13/train-simulator/releases/tag/route-data), named by its content, and records the versions in `data/published.json`, which is committed. A test fails if the local route data differs from that list.

Credits are in [assets/CREDITS.md](assets/CREDITS.md).

## Your own chat history (optional)

If you work on this with Claude Code, `npm run history` saves your conversations about this folder in `history`: the raw logs, and a version to read. `npm run history:on` does so after every commit, and `npm run history:off` stops it. It includes sessions in this repo's worktrees, keeps every copy it has saved even after Claude Code cleans up the original, and `npm run check` warns you if saving has stopped. Everyone has only their own, from their own computer. They can hold personal details, so the folder is git-ignored: never commit or publish it.
