# Tools for those who work on the simulator, above all agents

They look at the game, or do the steps around a pull request that never vary. None of them belongs to the game. All of them end by themselves: every wait has a limit, and what goes wrong is said and gives an exit status of 1.

| Command | What for |
|---|---|
| `npm run camera` | Pictures of the game, on localhost or live, in Chrome or in Safari's engine |
| `npm run ride` | Pictures along the line, at given places, both ways, from any camera |
| `npm run pick` | Where a point of such a picture is, later and without a ride, and enlarged parts on one sheet |
| `npm run play` | A game to play by hand, with keys and pointer |
| `npm run merge` | Merge when the checks are green, and wait until it is live |
| `npm run review` | Post what a review found, on the lines concerned |
| `npm run health` | What agents, browsers and long programs are doing |

`camera`, `ride` and `play` need Chrome. `merge`, `review` and the address `live` need `gh`, and take the name of the repository and the address of the site from it.

## One browser at a time, and always silent

All checkouts on a computer share one queue, in the user's cache folder (`train-simulator-agents`), as they share the graphics card with whoever plays. Each run takes a ticket, and the oldest whose process is alive goes next; tickets of dead ones are skipped. `--first` goes before all others. **A short run of `camera`,** of at most 12 shots that wait no more than a minute in all, counts as if it had come 10 minutes earlier: it goes before rides and games that have waited for less than that, and a ride is never passed by one that came more than 10 minutes after it. Nobody waits longer than 40 minutes. A camera works for 4 minutes at most, a ride begins no part after 6 if others wait, and so ends its turn after about 8 (10 at most, or 14 if the browser is lost), a game that is played for 30, or 6 after the last step.

**A game gives way while it stands still,** which is most of the time, as its player thinks. Then one `camera` or `ride` may open a second browser beside it: of those that can, the one that would go next by the rule above, so `--first` counts there too. All others wait until the game has ended.

