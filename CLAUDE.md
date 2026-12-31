# Train Simulator

- `npm run check` runs typecheck, lint and tests in parallel. Run it before committing.
- A region is a folder under `data` and `public/route`, listed in `src/regions.ts`. Its `network.json` holds stations and lines by hand (`src/network.ts` has the types); ids of regions and stations are permanent, as saved scores and addresses use them. A renamed region keeps its old id under `formerly`. Its world loads when a trip in it is chosen (`enter` in `src/main.ts`), and the one before is freed. Anything new that holds graphics memory outside the scene must be freed in `World.dispose`.
- Only the world near the camera is in memory. `src/render/sections.ts` decides what comes and goes, and `src/render/world.ts` builds it: track and wires in stretches from `line.json` and `route.json`, everything else from one file per 1 km square. New scenery goes in the square files (`put` in `tools/route/build.py`) and is built by a generator that yields often, as only about 2 ms per frame is spent on it. Mark shapes used in more than one place with `share`, or leaving one place deletes them everywhere.
- Streets are painted by the ground's shader (`src/render/ground.ts`) from a picture of distances to their edges, drawn in the browser for each terrain chunk (`src/render/streets.ts`); only lines and crosswalks are shapes. `tools/route/streets.py` picks the ways, their widths, where lines stop, and the rows of parking bays and the kerbs that `src/render/cars.ts` fills.
- `tools/route/pack.py` writes the packed files and `src/render/world-file.ts` reads them. Change both together.
- `npm run route` rebuilds `public/route` (git-ignored) for every region, side by side, from OSM, USGS and USDA photo data cached in `.cache/route/<region>`. Add `-- <region>` for one. Tests need it to have run once.
- After `npm run route` changes anything, run `npm run route:upload` and commit `data/published.json` with the code that needs it: the published site and its checks use the uploaded copy. Never delete old files from the `route-data` release, as older commits use them.
- The site is served from a folder, not the root of its domain. Address files through `import.meta.env.BASE_URL`, never with a leading `/`.
- `data/<region>/region.json` configures the build: line name, UTM zone, photo levels, look; stations come from `network.json`. `tracks` gives each main track an OSM track number, or where numbers change on the way, a list of [up to this latitude, number] to follow. Where a train itself changes tracks, `paths` gives its way in the same form (Maryland, north), and `tracks` stay as they are; `routeFor` uses the path, scenery the track. `weld` in the build lays a path exactly on the track wherever both are the same on the map. Station ids must be unique within a region. What Info says about one region only is in `data/<region>/about.json` (fields in `data/README.md`).
- `npm run models` rebuilds the committed `public/models/*.glb` from `assets/source` with Blender. Edit `tools/models/build.py`, never the GLBs.
- `src/sim` must not import Three.js or use browser globals, clocks or randomness (lint enforces this). It steps at a fixed `DT`.
- Units are SI everywhere except values named `mph`. Position along the track is chainage `s` in metres; `train.front` is the coupler face.
- Route coordinates are x east, y north, z up. Three.js uses `(x, z, -y)`; convert only in `src/render`.
- `route.json` stores tracks from south to north, and `directions.north` and `.south` for what depends on the way you run. Use `routeFor(file, direction)`: chainage `s` always increases in the direction of travel. Scenery chainages are northbound; convert with `route.locate`.
- The player picks a `Journey` (region, from, to, and local, express or open). Open mode has no `sim.score` and is never saved. `planTrip` in `src/sim/plan.ts` works out the `Trip` from it: timetable, stops, held signals and the train ahead, by the rules in `PLAN`. Trips are never written by hand; `tests/drive-trips.ts` drives every one, or on a line with many stations those that `tests/sample.ts` picks. `begin` in `src/main.ts` replaces everything that belongs to one trip; the world is built once per region.
- The screen has three places (`src/ui/style.css`): next stop, score and Menu at the top, the desk along the bottom, and alerts stacked between them, never over a panel. Only what is needed to drive goes on the desk; readings go in Details (`G`) and everything else in the menu (`Esc`), which pauses. It must work from 900 × 600 up: check 900 × 600, 1200 × 650 and 1440 × 800, for example in an iframe of that size on `/profile.html`, where `sim.fit()` lists what overlaps or is cut off.
- `sim.score` scores each trip from the rules in `SCORE`. Saved trips keep the points they were given, so if the rules change enough to make old scores unfair, raise `SCORE.rules`: old trips stay listed but no longer set the top score. If the shape of saved trips changes, raise the version in `src/ui/career.ts` and convert the old ones, never deleting them.
- System sounds are short cues, friendly and quick like a chess.com move, never background noise. The train's own sounds may run on, always in the `train` group so they can be muted: `Listener` (`src/audio/mix.ts`) decides loudness and pitch without any audio, so it can be tested, and `Engine` (`src/audio/engine.ts`) makes them. `Cues` (`src/audio/cues.ts`) decides when, `src/audio/sounds.ts` how and in which group, `system` or `train`; a new one also goes in the Sounds table in Info.
- The debug log (`src/ui/log.ts`) reads the screen through `hud.shown`: a new kind of message goes in there too. It may hold nothing about the player beyond the browser and window size.
- Vehicle constants live in `src/sim/config.ts`, each tagged `[sourced]` with the source, or `[estimated]`.
- Every third-party asset goes in `assets/CREDITS.md`.
- `npm test` compiles `src/sim` and the region files to plain modules first (`vitest.config.ts`), as Vitest makes them eight times slower. `npx vitest` without `run` does not.

