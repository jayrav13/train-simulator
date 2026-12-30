# Train Simulator

Drive an Amtrak ACS-64 and Amfleet coaches on real track, in the browser. There are two regions:

- **Northern New Jersey:** Trenton, Hamilton and Princeton Junction, on the Northeast Corridor
- **Bay Area:** San Jose Diridon, Santa Clara and Mountain View, on the Caltrain line

Play it at **https://jayravaliya.com/train-simulator/**, best on a desktop computer.

## Run

Needs Node 22+, and [uv](https://docs.astral.sh/uv/) to build route data.

```sh
npm install
npm run route:download   # ready-made route data, about 95 MB; needs the GitHub CLI
npm run dev
```

To build the route data yourself instead of downloading it:

```sh
npm run route   # downloads and builds every region; several minutes and about 700 MB the first time, about a minute after
```

- `/` is the simulator. Choose a region, where to start and where to go. `/?from=Hamilton&to=Trenton` skips the choice, and adding `auto` lets the scripted driver take the train.
- `/profile.html` shows the route map, grade, curvature and speed limits. Add `?region=caltrain-sj-mv` for the Bay Area.

A region's world loads around the train as it runs: about 4 km each way, in squares of 1 km, with sharp aerial photos close by. Only one region is in memory at a time. `src/regions.ts` lists the regions; each has a folder under `data` and `public/route`. `region.json` there tells the route build which line, stations and tracks to use. To build one region, name it: `npm run route -- caltrain-sj-mv`.

## Controls

| Key | Action |
|---|---|
| W / S | More / less power |
| D / A | Apply / release brakes |
| E / Q | Apply / release the locomotive-only brake |
| X (hold) | Sand, for grip on slippery rail |
| Z | Acknowledge cab signals and the alerter; reset a penalty brake once stopped |
| F (hold) | Horn |
| B | Bell on / off |
| T | Show or hide the track strip and train ahead |
| O | Rail condition and weather: dry, wet, leaves |
| Space | Emergency brake (press again to reset once stopped, then wait for the pipe to recharge) |
| R | Reverser (stopped only) |
| 1 / 2 / 3 | Chase, front, trackside camera |
| Mouse drag, wheel | Orbit and zoom the chase camera. It moves by itself if a building or bridge hides the locomotive |
| N | Change trip |
| C | Career: every finished trip and the top score on each line |
| P | Pause |
| M / K | Mute system / train sounds, also from the buttons at the bottom |
| H | Help: show or hide the controls |
| I | Info: how everything works (pauses the run) |

## Signals

Speed and limits are at the top right and navigation at the top left: distance to the destination, next limit and score. The dials at the bottom left show power, brake and locomotive brake, with the motors, buttons for rail and direction, and the air pressures below. The next-signal panel at the bottom right says why the signal shows what it does. You have two limits, Signal and Track; the lower one applies and is shown larger. Acknowledge every drop with Z within 8 seconds (a countdown shows the time left) and brake below the new speed, or the train stops itself. It also enforces speed limits ahead and signals at stop; a panel at the top says how much to brake, to what speed, and how long is left (`src/sim/advice.ts`). Trips from Trenton and San Jose Diridon start with the signal at stop for 20 seconds.

## Sound

Short cues for alarms, countdown ticks, lever clicks, signal changes and arrival: `src/audio/cues.ts` decides when each one is due, and `src/audio/sounds.ts` makes them. The train itself runs on in the background: motors, wheels, wind, brake air, horn, bells and more. `src/audio/mix.ts` works out how loud and how high each is from the simulation and the camera, and `src/audio/engine.ts` makes them. All of it is Web Audio, so there are no sound files. Browsers allow sound only after the first click or key press. System sounds (signals, warnings, arrival) and train sounds (levers and everything the train makes) are muted separately, and both choices are saved in local storage.

## Trips

`trips.json` in each region's data folder lists its trips: start, destination, timetabled seconds (`schedule`), number of coaches, signals held at stop and the train ahead. In New Jersey northbound trains use track 1 and southbound trains track 4; in the Bay Area they use tracks 1 and 2. The route build works out signals, stop marks and limits for each direction.

## Score

Each trip scores up to 100: time 40, smooth ride 30, stop 30. It ends when the train stands within 50 m of the mark with the brake fully on; stop points run out at 10 m. `SCORE` in `src/sim/config.ts` holds the rules, `src/sim/score.ts` applies them, and `src/sim/pace.ts` estimates the arrival time for the live score. Finished trips are saved in the browser's local storage under `train-simulator.career.v1`; trips driven by the scripted driver are not.

## Scenery

The route build places trees from infrared aerial photos, road bridges, side tracks and level crossings from OpenStreetMap, and wire supports, fences and platform fittings by rule (`tools/route/scenery.py`). It stops with an error if anything would block a track. `src/render` draws them; all surface textures are made at start-up in `src/render/textures.ts`.

## Sky and light

`src/render/sky.ts` holds the weather for each rail condition: clouds, sun, haze and wetness. The same sky lights the scene and appears in reflections. `src/render/picture.ts` draws the final image with contact shadows and glow. Screens above 6 million pixels are drawn slightly less finely to hold 60 fps.

## Publishing

Every push to `main` runs `.github/workflows/publish.yml`: it fetches the route data, runs all checks, builds, and publishes to GitHub Pages. A failed check leaves the site as it was.

Route data is too large for git. `npm run route:upload` puts each changed region on the [`route-data` release](https://github.com/jayrav13/train-simulator/releases/tag/route-data), named by its content, and records the versions in `data/published.json`, which is committed. A test fails if the local route data differs from that list.

Credits are in [assets/CREDITS.md](assets/CREDITS.md).