- **The game's next step** waits until the other is done, or a ride has finished its part. A ride gives way only once, and the rest of it waits for the end of the game. After 5 minutes the step is given up: it says that nothing was done, and lets nobody new in. The 30 minutes of a game stand still meanwhile, and a game that has waited 5 minutes in all gives way no more
- **Never beside a game:** Safari's engine, `route:try --pictures`, and whatever measures, as loading takes 0.2 to 0.5 s longer there. A plan with `"alone": true` counts as that, and so does one that calls `sim.measure`, `sim.reload` or a clock. Nor anything on a computer with 24 GB of memory or less, as each browser holds about 3.3 GB: there all take turns
- **Measured (#282):** the game draws nothing while it stands and is the same afterwards, and pictures taken beside it are those of a browser alone. Frame times showed no difference, but separate runs cannot show a small one
- **Checkouts with an older queue** wait for the whole game. They also do not know of a run that is still at work when the game ends, so distrust frame times until all have merged `main`

**If the browser is lost,** because Chrome ended or the page crashed, `camera` and `ride` say so and begin again once by themselves: `ride` with the pictures that are missing, `camera` from the start, as its shots build on each other. It happened to four agents within minutes when the computer was moved (#282), and says nothing about the game. Safari's engine does not begin again, and neither does `play`, whose trip is gone: it says that it was the browser, how far the trip was, and how to start anew.

The browser itself is muted, whatever the settings of the game are. It has an empty profile, which is deleted afterwards, and it ends with the script that opened it, even if that is killed.

## camera

```sh
npm run camera -- 5199 /tmp/out plan.json            # a development server
npm run camera -- live /tmp/out plan.json --safari   # the published site, in Safari's engine
```

```json
{ "query": "region=new-jersey&from=trenton&to=hamilton&pattern=local", "size": [900, 600], "sheet": 2,
  "shots": [{ "name": "start" }, { "name": "later", "js": "sim.skip(60); return sim.train.front", "wait": 4000 }] }
```

**To look at a place** no plan is needed, and no ride. It also reaches what no trip passes:

```sh
npm run camera -- 5199 /tmp/out --region bay-area --at -21144,10731 --at "0.5 mi before Palo Alto" --from north,above --high 60
```

`north` and `south` stand 4 m above the nearest main track, as far before the place as that is beside it (25 to 80 m), and look at it; `above` looks straight down from `--high` metres above the rails (90), with north at the top. `--eye 18` puts the first two higher than 4 m, to look over a platform or a house. All three are taken if `--from` is left out, up to 12 pictures in all. Miles count from the station's own point, as in `npm run roads` and a trial; `ride` counts from where trains stop, up to 300 m away. In a tunnel the first two may see only a wall. `npm run pick` works on these pictures too. `npm run route:try -- <region> --near <place> --pictures <folder>` takes them before and after a change to the map.

Each `js` is the body of an async function, and what it returns is printed beside the name of the picture. A shot runs its `js` first, then waits, then takes the picture; `wait` is in milliseconds, 1500 if left out. Errors of the page are printed too. `"page": "profile.html"` opens another page than the game. `sheet` puts all pictures on one, so many beside each other, and what `after` returns is kept beside each picture, in `<name>.json` (both Chrome only). The published site has no `sim`. More is at the top of `camera.mjs`.

**To stand at the next station,** with a plan of your own. `local` stops at each on the way, and the trip goes on beyond it, as the result would cover the picture at the last one:

```json
{ "query": "region=new-jersey&from=trenton&to=princeton-junction&pattern=local&auto",
  "shots": [{ "name": "stands", "js": "for (let i = 0; i < 1800 && sim.world.doors === null; i++) sim.skip(1); return sim.world.next.name", "wait": 6000 }] }
```

`sim.train` has `front` (chainage, m), `speed` (m/s), `length`, `rail`, `controls` (`throttle`, `brake`, `reverser`) and `route` (`position(s)` gives x, y and z, `limitAt(s)` mph). `sim.world` is the trip: `next` (`name`, `mark`), `doors` (seconds until they close, or null), `time`, `calls`, `score`. Without panels, and at many stations, `ride` does it: `stop at`, below.

**Safari's engine** is on every Mac, as WebKit belongs to the system: `webkit.swift` opens it without Safari. It needs the Swift compiler of Apple's command line tools, and is compiled once, in a few seconds. WebKit draws nothing for a page it takes for hidden, and its animations then stand still, which once looked like a fault of the limit panel. So the page has a window that is clear and far outside the screen. It is muted twice, as WebKit's own switch for it is not an official one. The game draws one pixel for each of the picture there, also on a sharp screen, and makes way for other programs as in Chrome, as long as WebKit tells the numbers of its processes. It is the engine and not Safari itself: toolbars, settings and a player's own storage are not tested.

## ride

```sh
npm run ride -- new-jersey both /tmp/out --port 5199 --from Edison --to Metuchen --every 500
npm run ride -- bay-area north /tmp/out --near "0.5 mi before Palo Alto" --near "s=12345" --camera chase,left,right
npm run ride -- new-jersey /tmp/out --list places.txt --port 5199
```

Needs a development server of the checkout it is started in. The scripted driver runs ahead to shortly before each place, waits until everything near has loaded, and drives the last three seconds at true speed. Then the trip is paused and every camera takes its picture. Each line says where the train really was: chainage, miles to the next station, speed, limit, x and y. If it was not within 25 m, it says `NOT REACHED`, there is no picture, and the exit status is 1. A part that takes more than 4 minutes is given up: the ride names the places not seen and goes on with the next part.

**A list is one job,** and waits for the browser once. Each line has its directions, a place or a stretch, and cameras (`chase` if left out); `#` begins a remark:

```
both | Edison to Metuchen every 800 | chase,left
south | 0.5 mi before Metuchen | nose
north | s=12345 | trackside
both | stop at Metuchen | chase,nose
```

**`stop at` a station** has the train stand at its mark with the doors open, also at the last one, where the result would cover the picture. Such stops have trips of their own, in open mode, up to 6 in one browser, and each takes about 15 s more. Where the line begins the doors stay shut, and it says so.

Places are written as in `npm run roads` and `npm run route:try`; `after` works too, and a chainage counts in the direction of travel. Up to 24 pictures are taken in one browser, so longer rides are split. Each sheet has 12 small pictures. Places a metre apart are two pictures, as needed for flicker; if the train could not move between them, it says `THE SAME SPOT`. A place takes about 4 s, each further camera there 1 s, and each part 12 s to open. The last line says how long all took, and how long it waited. `left` and `right` are not cameras of the game: they look straight out from the locomotive, and through walls in a tunnel. `--desk` keeps the panels.

## pick

```sh
npm run pick -- /tmp/out/south-036715-nose.jpg 640,400 700,380,6
```

`ride` and `camera` save their camera beside each picture (`.json`), so this needs no browser. For each point, in pixels of the full picture, it says what the line of sight meets first in the built map, and where the point is if it is level with the rails, or so many metres above them: x, y, distance, side, and the chainage for both directions. It knows land, streets, buildings, also those over the line, platforms and their roofs, roofs on posts, bridges, their girders and their piers. It does not know trees, masts, walls, trains or stations made by hand, and looks through them, also where such a station takes the place of a platform or roof of the map: give the height for those. The map must be the one in the picture. `ride --pick 640,400` says it at once for every picture. For a plan of `camera`, it needs a trip on a development server in Chrome and no `after` in the plan, and a train that stands: a moving one is a metre or two further by then.

**Enlarged parts on one sheet,** up to 12, from any pictures (`.jpg`, `.png`, `.webp`). Around each point it takes 350 pixels of the picture, or as many as its third number says. It does not wait for the browser, as no game is drawn:

```sh
npm run pick -- --sheet /tmp/parts.jpg /tmp/out/a.jpg 640,400 700,380,200 /tmp/out/b.jpg 300,250
```

## play

```sh
npm run -s play -- start live --wait
npm run -s play -- do 'from "Trenton"; to "Hamilton"; click "Start"; wait 3; look begun'
npm run -s play -- do 'hold A 2.2; hold W 1; until speed > 40'
npm run -s play -- stop
```

Real keys and clicks. Time in the game stands still between two calls, and a call ends when an alarm comes up. It lists what the screen said, with the second and the distance at which each note came and how long it stayed, and where the pictures are. `steps.mjs` has all steps. `sheet` puts the screen in the three sizes it must work in on one picture, and `answer alerter` has the tool press Z for the alerter from then on, never for another alarm. If a command is cut off, the game stops at that step, and the next call says what was done. Pictures are deleted after a week, unless `--out` says where they go. It can be called from any folder by its full path.

`start` waits for its turn and says how long that may be: 40 minutes at most. If it is cut off, the game goes too. With `--wait` (or `--wait 3`, in minutes) it is back after 9 minutes, as an agent's command may take 10, and the game keeps its place: the same command again waits on, or says that it is open by now. With another address or size it says so and changes nothing. If the game could not open meanwhile, it says why once, before it begins anew. If nobody comes back, it opens, and ends after 6 minutes without a call.

Each game is one process, which owns its turn and its browser, and both go when it ends. It ends with `stop`, also while it still waits; when it cannot open, or its browser is gone; and when its time is over. The next call says which it was. A checkout has one game at a time, and `do`, `text` and `stop` mean only that one. `npm run health` lists all, and `--game <number>` names one of another checkout.

## merge, review, health

```sh
npm run merge -- 276 <full commit>                # --only-merge does not wait for the publish
npm run review -- 276 findings.json --by '`/code-review high`'
npm run health
```

`merge` merges only exactly that commit, and only if its checks are green. Right after a push GitHub still names the commit before, so another commit stops it only after a minute. Then it waits for the publish of the merge, or of a newer one, which has it too. If the publish fails, it says so: that comes before any other work. If it was cut off, start it again: a pull request that is merged already is only waited for. It has not merged anything yet: only its decisions, and the waiting for a publish, were tried on a real pull request. In the same way `review` has read real changes, but posted nothing.

`findings.json` is a list of `[path, line, text]`, and `[]` if nothing was found: that is posted too. What is on a line that the pull request does not show goes into the text of the review. `--commit` names the commit that was read, if the branch has gone on since.

`health` reads Claude Code's notes on this computer: what each agent at work did last, and what it may be waiting for in vain. That is private and goes into no issue.

The arithmetic and the parsing are tested in `tests/agent-tools.test.mjs`; no test opens a browser.