## Workflow

- All work is tracked as GitHub issues (`gh issue list`), grouped into milestones 6 to 8 plus unscheduled ideas. Start by reading the issue. If the work has no issue, create one first.
- Commit straight to `main` and push. No branches or pull requests, unless the owner asks for them: `.github/workflows/check.yml` then runs the checks without publishing. **Every push publishes** to https://jayravaliya.com/train-simulator/ if the checks pass (`gh run watch`).
- **After every push, poll until the publish has finished** (`gh run view <id> --json status,conclusion`, for the run of that commit; `gh run watch` can end early). Never report work as live, or end the turn, before it has succeeded. If it fails, fixing it comes before any other work: read `gh run view <id> --log-failed`, as the live site stays on the old build until then.
- The repo is public, and so are its issues and history: no personal details, local paths or keys.
- End the commit message with `Closes #N` so the push closes the issue. Use `Refs #N` for partial work.
- Write back to the issue: comment with findings, decisions, measurements and anything left over. Open a new issue for every bug or follow-up found on the way, so nothing lives only in a chat.
- Tick an issue's checkboxes as they are done.
- **Pictures in issues, pull requests and comments,** for every agent, subagents too: `gh` cannot attach files, so
  1. save each picture as a file: `save_to_disk: true` on the Chrome screenshot or zoom gives its path. Copy it to a name that says what it shows, like `road-over-rails.jpg`
  2. look at it: the repo is public, so only the game may be in it
  3. `npm run pictures -- <number> <files>` puts them on `main` in `assets/screenshots/github-issues/<number>/` and prints the Markdown to paste. An issue or pull request needs to exist first, for its number: create it, then add the pictures with `gh issue edit` or a comment

  Up to about 15 that each prove something. This does not publish the site, so there is no run to wait for. When briefing a subagent that will file or comment, tell it whether pictures are wanted.
- `history` holds a person's own Claude Code conversations, if they chose that (`npm run history:on`, which uses `.githooks/post-commit`). It is private and git-ignored: never commit it, quote it in issues, or switch it on for someone who did not ask.

## Info and Help must stay current

- `src/ui/info.ts` (the `I` page) explains the whole simulator to the player. Any change to behaviour, controls, route, data, assets or known gaps must update it in the same commit, including its "What is real and what is estimated" and "Not there yet" parts. Take numbers from the config, never type them.
- New keys go in the Help list in `index.html` and in README.md. `tests/info.test.ts` checks that every key is listed.

## Verifying

- **Localhost first, then the live site.** While working, and before every push, test in Chrome on localhost: `npx vite --port 5199 --strictPort` (it may already be running). Check the console too. After the push, wait for the publish to finish (`gh run watch`), then check the same thing on https://jayravaliya.com/train-simulator/. Never use the live site to try out a change.
- In dev builds, `window.sim.skip(seconds)` runs the scripted driver ahead quickly, and `sim.cameras.mode`, `sim.train` and `sim.world` (the `Simulation`) are available. Trips it helps with are not saved to Career. `/?region=new-jersey&from=hamilton&to=trenton&pattern=express` skips the launch screen, and adding `&auto` starts it with the autopilot, as `L` does (`src/address.ts`). Old addresses with names must keep working.
- Vite reloads the page while `npm run route` is rebuilding, which can log errors about missing or NaN data. Reload before believing them.
- To look around freely, replace `sim.cameras.update` with a function that places `sim.camera`.
- Weather settings are in `sim.sky.weather`; change them in the console, then set `sim.sky.rail = null` to apply. Colours reach the screen only through `src/render/picture.ts`, so materials work in linear light and lamps use values above 1 to glow.
- Vsync hides slow frames, and Chrome stops drawing covered windows. `await sim.measure()` steps through the trip for up to 45 s and reports true frame times, draw calls and where the slowest frames were. `await sim.reload()` frees and reloads the region: `sim.renderer.info.memory` must come back the same. After `sim.skip`, the train waits a moment while the world there loads.
- Copying a photo to the graphics card as sRGB takes ten times longer than plain RGBA. Ground photos are decoded in the shader.
- Tunnels (`tunnel=yes` on the track) leave the land above alone: rail heights run evenly from mouth to mouth, and whatever stands on the land only minds `in_the_open` tracks. `src/render/tunnels.ts` lines them, lit once at build time as no sun reaches in, and leaves out the land at each mouth. Where a line ends at buffers, `endSignalMargin` is negative for that direction: the last signal lies behind the buffers, so that the stop point is at them, and `route.length` tells the two kinds of end apart.
- `origin` in `region.json` fixes the point that photos are cached by, so that a station can be added before the first one. `unwired` gives tracks without wires, up to a latitude; `line.bare` tells the renderer. `names` is a pattern for the names of the line's tracks, where they are more than `line`.
- OSM often tags station overpasses as `building`. The route build raises them over the tracks and fails if anything blocks the line.
