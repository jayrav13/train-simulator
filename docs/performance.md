# What makes the simulator fast or slow

The map that the performance agent (`.claude/agents/performance-agent.md`) reads before it looks at a change, and a help for everyone else. It comes from the exploration in #169 and is corrected with every change that makes a line here wrong.

Numbers are from one strong computer (Apple M5 Max, headless Chrome, 1440 × 800, dev build) while other programs ran. They are good for comparing sizes, not as promises. **(c)** means calculated, everything else was measured. Safari, small Macs and other systems were never measured.

## In short

- The game runs evenly. A picture takes 10 to 14 ms, of which our own JavaScript is 2 to 2.6 ms. The rest is the graphics card, about 2.2 ms for each million pixels on top of some 7 ms.
- **What a player feels are single slow frames**, each with a cause: a long step while something is built, a lot sent to the graphics card at once, or a shader program made in the middle of a trip.
- **What can still be saved is download** (#188), and with it memory: the far photo in tiles would take about 64 MB of the card instead of 456 (c).
- Triangles and draw calls are hardly felt here: hiding 4.4 million triangles gained nothing.

## How to measure

- **Compare variants in turn within one page.** Two separate runs of the same place differed by 40 to 75 %, three repeats in one page by 4 %. A smaller difference between two runs proves nothing.
- Look at the slowest frames and the 99 % one, not only the middle one.
- **Drive towards a place, do not start there.** Starting hides everything that happens on the way in.
- `await sim.measure()` and `await sim.reload()` are described in `CLAUDE.md`. After a reload `sim.renderer.info.memory` must be the same.
- JavaScript times do not show what the card does. Read a pixel back (`readPixels`) to wait for it.
- Nothing in the repository compares two versions within one page yet, or counts bytes on the card (#169). Without such a tool calculate, and say what should be measured.
- One browser at a time, muted, at low priority, and never while somebody plays on the same computer. A `camera` may run beside a game of `npm run play` that stands still, and then loads 0.2 to 0.5 s slower: a plan that measures says `"alone": true`. Plans that call `sim.measure`, `sim.reload` or a clock are taken for that by themselves.
- Download sizes come from the published site: the dev server neither compresses nor bundles, and keeps nothing in the browser.

## The parts

| Part | Files | What it costs today | Where it goes wrong |
|---|---|---|---|
| Every picture | `frame` in `src/main.ts` | 0.3 to 0.6 ms before drawing. While paused or covered about one picture a second (`still.ts`) | An error before `picture.render` stops the picture. Searches over the whole line |
| Simulation | `src/sim` | 0.007 ms a frame, 0.015 at 2x | `step` runs 480 times a second for each of two trains. What motion does not need belongs in `slow` |
| World coming and going | `src/render/sections.ts`, `world.ts` | 2 ms a frame | A single step can take as long as it likes: the limit is only looked at between steps |
| To the graphics card | `src/render/card.ts`, `send` in `ground.ts` | shapes: 2 MB a frame, 16 while loading | **Pictures are not counted in that:** an aerial photo is 21 MB, and goes whole when it arrives. What `userData.reach` hides, and pictures of stations, go in the frame that first shows them |
| Shader programs | `programs` in `world.ts` | made before a thing is in the scene; everything else being built waits too, 30 frames at most for each new material | A new light, or one that starts to cast shadows, makes every lit material new |
| Land | `src/render/ground.ts`, `streets.ts` | the largest part of memory | Photos are 21 MB each on the card, the far photo of New Jersey 456 MB |
| Trees, cars, buildings, track | `trees.ts`, `cars.ts`, `buildings.ts`, `track.ts` | short steps, few bytes | Small detail built far beyond where it is seen |
| Stations by rule | `platforms.ts` | a few draw calls for each square with platforms; 1 to 3 ms for the longest step; shapes 0.1 to 1.3 MB for each station | Railings, benches, bins, seams of roofs and other small bars are copies of one box (`bars.ts`, one for each world, as the page lets go of its points once the card has them), 76 bytes each instead of 1,584, without shadow, and `userData.reach` hides them from about 500 m on. A material of its own for each platform |
| Stations by hand | `src/render/landmarks` | 60 to 85 draw calls each; pictures 36 MB Secaucus, 20 Newark, 15 22nd Street, 12 New York, 10 each Metropark and New Brunswick, 8 San Francisco, 5 San Jose (c); shapes 14 MB Metropark, 11 each San Jose and New York, 4 each New Brunswick, Newark and 22nd Street (without its plants), 3 San Francisco, 2 Secaucus (c) | Pictures drawn in one step instead of one at each (`stepwise`). `replaces` is asked for every building of the region: distance first |
| Trains that stand at stations | `src/render/parked.ts` | 11 or 12 draw calls for each station with any, and up to 9 more for their shadows, however many trains there are, and hidden from 1.5 km on. A few kB for each trip: the shapes are those of the train's own models | They belong to the trip, not to the world: inside `World.part` the shapes of the models would be emptied or freed with a region. Their programs are made after the first picture of a trip (`drawn` in `src/main.ts`), as the light of the sky is part of them: earlier ones are never used |
| Finished picture | `src/render/picture.ts`, `sky.ts` | 60 bytes for each pixel (c); shadow map 168 MB, 34 of it unused but needed by three.js | A new target or attachment nobody reads |
| Dials and menus | `src/ui` | one or two texts change a frame; the note for a stop looks ahead for up to about 0.1 ms a picture, only while stopping | Reading a layout back inside the loop |
| Cameras | `src/render/cameras.ts`, `sight.ts` | 0.1 ms, 0.2 at 99 % | A search over solids that does not narrow them first with `sight.around`; the frame in which camera 3 picks a new place: 0.2 ms on average, 3 to 6 near Newark Penn in Node, and more the first time, before the code is compiled (#309) |
| Driver's cab | `src/render/cab` | Camera 2 only: 4 draw calls, 20,000 triangles, one picture of 5.6 MB (c). All controls are one shape: nothing is worked out for them while they rest. No difference in the time of a frame could be measured, as it is drawn first and hides part of the world. 0.04 ms of JavaScript | Its light is worked out for each pixel, without a shadow map: keep it to a few sums. Screens are flat pieces of one picture, moved in small lists: never draw them on a canvas again and again |
| Maps | `src/ui/map`, `src/ui/career-map.ts` | drawn only on a change | `LineMap.update` runs in every frame and must not allocate unless it draws; only `roomy` does, about once a second while moving (2 µs, up to 50 where it searches). Placing names is the dear part: few tries while moving, all at rest. Career lets go of everything when closed |
| Sound | `src/audio` | about 0.01 ms | A node that never ends |
| Files | `tools/route`, `public/route`, `public/models` | about 17.5 MB before the first picture in New Jersey (c), 8.3 of it the far photo | Everything in `files` of `route.bin` is waited for |

## What to look at in a change

**In every frame**
- No walk over a whole track or line in `frame` or in a loop over signals or places: `route.locate` and `buriedIn` do that. `Tracks` in `signal-place.ts` looks only nearby.
- Text goes through `Hud.set` or `SignalPanel.set`, which compare first. No `offsetWidth`, `getBoundingClientRect`, `getComputedStyle` or `innerHTML` in the loop.
- What `start` in `main.ts` does, it does again on every new trip.
- What is registered for a trip or a region goes with it: listeners, timers, entries in maps.

**Built while driving**
- Every step stays below about 4 ms, also the first one, on the largest squares of New Jersey (`60_61`, `49_57`, `25_30`, `48_56`). Lazy `made ??=` and `get(...)` hide long first steps: `stepwise` in `geometry.ts` cuts them up.
- At most one picture drawn on a canvas in a step. No `fillRect` for each pixel: use `ImageData`.
- `distances` in `streets.ts` pauses after every `BREATH` points: that must stay. Streets do not go back to a canvas, which had soft edges and did its drawing all at the end.
- What a new thing takes the place of goes only when that is in the scene (`added`), not when it is handed over.
- A part made half and taken away leaves nothing behind.

**Sent to the graphics card**
- `keepOnCard` empties a shape's lists after they are sent. **What changes later needs `setUsage(THREE.DynamicDrawUsage)` before it is handed to `World.part`,** as the usage is looked at once, there. This froze the game once (#166) and passed every test.
- Changing a few numbers in a list of 52 MB cost 11 ms, in one of 1.7 MB hardly anything. What changes belongs in a small list of its own.
- Shapes used in more than one place go through `share`.
- An `InstancedMesh` needs `computeBoundingSphere` after its places are set and before `keepOnCard`.
- A mesh added outside `World.part` misses `keepOnCard`, `Card` and the waiting for programs.

**Memory**
- A picture takes width × height × 4 × 1.33 bytes on the card. Ask who frees it, and when the page lets go of its own copy: never before the upload, and not much later.
- Aerial photos are sent once and then closed in the page (`give` in `ground.ts`): afterwards nothing may ask for them again, as `needsUpdate`, `clone` and other filters do. That took the page from about 606 to 67 MB of decoded pictures, and doing the same for those of the train (`givePictures` in `models.ts`) took the rest (c). Several textures of the train share one picture: all of them go to the card first, then it is closed. They stay there as long as the page does, so nothing may free them with a region.
- Large photos are never marked as sRGB: 29 ms instead of 3 to send. The shader converts them.
- Nothing new is held at 4 km that shows only within 600 m. `userData.reach` hides a thing, it does not free it. Old cases are left: the pictures of streets wait in the page that far out, and small detail of the track.
- To compare with, New Jersey standing at a station: about 1,170 MB of pictures and 240 MB of shapes on the card.
- A new region: the far photo takes width × height × 5.3 bytes on the card. Above about 100 MB, ask for tiles.

**Each pixel**
- A read from a picture in the ground's shader counts for most of the screen. What matters only nearby goes inside the `near` or `drawn` branch, with `textureGrad`.
- three.js tells programs apart by the source of `onBeforeCompile`, not by the text it makes. A value that differs from one material to the next must be a uniform or be part of `customProgramCacheKey`: otherwise all are drawn with the first one's, and nobody sees a new program.
- `alphaTest`, `discard` and see-through surfaces over large areas cost more on Apple's cards.
- Small, flat, glowing and far things cast no shadow: it is drawn twice, and ends at 550 m.

**Files**
- What is added to `loadWorld` or to `files` in `build.py` holds up every first picture. Can it go in the squares?
- The order at the start: what the region always needs (`Base` in `load.ts`), then the squares and sharp photos around the train (`firstFiles` in `world.ts`). Small photos come last. A new thing the first picture waits for belongs in one of the two.
- The far photo comes last of the first group and takes about 0.6 s to read in New Jersey, without the page's own thread. The land and the line are made in that time (`cover` in `ground.ts`). What is made there must not need the photo, and nothing may be drawn before `settle` has waited for it.
- In the main menu the first group and the train begin to come once the player picks a station, a mode or a kind of trip, or points at Start (`expect` in `main.ts`). Only looking, also at other regions, downloads no more than `route.bin` and the list of files. Picking another region breaks off what is on its way. Who picks and then leaves has downloaded up to 11 MB for nothing in New Jersey, 5 in Maryland and 4 in the Bay Area (c). Squares wait for Start, as the station may still change.
- After a publish a returning player downloads only what changed, and the page with its code, about 0.4 MB (`src/files.ts`). The host marks everything as new with each publish and lets browsers keep it for ten minutes, so a file fetched without `bytesOf` comes again every time. How long a browser keeps files is up to the browser.
- `route.bin` comes when the menu opens: 0.16 MB in New Jersey, read in 3 to 4 ms (5 as text). Lists of numbers go in such a file as differences (`TRACK` in `pack.py`), not in JSON. `line.json` is text, but its long lists are differences too (`line` there): 0.10 MB in New Jersey instead of 0.41, and read in 1 to 2 ms (1 to 3 before, both engines).
- A map build that writes the same land in other bytes costs every player that download: keep its output the same where nothing changed, and compare its files by hash after work on its speed (#274). The far photo and land depend on where the line is, so they are made for the line of the last build (`steady` in `tools/route/horizon.py`) until it moves by more than 100 m.
- If `data/published.json` changes: size of each changed region, its largest square (843 kB in New Jersey, `25_30`), `far.webp` and `route.bin`.
- A station made by hand stays behind `import()`.
- What fails to load is asked for again, and must not keep the trip from starting. Aerial photos are, five times at most (`AGAIN` in `ground.ts`).

## Not worth touching

Tried or measured, so that nobody has to do it again:

- Fewer triangles, near or far, and hiding trees or their shadows: no measurable gain
- Joining more things to save draw calls: a fraction of a millisecond, and worse for leaving things out
- Skipping the shadow map in New York Penn; contact shadows, glow and sky as separate steps
- The simulation, also at 2x; the sounds sent on every frame; writing the debug log
- The size of our code: 270 kB, about 1 % of a first load
- Less of the far land than now: beyond 12.6 km from the line its photo is soft and beyond 18 km its heights are rough already (`tools/route/horizon.py`). Steps of 20 cm instead of 10 would save another 0.2 MB at most
- Packing `.bin` and `.glb`: the site's host does so already
- Sharing pictures between stations: a few MB, for the price of three styles tied together
