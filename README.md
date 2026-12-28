# Train Simulator

Drive an Amtrak ACS-64 and seven Amfleet coaches from Trenton to Princeton Junction, in the browser.

## Run

Needs Node 22+ and [uv](https://docs.astral.sh/uv/).

```sh
npm install
npm run route   # downloads and builds route data; about 2 minutes the first time, seconds after
npm run dev
```

- `/` is the simulator. `/?auto` lets the scripted driver take the train.
- `/profile.html` shows the route map, grade, curvature and speed limits.

## Controls

| Key | Action |
|---|---|
| W / S | More / less power |
| D / A | Apply / release brakes |
| E / Q | Apply / release the locomotive-only brake |
| X (hold) | Sand, for grip on slippery rail |
| O | Rail condition: dry, wet, leaves |
| Space | Emergency brake (press again to reset once stopped, then wait for the pipe to recharge) |
| R | Reverser (stopped only) |
| 1 / 2 / 3 | Chase, front, trackside camera |
| Mouse drag, wheel | Orbit and zoom the chase camera |
| P | Pause |

Credits are in [assets/CREDITS.md](assets/CREDITS.md).
