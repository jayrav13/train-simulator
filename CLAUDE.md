# Train Simulator

- `npm run check` runs typecheck, lint and tests in parallel. Run it before committing.
- `npm run route` rebuilds `public/route` (git-ignored) from OSM and USGS data cached in `.cache/route`. Tests need it to have run once.
- `src/sim` must not import Three.js or use browser globals, clocks or randomness (lint enforces this). It steps at a fixed `DT`.
- Units are SI everywhere except values named `mph`. Position along the track is chainage `s` in metres; `train.front` is the coupler face.
- Route coordinates are x east, y north, z up. Three.js uses `(x, z, -y)`; convert only in `src/render`.
- Vehicle constants live in `src/sim/config.ts`, each tagged `[sourced]` or `[estimated]`.
- Every third-party asset goes in `assets/CREDITS.md`.
